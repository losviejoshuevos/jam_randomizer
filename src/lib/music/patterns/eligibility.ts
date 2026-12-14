import { COMPLEXITY_RANK, FREEDOM_RANK } from "../domain/ranks";
import type {
  Complexity,
  HarmonicFreedom,
  Meter,
  Mode,
  SectionLabel,
} from "../domain/types";

/** The subset of generation settings that decides pattern eligibility. */
export interface PatternSettings {
  mode: Mode;
  meter: Meter;
  complexity: Complexity;
  harmonicFreedom: HarmonicFreedom;
}

/** Fields every style pattern shares, whichever generator materializes it. */
export interface PatternConstraints {
  modes: readonly Mode[];
  sections: readonly SectionLabel[];
  minimumFreedom: HarmonicFreedom;
  minimumComplexity?: Complexity;
  allowedMeters?: readonly Meter[];
  durations?: readonly number[];
}

const SECTION_LABELS: readonly SectionLabel[] = ["A", "B", "C", "D"];

/**
 * One eligibility rule for every style pattern: mode, theme role, freedom,
 * complexity, and meter. A pattern without a field is unrestricted by it,
 * so styles that never declare it keep their previous behaviour.
 */
export function patternFitsSettings(
  pattern: PatternConstraints,
  settings: PatternSettings,
  label: SectionLabel,
): boolean {
  return (
    pattern.modes.includes(settings.mode) &&
    pattern.sections.includes(label) &&
    FREEDOM_RANK[pattern.minimumFreedom] <=
      FREEDOM_RANK[settings.harmonicFreedom] &&
    COMPLEXITY_RANK[pattern.minimumComplexity ?? "easy"] <=
      COMPLEXITY_RANK[settings.complexity] &&
    (pattern.allowedMeters === undefined ||
      pattern.allowedMeters.includes(settings.meter)) &&
    (settings.meter !== "3/4" ||
      pattern.durations === undefined ||
      pattern.durations.every(Number.isInteger))
  );
}

export function countUncoveredLabels(
  patterns: readonly PatternConstraints[],
  settings: PatternSettings,
): number {
  return SECTION_LABELS.filter(
    (label) =>
      !patterns.some((pattern) => patternFitsSettings(pattern, settings, label)),
  ).length;
}
