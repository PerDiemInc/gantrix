import { describe, expect, it } from 'vitest';
import { missingIdeas, parseReview } from '../src/review.ts';

describe('parseReview', () => {
  it('parses JSON surrounded by prose and clamps the score', () => {
    const review = parseReview(
      'claude',
      'Sure!\n{"score": 12, "problems": ["a"], "fixes": ["b", 3]}\nThanks',
    );
    expect(review).toEqual({ reviewer: 'claude', score: 10, problems: ['a'], fixes: ['b'] });
  });

  it('accepts a numeric string score', () => {
    expect(parseReview('x', '{"score":"7.5"}')?.score).toBe(7.5);
  });

  it('returns null for unusable replies', () => {
    expect(parseReview('x', 'no json here')).toBeNull();
    expect(parseReview('x', '{"score": "high"}')).toBeNull();
    expect(parseReview('x', '{bad json}')).toBeNull();
  });
});

describe('missingIdeas', () => {
  it('matches case-insensitively and reports what is absent', () => {
    expect(missingIdeas('The Riskiest ASSUMPTION is price.', ['assumption', 'interview'])).toEqual([
      'interview',
    ]);
  });
});
