import { COMPLEXITY_RANK } from "../domain/ranks";
import type {
  Complexity,
  JamSection,
  SectionLabel,
} from "../domain/types";
import { weightedChoice, type RandomSource } from "../random";
import type { PatternComparison } from "./comparison";
import {
  patternFitsSettings,
  type PatternConstraints,
  type PatternSettings,
} from "./eligibility";

/** A pattern the shared selection can compare and weigh, on top of its constraints. */
export interface CandidatePattern extends PatternConstraints {
  roots: string[];
  weight: number;
}

/**
 * What to do when every eligible pattern repeats a section that should be
 * avoided.
 *
 * - `reuse-similar` (jazz, groove): pick from the full eligible list anyway.
 * - `fallback-unless-advanced` (soul): use the style fallback, unless the
 *   selected complexity is advanced.
 */
export type NoDistinctPolicy = "reuse-similar" | "fallback-unless-advanced";

export interface PatternAvoidance {
  /** Earlier sections the picked pattern should not repeat. */
  sections: readonly JamSection[];
  comparison: PatternComparison;
  noDistinctPolicy: NoDistinctPolicy;
}

export interface SelectPatternRequest<P extends CandidatePattern> {
  patterns: readonly P[];
  settings: PatternSettings;
  label: SectionLabel;
  /** Omitted by styles that never compare against earlier sections. */
  avoid?: PatternAvoidance;
  /** The style's own pattern for a theme that no archetype pattern can serve. */
  fallback: P;
  /** Weight of a pattern for the theme; `complexity` is the selected level. */
  weightOf: (
    pattern: P,
    label: SectionLabel,
    complexity: Complexity,
  ) => number;
  random: RandomSource;
}

/** The patterns a style may use for a theme under these settings, in data order. */
export function eligiblePatterns<P extends PatternConstraints>(
  patterns: readonly P[],
  settings: PatternSettings,
  label: SectionLabel,
): P[] {
  return patterns.filter((pattern) => patternFitsSettings(pattern, settings, label));
}

/**
 * Boosts patterns that ask for a higher complexity once a higher level is
 * selected; at the easy level the weight is returned unchanged.
 */
export function complexityWeight(
  weight: number,
  minimumComplexity: Complexity | undefined,
  complexity: Complexity,
): number {
  if (complexity === "easy") return weight;
  const rank = COMPLEXITY_RANK[minimumComplexity ?? "easy"];
  return weight * (1 + rank * (complexity === "advanced" ? 4 : 2));
}

/**
 * The selection every pattern style shares: keep the patterns that fit the
 * theme, drop those repeating the avoided sections, then draw by weight.
 * Returns `fallback` when nothing fits, or when the avoidance policy asks for
 * it. Draws exactly one random value whenever a real choice is made.
 */
export function selectPattern<P extends CandidatePattern>(
  request: SelectPatternRequest<P>,
): P {
  const { patterns, settings, label, avoid, fallback, weightOf, random } =
    request;
  const candidates = eligiblePatterns(patterns, settings, label);
  if (candidates.length === 0) return fallback;

  let selectable = candidates;
  if (avoid) {
    const { sections, comparison, noDistinctPolicy } = avoid;
    const distinct = candidates.filter((candidate) =>
      sections.every((section) => !comparison.tooSimilar(candidate.roots, section)),
    );
    if (distinct.length > 0) {
      selectable = distinct;
    } else if (
      noDistinctPolicy === "fallback-unless-advanced" &&
      sections.length > 0 &&
      settings.complexity !== "advanced"
    ) {
      return fallback;
    }
  }

  return weightedChoice(
    selectable.map((candidate) => ({
      value: candidate,
      weight: weightOf(candidate, label, settings.complexity),
    })),
    random,
  );
}
