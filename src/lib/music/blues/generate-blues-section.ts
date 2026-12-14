import { developPhrase } from "../structure/develop-phrase";
import { bluesArchetype, type BluesPattern } from "@/data/styles/blues";
import type { StyleProfile } from "../domain/style-profile";
import type {
  Complexity,
  GenerationSettings,
  HarmonicFunction,
  JamSection,
  SectionLabel,
  Seed,
  WeightedValue,
} from "../domain/types";
import type { GenerationResult } from "../generator/contracts";
import {
  complexityWeight,
  materializePatternSection,
  selectPattern,
} from "../patterns";
import {
  createSeededRandom,
  deriveSeed,
  weightedChoice,
  type RandomSource,
} from "../random";

function contextualRoot(root: string, settings: GenerationSettings): string {
  if (settings.mode !== "minor") return root;
  if (root === "I") return "i";
  if (root === "IV") return "iv";
  if (root === "ii7") return "ii7b5";
  return root;
}

function weightedSuffix(
  root: string,
  settings: GenerationSettings,
  random: RandomSource,
): string {
  const lowercase = /(?:^|[b#])[iv]+$/.test(root);
  let choices: WeightedValue<string>[];

  if (settings.complexity === "easy") {
    choices = [{ value: "7", weight: 1 }];
  } else if (settings.complexity === "medium") {
    choices = lowercase
      ? [{ value: "7", weight: 72 }, { value: "9", weight: 28 }]
      : root === "V"
        ? [{ value: "7", weight: 58 }, { value: "9", weight: 30 }, { value: "7sus4", weight: 12 }]
        : [{ value: "7", weight: 62 }, { value: "9", weight: 30 }, { value: "6", weight: 8 }];
  } else {
    choices = lowercase
      ? [{ value: "7", weight: 30 }, { value: "9", weight: 36 }, { value: "11", weight: 34 }]
      : root === "V"
        ? [
            { value: "7", weight: 22 },
            { value: "9", weight: 22 },
            { value: "13", weight: 22 },
            { value: "7b9", weight: 12 },
            { value: "7#9", weight: 12 },
            { value: "9sus4", weight: 10 },
          ]
        : [{ value: "7", weight: 24 }, { value: "9", weight: 38 }, { value: "13", weight: 30 }, { value: "6", weight: 8 }];
  }

  return weightedChoice(choices, random);
}

function colorRoman(
  rawRoot: string,
  settings: GenerationSettings,
  random: RandomSource,
): string {
  const contextual = contextualRoot(rawRoot, settings);
  const explicit = /(?:dim7|7b5|7#9|7b9|13sus4|9sus4|7sus4|11|13|9|7|6)$/.test(contextual);
  if (explicit) return contextual;
  return `${contextual}${weightedSuffix(contextual, settings, random)}`;
}

function harmonicFunction(roman: string): HarmonicFunction {
  const root = roman.replace(/(?:dim7|7b5|7#9|7b9|13sus4|9sus4|7sus4|11|13|9|7|6)$/, "");
  if (/^(?:I|i)$/.test(root)) return "tonic";
  if (/^(?:IV|iv|ii|#IV)$/.test(root)) return "predominant";
  if (/^(?:V|v)$/.test(root)) return "dominant";
  return "color";
}

/**
 * The jazz-blues phrase device turns some of its sevenths into ninths or
 * thirteenths before the usual coloring; it draws a random value per match.
 */
function developedRoot(root: string, jazzBlues: boolean, random: RandomSource): string {
  const recolored = jazzBlues && /^[b#]?[ivIV]+7$/.test(root) && random.next() < 0.72;
  return recolored ? root.replace(/7$/, root[0] === root[0].toLowerCase() ? "9" : "13") : root;
}

function fallbackPattern(settings: GenerationSettings, label: SectionLabel): BluesPattern {
  return {
    id: label === "D" ? "fallback-ending" : "fallback-12",
    roots: label === "D"
      ? ["I", "IV", "I", "V", "IV", "I"]
      : ["I", "IV", "I", "V", "IV", "I", "V"],
    durations: label === "D"
      ? [4, 2, 2, 1, 1, 2]
      : [4, 2, 2, 1, 1, 1, 1],
    weight: 1,
    modes: [settings.mode],
    sections: [label],
    minimumFreedom: "strict",
    minimumComplexity: "easy",
    tags: label === "D" ? ["ending"] : ["base"],
  };
}

/** A pattern weighs more for the themes its tags were written for. */
function themeWeight(
  pattern: BluesPattern,
  label: SectionLabel,
  complexity: Complexity,
): number {
  let weight = complexityWeight(pattern.weight, pattern.minimumComplexity, complexity);
  if (label === "A" && pattern.tags?.includes("base")) weight *= 1.7;
  if (label === "B" && pattern.tags?.includes("turnaround")) weight *= 1.5;
  if (label === "C" && (pattern.tags?.includes("riff") || pattern.tags?.includes("stop"))) weight *= 1.8;
  if (label === "D" && pattern.tags?.includes("ending")) weight *= 3;
  return weight;
}

export function generateBluesSection(request: {
  seed: Seed;
  settings: GenerationSettings;
  styleProfile: StyleProfile;
  label: SectionLabel;
}): GenerationResult<JamSection> {
  const { seed, settings, styleProfile, label } = request;
  const random = createSeededRandom(deriveSeed(seed, `blues:section:${label}`));
  const config = bluesArchetype(styleProfile.archetypeId ?? "classic-12");
  const selected = selectPattern({
    patterns: config.patterns,
    settings,
    label,
    fallback: fallbackPattern(settings, label),
    weightOf: themeWeight,
    random,
  });
  const planned = developPhrase({ roots: selected.roots, durations: selected.durations, functions: selected.roots.map(harmonicFunction) }, settings, styleProfile, label, seed);
  return materializePatternSection({
    planned,
    seed,
    namespace: `blues:${label}`,
    settings,
    label,
    archetypeId: styleProfile.archetypeId,
    usedFallback: selected.id.startsWith("fallback"),
    color: (root) => colorRoman(developedRoot(root, planned.device?.kind === "jazz-blues", random), settings, random),
    functionOf: (index, roman) => planned.functions[index] ?? harmonicFunction(roman),
  });
}
