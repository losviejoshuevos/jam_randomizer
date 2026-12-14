import type {
  PatternConstraints,
  PatternSettings,
} from "@/lib/music/patterns/eligibility";
import { countUncoveredLabels } from "@/lib/music/patterns/eligibility";
import { weightedChoice, type RandomSource } from "@/lib/music/random";

/** Every style keeps its sub-styles in this shape. */
interface ArchetypeLike {
  id: string;
  weight: number;
  patterns: readonly PatternConstraints[];
}

const THEME_COUNT = 4;

/**
 * Chooses the hidden sub-style of a session.
 *
 * An archetype whose own patterns do not suit the chosen mode, meter and level
 * falls back to the generic style pattern for the uncovered themes, so the
 * card would not sound like that sub-style at all. Coverage lowers the chance
 * of such an archetype and leaves out one that covers nothing; when nothing
 * fits, the usual weights stand.
 */
export function chooseArchetype<T extends ArchetypeLike>(
  archetypes: readonly T[],
  random: RandomSource,
  fit?: PatternSettings,
): T {
  const weights = archetypes.map((archetype) => ({
    value: archetype,
    weight: archetype.weight,
  }));
  if (!fit) return weightedChoice(weights, random);

  const suited = archetypes.map((archetype) => {
    const uncovered = countUncoveredLabels(archetype.patterns, fit);
    const coverage = (THEME_COUNT - uncovered) / THEME_COUNT;
    return { value: archetype, weight: archetype.weight * coverage * coverage };
  });
  if (suited.every(({ weight }) => weight === 0)) {
    return weightedChoice(weights, random);
  }
  return weightedChoice(suited, random);
}
