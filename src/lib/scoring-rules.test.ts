import { describe, expect, it } from 'vitest';
import { DEFAULT_SCORING_WEIGHTS, resolveScoringRules } from './scoring-rules';

describe('resolveScoringRules', () => {
  it('rejects malformed persisted JSON before it reaches scoring or the editor', () => {
    expect(() => resolveScoringRules({ positive_sectors: [{ name: 'Engineering', keywords: 'bad' }] })).toThrow();
    expect(() => resolveScoringRules({ weights: { semantic: '25' } })).toThrow();
    expect(() => resolveScoringRules({ seniority_tiers: [{ name: 'Senior', keywords: [], score_weight: Infinity }] })).toThrow();
  });
  it('keeps explicitly cleared lists and zero weights', () => {
    const rules = resolveScoringRules({
      positive_sectors: [], negative_sectors: [], seniority_tiers: [], disqualifiers: [],
      weights: { ...DEFAULT_SCORING_WEIGHTS, semantic: 0 },
    });
    expect(rules.disqualifiers).toEqual([]);
    expect(rules.weights.semantic).toBe(0);
  });

  it('uses the shared defaults without adding hidden dealbreakers', () => {
    const rules = resolveScoringRules();
    expect(rules.disqualifiers).toEqual([]);
    expect(rules.weights).toEqual(DEFAULT_SCORING_WEIGHTS);
  });
});
