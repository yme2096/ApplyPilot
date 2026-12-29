import { describe, expect, it } from 'vitest';
import { compareJobMatches, verifiedOverlaps } from './jobRanking';

describe('job ranking', () => {
  it('ranks verified overlap above a higher neutral score', () => {
    const matches = [
      { eligibilityStatus: 'UNKNOWN', score: 65 },
      { eligibilityStatus: 'UNKNOWN', score: 45, partialMatches: ['Java'] },
      { eligibilityStatus: 'ELIGIBLE', score: 40 }
    ];
    expect(matches.sort(compareJobMatches).map(m => m.score)).toEqual([40, 45, 65]);
  });
  it('deduplicates evidence and puts ineligible results last', () => {
    expect(verifiedOverlaps({matchingRequirements:['Java'],partialMatches:['Java','SQL']})).toEqual(['Java','SQL']);
    expect(compareJobMatches({eligibilityStatus:'NOT_ELIGIBLE',matchingRequirements:['Java']},{eligibilityStatus:'UNKNOWN'})).toBeGreaterThan(0);
  });
});
