export interface ParsedSkill {
  name: string;
  description: string;
  version: string;
  body: string;
}

export const MAX_BODY_CHARS = 5000;

export function extractSkill(reply: string): string {
  const fenced = reply.match(/```(?:markdown|md)?\s*\n(---[\s\S]*?)\n```\s*$/);
  const text = fenced?.[1] ?? reply;
  const start = text.indexOf('---');
  return `${(start >= 0 ? text.slice(start) : text).trim()}\n`;
}

export function parseSkill(text: string): ParsedSkill | null {
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return null;
  const fields = new Map<string, string>();
  for (const line of (match[1] ?? '').split('\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) fields.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
  }
  return {
    name: fields.get('name') ?? '',
    description: fields.get('description') ?? '',
    version: fields.get('version') ?? '',
    body: (match[2] ?? '').trim(),
  };
}

export function lintSkill(text: string, expectedName: string): string[] {
  const skill = parseSkill(text);
  if (!skill) return ['The file must start with a --- frontmatter block.'];
  const problems: string[] = [];
  if (skill.name !== expectedName) problems.push(`name must be exactly "${expectedName}".`);
  if (skill.description.length < 40 || skill.description.length > 400) {
    problems.push(
      'description must be one line of 40 to 400 characters saying what it does and when.',
    );
  }
  if (!/^\d+\.\d+\.\d+$/.test(skill.version)) problems.push('version must look like 1.0.0.');
  if (skill.body.length < 300) problems.push('The body is too short to guide an agent.');
  if (skill.body.length > MAX_BODY_CHARS) {
    problems.push(`The body is ${skill.body.length} characters; keep it under ${MAX_BODY_CHARS}.`);
  }
  if (/\b(TODO|TBD|lorem ipsum)\b|\[(insert|your)[^\]]*\]/i.test(skill.body)) {
    problems.push('Remove placeholders such as TODO, TBD or [insert ...].');
  }
  if (!/^#{2,3} /m.test(skill.body)) problems.push('Use ## headings to structure the body.');
  return problems;
}
