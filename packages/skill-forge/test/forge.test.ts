import { describe, expect, it } from 'vitest';
import { forgeSkill, repairSkill, runScenarios } from '../src/forge.ts';
import type { Blueprint, ForgeSettings, Provider, Team } from '../src/types.ts';

const blueprint: Blueprint = {
  name: 'startup-x',
  purpose: 'Test purpose.',
  outputs: 'startup/x.md',
  scenarios: [{ id: 's1', prompt: 'Do x', mustInclude: ['alpha'] }],
};

const settings: ForgeSettings = {
  threshold: 8.5,
  maxRounds: 4,
  patience: 2,
  styleExample: 'example',
};

const skillWith = (marker: string) =>
  `---\nname: startup-x\ndescription: Does the thing for founders when they need the thing done well.\nversion: 1.0.0\ntools: [read_file]\n---\n## Steps\n${`${marker} Do the concrete thing and write the result to startup/x.md. `.repeat(8)}\n`;

function scripted(id: string, replies: (prompt: string, call: number) => string): Provider {
  let call = 0;
  return { id, complete: async (prompt) => replies(prompt, call++) };
}

function team(
  scores: number[],
  localMentionsAlphaFrom: number,
): { team: Team; revisions: string[] } {
  const revisions: string[] = [];
  let version = 0;
  const writer = (id: string) =>
    scripted(id, (prompt) => {
      if (prompt.startsWith('Improve')) {
        version++;
        revisions.push(id);
        return skillWith(`v${version}`);
      }
      return skillWith('v0');
    });
  const reviewer = (id: string, offset: number) => {
    let n = 0;
    return scripted(
      id,
      () =>
        `{"score": ${scores[Math.min(n++, scores.length - 1)]! - offset}, "problems": ["p"], "fixes": ["f"]}`,
    );
  };
  let runs = 0;
  const local = scripted('local', () =>
    runs++ >= localMentionsAlphaFrom ? 'alpha result' : 'nothing',
  );
  const claude = writer('claude');
  const chatgpt = writer('chatgpt');
  return {
    revisions,
    team: {
      author: claude,
      coauthor: chatgpt,
      reviewers: [reviewer('claude', 0), reviewer('chatgpt', 0.5)],
      local,
    },
  };
}

describe('runScenarios', () => {
  it('tells the local model that no tools exist and sends the skill body as the system prompt', async () => {
    let system = '';
    const local: Provider = {
      id: 'local',
      complete: async (_prompt, options) => {
        system = options?.system ?? '';
        return 'alpha';
      },
    };
    const runs = await runScenarios(blueprint, skillWith('v0'), local);
    expect(system).toContain('no tools are available');
    expect(system).toContain('## Steps');
    expect(runs[0]?.missing).toEqual([]);
  });
});

describe('repairSkill', () => {
  it('asks the author to fix lint errors and returns the repaired file', async () => {
    const prompts: string[] = [];
    const author: Provider = {
      id: 'author',
      complete: async (prompt) => {
        prompts.push(prompt);
        return skillWith('fixed');
      },
    };
    const broken = skillWith('v0').replace('name: startup-x', 'name: wrong');
    const repaired = await repairSkill(broken, 'startup-x', author);
    expect(repaired).toContain('fixed');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('name must be exactly');
  });

  it('does not call the author when the file is already valid', async () => {
    const author: Provider = { id: 'author', complete: async () => 'unused' };
    const valid = skillWith('v0');
    expect(await repairSkill(valid, 'startup-x', author)).toBe(valid);
  });
});

describe('forgeSkill', () => {
  it('stops as soon as lint, local checks and both reviewers pass', async () => {
    const { team: t } = team([9.5], 0);
    const result = await forgeSkill(blueprint, t, settings);
    expect(result.passed).toBe(true);
    expect(result.rounds).toHaveLength(1);
  });

  it('revises, alternating authors, until the scores pass', async () => {
    const { team: t, revisions } = team([6, 7.5, 9.5], 1);
    const result = await forgeSkill(blueprint, t, settings);
    expect(result.passed).toBe(true);
    expect(result.rounds.length).toBeGreaterThanOrEqual(2);
    expect(revisions[0]).toBe('chatgpt');
    expect(revisions[1]).toBe('claude');
  });

  it('stops after the patience limit and keeps the best round', async () => {
    const { team: t } = team([7, 6, 5, 4], 0);
    const result = await forgeSkill(blueprint, t, { ...settings, patience: 2 });
    expect(result.passed).toBe(false);
    expect(result.bestRound).toBe(1);
    expect(result.rounds).toHaveLength(3);
  });

  it('fails when no reviewer returns a usable review', async () => {
    const { team: t } = team([9], 0);
    const broken: Team = { ...t, reviewers: [{ id: 'bad', complete: async () => 'nope' }] };
    await expect(forgeSkill(blueprint, broken, settings)).rejects.toThrow('No reviewer');
  });
});
