import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ForgeResult } from './types.ts';

export async function writeResult(outDir: string, result: ForgeResult): Promise<void> {
  const dir = join(outDir, result.name);
  await mkdir(join(dir, 'rounds'), { recursive: true });
  await writeFile(join(dir, 'SKILL.md'), result.best.skill);
  for (const round of result.rounds) {
    await writeFile(join(dir, 'rounds', `round-${round.round}.md`), round.skill);
  }
  const summary = {
    name: result.name,
    passed: result.passed,
    bestRound: result.bestRound,
    rounds: result.rounds.map((r) => ({
      round: r.round,
      passed: r.passed,
      minScore: r.minScore,
      meanScore: r.meanScore,
      lint: r.lint,
      missing: r.runs.flatMap((run) => run.missing.map((m) => `${run.scenarioId}: ${m}`)),
      reviews: r.reviews,
    })),
  };
  await writeFile(join(dir, 'report.json'), `${JSON.stringify(summary, null, 2)}\n`);
}

export async function alreadyPassed(outDir: string, name: string): Promise<boolean> {
  try {
    const report = JSON.parse(await readFile(join(outDir, name, 'report.json'), 'utf8'));
    return report.passed === true;
  } catch {
    return false;
  }
}

export function summaryTable(results: ForgeResult[]): string {
  const rows = results.map(
    (r) =>
      `| ${r.name} | ${r.passed ? 'passed' : 'needs work'} | ${r.rounds.length} | ${r.bestRound} | ${r.best.minScore.toFixed(1)} | ${r.best.meanScore.toFixed(1)} |`,
  );
  return [
    '| skill | result | rounds | best round | min score | mean score |',
    '|---|---|---|---|---|---|',
    ...rows,
  ].join('\n');
}
