import { describe, expect, it } from 'vitest';
import { extractSkill, lintSkill, parseSkill } from '../src/skill-file.ts';

const body =
  `## Steps\n${'Do the concrete thing and write the result to startup/x.md. '.repeat(8)}`.trim();
const valid = `---\nname: startup-x\ndescription: Does the thing for founders when they need the thing done well.\nversion: 1.0.0\ntools: [read_file]\n---\n${body}\n`;

describe('extractSkill', () => {
  it('drops text before the frontmatter', () => {
    expect(extractSkill(`Here you go:\n${valid}`)).toBe(valid);
  });

  it('unwraps a markdown code fence', () => {
    expect(extractSkill(`\`\`\`markdown\n${valid.trim()}\n\`\`\``)).toBe(valid);
  });
});

describe('parseSkill', () => {
  it('reads the frontmatter fields and the body', () => {
    const skill = parseSkill(valid);
    expect(skill?.name).toBe('startup-x');
    expect(skill?.version).toBe('1.0.0');
    expect(skill?.body.startsWith('## Steps')).toBe(true);
  });

  it('returns null without frontmatter', () => {
    expect(parseSkill('# just a heading')).toBeNull();
  });
});

describe('lintSkill', () => {
  it('accepts a valid skill', () => {
    expect(lintSkill(valid, 'startup-x')).toEqual([]);
  });

  it('flags a wrong name, a short description and placeholders', () => {
    const bad =
      valid.replace('startup-x', 'other').replace(/description: .*/, 'description: short') +
      '\nTODO later\n';
    const problems = lintSkill(bad, 'startup-x');
    expect(problems.some((p) => p.includes('name must be'))).toBe(true);
    expect(problems.some((p) => p.includes('description'))).toBe(true);
    expect(problems.some((p) => p.includes('placeholders'))).toBe(true);
  });

  it('flags a body that is too long', () => {
    expect(
      lintSkill(`${valid}${'x'.repeat(6000)}`, 'startup-x').some((p) =>
        p.includes('keep it under'),
      ),
    ).toBe(true);
  });
});
