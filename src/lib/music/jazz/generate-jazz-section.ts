import { developPhrase } from "../structure/develop-phrase";
import { jazzArchetype, type JazzPattern } from "@/data/styles/jazz";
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
  positionalComparison,
  selectPattern,
} from "../patterns";
import {
  createSeededRandom,
  deriveSeed,
  weightedChoice,
  type RandomSource,
} from "../random";

const EXPLICIT_SUFFIX = /(?:maj7#11|maj9#11|maj7|maj9|6\/9|add2|add4|add9|sus2|sus4|7sus4|9sus4|13sus4|13b9|7alt|7#9|7b9|7b5|dim7|dim|aug|11|13|9|7|6|5)$/;

function structuralRoot(roman: string): string {
  return roman.replace(EXPLICIT_SUFFIX, "");
}

/**
 * Jazz keeps a new theme from repeating an earlier one position by position:
 * the same length with three of four roots in place counts as a repeat.
 */
const REPEATS_EARLIER_SECTION = positionalComparison(structuralRoot);

function suffix(
  root: string,
  harmonicFunction: HarmonicFunction,
  pattern: JazzPattern,
  settings: GenerationSettings,
  random: RandomSource,
): string {
  if (settings.complexity === "easy") return "";
  const lower = /(?:^|[b#])[iv]+$/.test(root);
  const sus = pattern.tags?.includes("sus") && !lower;
  let choices: WeightedValue<string>[];

  if (settings.complexity === "medium") {
    if (sus) choices = [{ value: "7sus4", weight: 78 }, { value: "sus4", weight: 22 }];
    else if (harmonicFunction === "dominant") choices = [{ value: "7", weight: 68 }, { value: "9", weight: 24 }, { value: "", weight: 8 }];
    else if (lower) choices = [{ value: "7", weight: 65 }, { value: "9", weight: 22 }, { value: "", weight: 13 }];
    else if (harmonicFunction === "tonic") choices = [{ value: "maj7", weight: 50 }, { value: "6", weight: 28 }, { value: "", weight: 22 }];
    else choices = [{ value: "maj7", weight: 42 }, { value: "7", weight: 28 }, { value: "6", weight: 15 }, { value: "", weight: 15 }];
  } else if (sus) {
    choices = [{ value: "13sus4", weight: 45 }, { value: "9sus4", weight: 35 }, { value: "7sus4", weight: 20 }];
  } else if (harmonicFunction === "dominant") {
    choices = root === "bII"
      ? [{ value: "13", weight: 42 }, { value: "9", weight: 30 }, { value: "7", weight: 18 }, { value: "7b5", weight: 10 }]
      : [{ value: "13", weight: 25 }, { value: "9", weight: 20 }, { value: "7b9", weight: 18 }, { value: "7#9", weight: 13 }, { value: "7alt", weight: 12 }, { value: "13b9", weight: 7 }, { value: "7", weight: 5 }];
  } else if (lower) {
    choices = [{ value: "9", weight: 38 }, { value: "11", weight: 32 }, { value: "7", weight: 24 }, { value: "", weight: 6 }];
  } else if (harmonicFunction === "tonic") {
    choices = [{ value: "maj9", weight: 32 }, { value: "6/9", weight: 25 }, { value: "maj7", weight: 20 }, { value: "maj7#11", weight: pattern.tags?.includes("modal") ? 17 : 8 }, { value: "6", weight: 10 }, { value: "", weight: 5 }];
  } else {
    choices = [{ value: "maj9", weight: 28 }, { value: "maj7#11", weight: 24 }, { value: "13", weight: 18 }, { value: "9", weight: 15 }, { value: "maj7", weight: 10 }, { value: "", weight: 5 }];
  }
  return weightedChoice(choices, random);
}

function coloredRoman(
  rawRoot: string,
  harmonicFunction: HarmonicFunction,
  pattern: JazzPattern,
  settings: GenerationSettings,
  random: RandomSource,
): string {
  if (EXPLICIT_SUFFIX.test(rawRoot)) return rawRoot;
  return `${rawRoot}${suffix(rawRoot, harmonicFunction, pattern, settings, random)}`;
}

function fallbackPattern(settings: GenerationSettings, label: SectionLabel): JazzPattern {
  const minor = settings.mode === "minor";
  if (label === "D") {
    return {
      id: "jazz-fallback-ending",
      roots: minor ? ["iv", "V", "i"] : ["ii", "V", "I"],
      functions: ["predominant", "dominant", "tonic"],
      durations: [2, 2, 4],
      weight: 1,
      modes: [settings.mode],
      sections: [label],
      minimumFreedom: "strict",
      minimumComplexity: "easy",
      tags: ["ending"],
    };
  }
  if (label === "B") {
    return {
      id: "jazz-fallback-development",
      roots: minor ? ["i", "bVII", "bVI", "V"] : ["I", "IV", "ii", "V"],
      functions: minor
        ? ["tonic", "color", "predominant", "dominant"]
        : ["tonic", "predominant", "predominant", "dominant"],
      durations: [2, 2, 2, 2],
      weight: 1,
      modes: [settings.mode],
      sections: [label],
      minimumFreedom: "strict",
      minimumComplexity: "easy",
      tags: ["release"],
    };
  }
  if (label === "C") {
    return {
      id: "jazz-fallback-bridge",
      roots: minor ? ["bIII", "iv", "V", "i"] : ["IV", "I", "ii", "V"],
      functions: minor
        ? ["tonic", "predominant", "dominant", "tonic"]
        : ["predominant", "tonic", "predominant", "dominant"],
      durations: [2, 2, 2, 2],
      weight: 1,
      modes: [settings.mode],
      sections: [label],
      minimumFreedom: "strict",
      minimumComplexity: "easy",
      tags: ["bridge"],
    };
  }
  return {
    id: "jazz-fallback-form",
    roots: minor ? ["i", "iv", "V", "i"] : ["I", "vi", "ii", "V"],
    functions: minor ? ["tonic", "predominant", "dominant", "tonic"] : ["tonic", "tonic", "predominant", "dominant"],
    durations: [2, 2, 2, 2],
    weight: 1,
    modes: [settings.mode],
    sections: [label],
    minimumFreedom: "strict",
    minimumComplexity: "easy",
    tags: label === "A" ? ["hook"] : ["release"],
  };
}

/** A pattern weighs more for the themes its tags were written for. */
function themeWeight(
  pattern: JazzPattern,
  label: SectionLabel,
  complexity: Complexity,
): number {
  let weight = complexityWeight(pattern.weight, pattern.minimumComplexity, complexity);
  if (label === "A" && pattern.tags?.includes("hook")) weight *= 1.8;
  if (label === "B" && pattern.tags?.includes("release")) weight *= 1.5;
  if (label === "C" && pattern.tags?.includes("bridge")) weight *= 2;
  if (label === "D" && pattern.tags?.includes("ending")) weight *= 3;
  return weight;
}

export function generateJazzSection(request: {
  seed: Seed;
  settings: GenerationSettings;
  styleProfile: StyleProfile;
  label: SectionLabel;
  avoidSections?: JamSection[];
}): GenerationResult<JamSection> {
  const { seed, settings, styleProfile, label, avoidSections = [] } = request;
  const random = createSeededRandom(deriveSeed(seed, `jazz:section:${label}`));
  const config = jazzArchetype(styleProfile.archetypeId ?? "swing-standard");
  const selected = selectPattern({
    patterns: config.patterns,
    settings,
    label,
    avoid: {
      sections: avoidSections,
      comparison: REPEATS_EARLIER_SECTION,
      // A repeat of an earlier progression still beats the plain fallback.
      noDistinctPolicy: "reuse-similar",
    },
    fallback: fallbackPattern(settings, label),
    weightOf: themeWeight,
    random,
  });
  const planned = developPhrase({ roots: selected.roots, durations: selected.durations, functions: selected.functions }, settings, styleProfile, label, seed);
  return materializePatternSection({
    planned,
    seed,
    namespace: `jazz:${label}`,
    settings,
    label,
    archetypeId: styleProfile.archetypeId,
    usedFallback: selected.id.startsWith("jazz-fallback"),
    color: (root, harmonicFunction) => coloredRoman(root, harmonicFunction, selected, settings, random),
    functionOf: (index) => planned.functions[index] ?? "color",
  });
}
