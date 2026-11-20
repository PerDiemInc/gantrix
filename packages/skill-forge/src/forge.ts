import {
  draftPrompt,
  EXECUTOR_PREAMBLE,
  repairPrompt,
  reviewPrompt,
  revisePrompt,
} from './prompts.ts';
import { missingIdeas, parseReview } from './review.ts';
import { extractSkill, lintSkill, parseSkill } from './skill-file.ts';
import type {
  Blueprint,
  ForgeResult,
  ForgeSettings,
  Provider,
  Review,
  Round,
  ScenarioRun,
  Team,
} from './types.ts';

export type Progress = (message: string) => void;

async function withRetry<T>(attempt: () => Promise<T>, tries = 2): Promise<T> {
  let failure: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await attempt();
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

function skillBody(skill: string): string {
  return parseSkill(skill)?.body ?? skill;
}

export async function runScenarios(
  blueprint: Blueprint,
  skill: string,
  local: Provider,
): Promise<ScenarioRun[]> {
  const runs: ScenarioRun[] = [];
  for (const scenario of blueprint.scenarios) {
    const output = await withRetry(() =>
      local.complete(scenario.prompt, { system: `${EXECUTOR_PREAMBLE}\n\n${skillBody(skill)}` }),
    );
    runs.push({
      scenarioId: scenario.id,
      output,
      missing: missingIdeas(output, scenario.mustInclude),
    });
  }
  return runs;
}

async function collectReviews(
  blueprint: Blueprint,
  skill: string,
  runs: ScenarioRun[],
  reviewers: Provider[],
): Promise<Review[]> {
  const prompt = reviewPrompt(blueprint, skill, runs);
  const settled = await Promise.all(
    reviewers.map(async (reviewer) => {
      for (let i = 0; i < 2; i++) {
        const reply = await reviewer.complete(prompt).catch(() => '');
        const review = parseReview(reviewer.id, reply);
        if (review) return review;
      }
      return null;
    }),
  );
  const reviews = settled.filter((r): r is Review => r !== null);
  if (reviews.length === 0)
    throw new Error(`No reviewer returned a usable review for ${blueprint.name}.`);
  return reviews;
}

export function rank(round: Round): number[] {
  const localPasses = round.runs.filter((r) => r.missing.length === 0).length;
  return [round.lint.length === 0 ? 1 : 0, localPasses, round.minScore, round.meanScore];
}

export function isBetter(candidate: Round, incumbent: Round): boolean {
  const a = rank(candidate);
  const b = rank(incumbent);
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

export async function repairSkill(
  skill: string,
  name: string,
  author: Provider,
  attempts = 2,
): Promise<string> {
  let current = skill;
  for (let i = 0; i < attempts; i++) {
    const lint = lintSkill(current, name);
    if (lint.length === 0) break;
    current = extractSkill(await withRetry(() => author.complete(repairPrompt(current, lint))));
  }
  return current;
}

export async function forgeSkill(
  blueprint: Blueprint,
  team: Team,
  settings: ForgeSettings,
  progress: Progress = () => {},
): Promise<ForgeResult> {
  progress(`${blueprint.name}: drafting with ${team.author.id}`);
  let skill = await repairSkill(
    extractSkill(
      await withRetry(() => team.author.complete(draftPrompt(blueprint, settings.styleExample))),
    ),
    blueprint.name,
    team.author,
  );
  const rounds: Round[] = [];
  let best: Round | null = null;

  for (let number = 1; number <= settings.maxRounds; number++) {
    const lint = lintSkill(skill, blueprint.name);
    progress(`${blueprint.name}: round ${number}, running scenarios on ${team.local.id}`);
    const runs = await runScenarios(blueprint, skill, team.local);
    progress(`${blueprint.name}: round ${number}, reviewing`);
    const reviews = await collectReviews(blueprint, skill, runs, team.reviewers);
    const scores = reviews.map((r) => r.score);
    const minScore = Math.min(...scores);
    const meanScore = scores.reduce((sum, s) => sum + s, 0) / scores.length;
    const passed =
      lint.length === 0 &&
      runs.every((r) => r.missing.length === 0) &&
      minScore >= settings.threshold;
    const round: Round = { round: number, skill, lint, runs, reviews, minScore, meanScore, passed };
    rounds.push(round);
    if (!best || isBetter(round, best)) best = round;
    progress(
      `${blueprint.name}: round ${number} min ${minScore.toFixed(1)} mean ${meanScore.toFixed(1)} lint ${lint.length} ${passed ? 'PASSED' : 'not yet'}`,
    );
    if (passed) break;
    if (number - best.round >= settings.patience) {
      progress(`${blueprint.name}: no improvement for ${settings.patience} rounds, stopping`);
      break;
    }
    if (number === settings.maxRounds) break;
    const reviser = number % 2 === 1 ? team.coauthor : team.author;
    progress(`${blueprint.name}: round ${number}, revising with ${reviser.id}`);
    skill = await repairSkill(
      extractSkill(
        await withRetry(() =>
          reviser.complete(revisePrompt(blueprint, skill, lint, runs, reviews)),
        ),
      ),
      blueprint.name,
      reviser,
    );
  }

  if (!best) throw new Error(`No round ran for ${blueprint.name}.`);
  return { name: blueprint.name, passed: best.passed, bestRound: best.round, rounds, best };
}
