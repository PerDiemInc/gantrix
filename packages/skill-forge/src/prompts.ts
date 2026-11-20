import { MAX_BODY_CHARS } from './skill-file.ts';
import type { Blueprint, Review, ScenarioRun } from './types.ts';

export const RUBRIC = [
  'Trigger: the description says exactly what the skill does and when to use it.',
  'Steps: numbered, concrete, in the right order; an agent can follow them without guessing.',
  'Output: names the file path to write and gives a template with the sections to fill in.',
  'Missing input: says when to ask the user and when to state an assumption and go on.',
  'Small-model proof: short sentences, explicit headings, no vague advice. An 8B local model produced good output from it.',
  'Startup advice: accurate, specific, and what an experienced founder would actually do. No filler.',
];

const FORMAT = `Format of the file you return:
- It starts with a frontmatter block: name, description (one line, what it does and when to use it), version: 1.0.0, tools: [read_file, write_file, list_files, ask_user].
- The body is under ${MAX_BODY_CHARS} characters, imperative, with ## headings, numbered steps, and an output template.
- The skill writes its result to startup/<topic>.md and ends its reply with the paths it wrote.
- No code comments, no placeholders, no preamble. Return only the file contents.`;

export const EXECUTOR_PREAMBLE = `You are an agent following the skill below. In this test no tools are available: you cannot read files, write files or ask the user anything. Where the skill says to ask the user, write the questions under a "Questions for the user" heading and continue with each answer stated as "Assumption: ...". Write the finished document in your reply. Never invent facts, quotes, interviews or numbers the user did not give.`;

export function draftPrompt(blueprint: Blueprint, styleExample: string): string {
  return `Write a Gantrix agent skill (a SKILL.md file) named "${blueprint.name}".

Purpose: ${blueprint.purpose}

What the skill produces: ${blueprint.outputs}

An agent using the skill must be able to handle these tasks, and the result must contain the quoted ideas:
${blueprint.scenarios.map((s) => `- "${s.prompt}" -> must include: ${s.mustInclude.join(', ')}`).join('\n')}

${FORMAT}

Match the style of this existing skill:

${styleExample}`;
}

function runsBlock(blueprint: Blueprint, runs: ScenarioRun[]): string {
  return runs
    .map((run) => {
      const scenario = blueprint.scenarios.find((s) => s.id === run.scenarioId);
      const missing = run.missing.length
        ? `MISSING: ${run.missing.join(', ')}`
        : 'all required ideas present';
      return `### Task: ${scenario?.prompt ?? run.scenarioId}\n(${missing})\n${run.output.slice(0, 3500)}`;
    })
    .join('\n\n');
}

export function reviewPrompt(blueprint: Blueprint, skill: string, runs: ScenarioRun[]): string {
  return `You are a strict reviewer of agent skills for building a startup. Review the skill "${blueprint.name}".

Purpose: ${blueprint.purpose}

Criteria:
${RUBRIC.map((r, i) => `${i + 1}. ${r}`).join('\n')}

## The skill
${skill}

## What a local 8B model produced when it followed the skill
${runsBlock(blueprint, runs)}

Score 0 to 10. 8.5 or more means ready to ship as is; most drafts deserve 5 to 7. Judge the skill by the outputs it produced, not only by how it reads.
Return only JSON: {"score": number, "problems": [string], "fixes": [string]}. Each fix is one concrete edit to the skill, at most 5 fixes.`;
}

export function revisePrompt(
  blueprint: Blueprint,
  skill: string,
  lint: string[],
  runs: ScenarioRun[],
  reviews: Review[],
): string {
  const feedback = reviews
    .map(
      (r) =>
        `### ${r.reviewer} scored ${r.score}\nProblems:\n${r.problems.map((p) => `- ${p}`).join('\n')}\nFixes:\n${r.fixes.map((f) => `- ${f}`).join('\n')}`,
    )
    .join('\n\n');
  const lintBlock = lint.length
    ? `\n## Format errors to fix first\n${lint.map((l) => `- ${l}`).join('\n')}\n`
    : '';
  const missing = runs.filter((r) => r.missing.length);
  const missingBlock = missing.length
    ? `\n## Ideas the local model left out\n${missing.map((r) => `- ${r.scenarioId}: ${r.missing.join(', ')}`).join('\n')}\nChange the skill so a small model includes them.\n`
    : '';
  return `Improve the agent skill "${blueprint.name}". Keep what works and fix what the reviewers found. Prefer deleting, merging or tightening rules over adding new ones: every rule you add should replace a weaker one, and the body must stay under ${MAX_BODY_CHARS} characters.
${lintBlock}${missingBlock}
## Reviews
${feedback}

## Current skill
${skill}

${FORMAT}`;
}

export function repairPrompt(skill: string, lint: string[]): string {
  return `This agent skill file has format errors. Fix only these errors and change nothing else that works. If it is too long, shorten it by merging or deleting the weakest rules.

## Errors
${lint.map((l) => `- ${l}`).join('\n')}

## File
${skill}

${FORMAT}`;
}
