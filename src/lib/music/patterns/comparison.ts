import type { JamSection } from "../domain/types";

/**
 * Reduces a roman numeral to its structural root, for example `i7b5` to `i`.
 * Every style strips its own suffix alphabet, so the style passes its own
 * function (built from its `EXPLICIT_SUFFIX`) instead of sharing one.
 */
export type StructuralRoot = (roman: string) => string;

/** Decides whether a candidate pattern repeats a section that should be avoided. */
export interface PatternComparison {
  tooSimilar(
    candidateRoots: readonly string[],
    section: JamSection,
  ): boolean;
}

const rootsOf = (romans: readonly string[], structuralRoot: StructuralRoot): string[] =>
  romans.map((roman) => structuralRoot(roman));

/**
 * Positional rule (jazz, groove styles): the pattern repeats the section when
 * both spell the same sequence, or, at equal length, agree in at least 75 % of
 * their positions. The order of the roots matters; the length must match.
 */
export function positionalComparison(
  structuralRoot: StructuralRoot,
): PatternComparison {
  return {
    tooSimilar(candidateRoots, section) {
      const candidate = rootsOf(candidateRoots, structuralRoot);
      const previous = rootsOf(
        section.chords.map(({ roman }) => roman),
        structuralRoot,
      );
      if (candidate.join("|") === previous.join("|")) return true;
      if (candidate.length !== previous.length || candidate.length === 0) {
        return false;
      }
      const overlap = candidate.filter(
        (root, index) => root === previous[index],
      ).length;
      return overlap / candidate.length >= 0.75;
    },
  };
}

/**
 * Root-set rule (soul style): the pattern repeats the section when both spell
 * the same sequence, or, at equal length, share at least 75 % of their roots
 * as sets (Jaccard index). The order of the roots does not matter.
 */
export function rootSetComparison(
  structuralRoot: StructuralRoot,
): PatternComparison {
  return {
    tooSimilar(candidateRoots, section) {
      const candidate = rootsOf(candidateRoots, structuralRoot);
      const previous = rootsOf(
        section.chords.map(({ roman }) => roman),
        structuralRoot,
      );
      if (candidate.join("|") === previous.join("|")) return true;
      if (candidate.length !== previous.length) return false;

      const candidateSet = new Set(candidate);
      const previousSet = new Set(previous);
      const intersection = [...candidateSet].filter((root) =>
        previousSet.has(root),
      ).length;
      const union = new Set([...candidateSet, ...previousSet]).size;
      return union > 0 && intersection / union >= 0.75;
    },
  };
}
