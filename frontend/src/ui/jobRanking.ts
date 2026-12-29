type Match = {
  eligibilityStatus?: string;
  matchingRequirements?: string[];
  partialMatches?: string[];
  missingRequirements?: string[];
  score?: number | string;
};

export function verifiedOverlaps(match?: Match): string[] {
  return [...new Set([...(match?.matchingRequirements ?? []), ...(match?.partialMatches ?? [])])];
}

/** Prefer confirmed eligibility and explicit verified evidence before neutral score components. */
export function compareJobMatches(a?: Match, b?: Match): number {
  const status = (m?: Match) => m?.eligibilityStatus === 'ELIGIBLE' ? 2 : m?.eligibilityStatus === 'NOT_ELIGIBLE' ? 0 : 1;
  return status(b) - status(a)
    || verifiedOverlaps(b).length - verifiedOverlaps(a).length
    || (a?.missingRequirements?.length ?? 0) - (b?.missingRequirements?.length ?? 0)
    || Number(b?.score ?? 0) - Number(a?.score ?? 0);
}
