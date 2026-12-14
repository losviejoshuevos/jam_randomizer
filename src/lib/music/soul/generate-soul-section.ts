import { developPhrase } from "../structure/develop-phrase";
import { soulArchetype, type SoulPattern } from "@/data/styles/soul";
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
  rootSetComparison,
  selectPattern,
} from "../patterns";
import {
  createSeededRandom,
  deriveSeed,
  weightedChoice,
  type RandomSource,
} from "../random";

const EXPLICIT_SUFFIX = /(?:maj7|maj9|6\/9|add2|add4|add9|sus2|sus4|7sus4|9sus4|13sus4|7#9|7b9|7b5|dim7|dim|aug|11|13|9|7|6|5)$/;

function structuralRoot(roman: string): string {
  return roman.replace(EXPLICIT_SUFFIX, "");
}

/**
 * Soul keeps a new theme from repeating an earlier one by its set of roots:
 * the same roots in any order count as the same progression.
 */
const REPEATS_EARLIER_SECTION = rootSetComparison(structuralRoot);

function weightedSuffix(root: string, settings: GenerationSettings, random: RandomSource): string {
  const lower = /(?:^|[b#])[iv]+$/.test(root);
  let choices: WeightedValue<string>[];

  if (settings.complexity === "easy") {
    return "";
  }

  if (settings.complexity === "medium") {
    choices = lower
      ? [{ value: "", weight: 24 }, { value: "7", weight: 58 }, { value: "9", weight: 18 }]
      : root === "V"
        ? [{ value: "7", weight: 55 }, { value: "9", weight: 20 }, { value: "7sus4", weight: 12 }, { value: "", weight: 13 }]
        : [{ value: "", weight: 18 }, { value: "6", weight: 18 }, { value: "maj7", weight: 36 }, { value: "add9", weight: 28 }];
  } else {
    choices = lower
      ? [{ value: "7", weight: 24 }, { value: "9", weight: 42 }, { value: "11", weight: 28 }, { value: "", weight: 6 }]
      : root === "V"
        ? [{ value: "7", weight: 18 }, { value: "9", weight: 25 }, { value: "13", weight: 34 }, { value: "7b9", weight: 8 }, { value: "9sus4", weight: 9 }, { value: "", weight: 6 }]
        : [{ value: "maj7", weight: 20 }, { value: "maj9", weight: 36 }, { value: "6/9", weight: 24 }, { value: "add9", weight: 14 }, { value: "", weight: 6 }];
  }

  return weightedChoice(choices, random);
}

function colorRoman(rawRoot: string, settings: GenerationSettings, random: RandomSource): string {
  if (rawRoot.includes("/@") || rawRoot === "V7/V" || EXPLICIT_SUFFIX.test(rawRoot)) return rawRoot;
  return `${rawRoot}${weightedSuffix(rawRoot, settings, random)}`;
}

function harmonicFunction(roman: string): HarmonicFunction {
  const root = roman.replace(EXPLICIT_SUFFIX, "");
  if (/^(?:I|i|iii|vi|bIII)$/.test(root)) return "tonic";
  if (/^(?:IV|iv|ii|bVI|#IV)$/.test(root)) return "predominant";
  if (/^(?:V|v)$/.test(root) || roman === "V7/V") return "dominant";
  return "color";
}

function fallbackPattern(settings: GenerationSettings, label: SectionLabel): SoulPattern {
  const minor = settings.mode === "minor";
  const rootsByLabel: Record<SectionLabel, string[]> = minor
    ? {
        A: ["i", "iv"],
        B: ["i", "bVII", "bVI", "v"],
        C: ["iv", "bVI", "V", "i"],
        D: ["iv", "V", "i"],
      }
    : {
        A: ["I", "IV"],
        B: ["I", "vi", "IV", "V"],
        C: ["ii", "V", "IV", "I"],
        D: ["IV", "V", "I"],
      };
  const durationsByLabel: Record<SectionLabel, number[]> = {
    A: [2, 2],
    B: [1, 1, 1, 1],
    C: [1, 1, 1, 1],
    D: [1, 1, 2],
  };
  return {
    id: label === "D" ? "fallback-ending" : "fallback-groove",
    roots: rootsByLabel[label],
    durations: durationsByLabel[label],
    weight: 1,
    modes: [settings.mode],
    sections: [label],
    minimumFreedom: "strict",
    minimumComplexity: "easy",
    tags: label === "D" ? ["ending"] : ["hook", "vamp"],
  };
}

/** A pattern weighs more for the themes its tags were written for. */
function themeWeight(
  pattern: SoulPattern,
  label: SectionLabel,
  complexity: Complexity,
): number {
  let weight = complexityWeight(pattern.weight, pattern.minimumComplexity, complexity);
  if (label === "A" && (pattern.tags?.includes("hook") || pattern.tags?.includes("vamp"))) weight *= 1.7;
  if (label === "B" && pattern.tags?.includes("chorus")) weight *= 1.45;
  if (label === "C" && pattern.tags?.includes("bridge")) weight *= 2;
  if (label === "D" && pattern.tags?.includes("ending")) weight *= 3;
  return weight;
}

export function generateSoulSection(request: {
  seed: Seed;
  settings: GenerationSettings;
  styleProfile: StyleProfile;
  label: SectionLabel;
  avoidSections?: JamSection[];
}): GenerationResult<JamSection> {
  const { seed, settings, styleProfile, label, avoidSections = [] } = request;
  const random = createSeededRandom(deriveSeed(seed, `soul:section:${label}`));
  const config = soulArchetype(styleProfile.archetypeId ?? "motown-pop");
  const selected = selectPattern({
    patterns: config.patterns,
    settings,
    label,
    avoid: {
      sections: avoidSections,
      comparison: REPEATS_EARLIER_SECTION,
      // Below advanced, repeating an earlier progression is worse than the plain fallback.
      noDistinctPolicy: "fallback-unless-advanced",
    },
    fallback: fallbackPattern(settings, label),
    weightOf: themeWeight,
    random,
  });
  const planned = developPhrase({ roots: selected.roots, durations: selected.durations, functions: selected.roots.map(harmonicFunction) }, settings, styleProfile, label, seed);
  return materializePatternSection({
    planned,
    seed,
    namespace: `soul:${label}`,
    settings,
    label,
    archetypeId: styleProfile.archetypeId,
    usedFallback: selected.id.startsWith("fallback"),
    color: (root) => colorRoman(root, settings, random),
    functionOf: (index, roman) => planned.functions[index] ?? harmonicFunction(roman),
  });
}
