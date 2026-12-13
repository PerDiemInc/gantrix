import type { Review } from './types.ts';

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export function parseReview(reviewer: string, reply: string): Review | null {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data: { score?: unknown; problems?: unknown; fixes?: unknown };
  try {
    data = JSON.parse(reply.slice(start, end + 1));
  } catch {
    return null;
  }
  const score = typeof data.score === 'string' ? Number(data.score) : data.score;
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  return {
    reviewer,
    score: Math.min(10, Math.max(0, score)),
    problems: asStrings(data.problems),
    fixes: asStrings(data.fixes),
  };
}

export function missingIdeas(output: string, mustInclude: string[]): string[] {
  const text = output.toLowerCase();
  return mustInclude.filter((idea) => !text.includes(idea.toLowerCase()));
}
