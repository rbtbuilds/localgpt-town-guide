// Geographic coverage config.
//
// PHASE 1 = Weymouth + Portland (postcode outcodes DT3 / DT4 / DT5). This is a
// scaffold for an all-Dorset rollout that reuses the same LocalGPT engine:
// expansion is a ONE-LINE change here (swap the predicate body to
// `geo.admin_district === "Dorset"` and update COVERAGE_AREA_NAME) with no
// caller changes. Coverage decisions live here and in postcode validation -- NOT
// in the scope guardrail, which stays permissive and town-agnostic.

export interface CoverageGeo {
  outcode: string;
  admin_district?: string | null;
}

// Phase-1 area name, surfaced in the agent's out-of-area decline copy so the
// message updates automatically when coverage widens.
export const COVERAGE_AREA_NAME = "Weymouth + Portland";

const PHASE1_OUTCODES = new Set(["DT3", "DT4", "DT5"]);

export function isInCoverage(geo: CoverageGeo): boolean {
  return PHASE1_OUTCODES.has(geo.outcode.trim().toUpperCase());
}
