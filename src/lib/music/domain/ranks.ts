import type { Complexity, HarmonicFreedom } from "./types";

/** Ordered levels; a pattern requires the selected level or higher. */
export const COMPLEXITY_RANK: Record<Complexity, number> = {
  easy: 0,
  medium: 1,
  advanced: 2,
};

export const FREEDOM_RANK: Record<HarmonicFreedom, number> = {
  strict: 0,
  colorful: 1,
  adventurous: 2,
};
