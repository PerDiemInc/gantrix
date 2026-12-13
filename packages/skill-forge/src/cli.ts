import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { blueprints, findBlueprints } from './blueprints.ts';
import { forgeSkill } from './forge.ts';
import { chatgptProvider, claudeProvider, ollamaProvider } from './providers.ts';
import { alreadyPassed, summaryTable, writeResult } from './report.ts';
import type { ForgeResult, Team } from './types.ts';

const { values } = parseArgs({
  options: {
    skills: { type: 'string', default: '' },
    out: { type: 'string', default: 'skill-forge-out' },
    threshold: { type: 'string', default: '8.5' },
    'max-rounds': { type: 'string', default: '4' },
    patience: { type: 'string', default: '2' },
    'local-model': { type: 'string', default: 'qwen3:8b' },
    'ollama-url': {
      type: 'string',
      default: process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434',
    },
    'claude-model': { type: 'string', default: '' },
    'chatgpt-model': { type: 'string', default: '' },
    force: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
  },
});

if (values.list) {
  for (const b of blueprints) console.log(`${b.name}\t${b.purpose}`);
  process.exit(0);
}

const here = dirname(fileURLToPath(import.meta.url));
const styleExample = await readFile(
  resolve(here, '../../../examples/skills/exec-cpo/SKILL.md'),
  'utf8',
);
const claude = claudeProvider(values['claude-model'] || null);
const chatgpt = chatgptProvider(values['chatgpt-model'] || null);
const team: Team = {
  author: claude,
  coauthor: chatgpt,
  reviewers: [claude, chatgpt],
  local: ollamaProvider(values['local-model'], values['ollama-url']),
};
const settings = {
  threshold: Number(values.threshold),
  maxRounds: Number(values['max-rounds']),
  patience: Number(values.patience),
  styleExample,
};
const outDir = resolve(values.out);
await mkdir(outDir, { recursive: true });

const selected = findBlueprints(values.skills ? values.skills.split(',').map((s) => s.trim()) : []);
const results: ForgeResult[] = [];
for (const blueprint of selected) {
  if (!values.force && (await alreadyPassed(outDir, blueprint.name))) {
    console.error(`${blueprint.name}: already passed, skipping (use --force to redo)`);
    continue;
  }
  try {
    const result = await forgeSkill(blueprint, team, settings, (m) => console.error(m));
    await writeResult(outDir, result);
    results.push(result);
  } catch (error) {
    console.error(`${blueprint.name}: failed: ${error instanceof Error ? error.message : error}`);
  }
}

const table = summaryTable(results);
await writeFile(join(outDir, 'SUMMARY.md'), `${table}\n`);
console.log(table);
process.exit(results.every((r) => r.passed) && results.length > 0 ? 0 : 1);
