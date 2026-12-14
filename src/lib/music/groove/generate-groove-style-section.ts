import { developPhrase } from "../structure/develop-phrase";
import type { StyleProfile } from "../domain/style-profile";
import type {
  Complexity,
  GenerationSettings,
  HarmonicFunction,
  JamSection,
  SectionLabel,
  Seed,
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
import type {
  GrooveChordCategory,
  GroovePattern,
  GrooveStyleConfig,
} from "./groove-style-types";

const EXPLICIT_SUFFIX = /(?:maj7#11|maj9#11|maj7|maj9|mMaj7|6\/9|add2|add4|add9|sus2|sus4|7sus4|9sus4|13sus4|13b9|7alt|7#9|7b9|7b5|dim7|dim|aug|11|13|9|7|6|5)$/;

function structuralRoot(roman: string): string {
  return roman.replace(EXPLICIT_SUFFIX, "");
}

/**
 * A groove style keeps a new theme from repeating an earlier one position by
 * position: the same length with three of four roots in place is a repeat.
 */
const REPEATS_EARLIER_SECTION = positionalComparison(structuralRoot);

function chordCategory(
  root: string,
  harmonicFunction: HarmonicFunction,
  pattern: GroovePattern,
): GrooveChordCategory {
  const minor = /(?:^|[b#])[iv]+$/.test(root);
  if (pattern.tags?.includes("sus") && !minor) return "suspended";
  if (harmonicFunction === "dominant") return "dominant";
  if (harmonicFunction === "tonic") return minor ? "tonic-minor" : "tonic-major";
  return minor ? "minor" : "major";
}

function colorRoman(
  rawRoot: string,
  harmonicFunction: HarmonicFunction,
  pattern: GroovePattern,
  settings: GenerationSettings,
  config: GrooveStyleConfig,
  random: RandomSource,
): string {
  if (EXPLICIT_SUFFIX.test(rawRoot) || settings.complexity === "easy") return rawRoot;
  const category = chordCategory(rawRoot, harmonicFunction, pattern);
  const suffix = weightedChoice(config.palette[settings.complexity][category], random);
  return `${rawRoot}${suffix}`;
}

function fallbackPattern(
  settings: GenerationSettings,
  label: SectionLabel,
): GroovePattern {
  const minor = settings.mode === "minor";
  if (label === "D") {
    return {
      id: "groove-fallback-ending",
      roots: minor ? ["iv", "V", "i"] : ["IV", "V", "I"],
      functions: ["predominant", "dominant", "tonic"],
      durations: [1, 1, 2],
      weight: 1,
      modes: [settings.mode],
      sections: [label],
      minimumFreedom: "strict",
      tags: ["ending"],
    };
  }
  if (label === "B") {
    return {
      id: "groove-fallback-development",
      roots: minor ? ["i", "bVII", "bVI", "V"] : ["I", "IV", "vi", "V"],
      functions: minor
        ? ["tonic", "color", "predominant", "dominant"]
        : ["tonic", "predominant", "tonic", "dominant"],
      durations: [2, 2, 2, 2],
      weight: 1,
      modes: [settings.mode],
      sections: [label],
      minimumFreedom: "strict",
      tags: ["release"],
    };
  }
  if (label === "C") {
    return {
      id: "groove-fallback-bridge",
      roots: minor ? ["bVI", "bVII", "i"] : ["IV", "I", "V"],
      functions: ["predominant", "color", "tonic"],
      durations: [2, 2, 4],
      weight: 1,
      modes: [settings.mode],
      sections: [label],
      minimumFreedom: "strict",
      tags: ["bridge"],
    };
  }
  return {
    id: "groove-fallback-theme",
    roots: minor ? ["i", "iv"] : ["I", "IV"],
    functions: ["tonic", "predominant"],
    durations: [4, 4],
    weight: 1,
    modes: [settings.mode],
    sections: [label],
    minimumFreedom: "strict",
    tags: ["hook"],
  };
}

/** A pattern weighs more for the themes its tags were written for. */
function themeWeight(
  pattern: GroovePattern,
  label: SectionLabel,
  complexity: Complexity,
): number {
  let weight = complexityWeight(pattern.weight, pattern.minimumComplexity, complexity);
  if (label === "A" && pattern.tags?.includes("hook")) weight *= 1.7;
  if (label === "B" && pattern.tags?.includes("release")) weight *= 1.45;
  if (label === "C" && pattern.tags?.includes("bridge")) weight *= 1.8;
  if (label === "D" && pattern.tags?.includes("ending")) weight *= 2.4;
  return weight;
}

export function generateGrooveStyleSection(request: {
  seed: Seed;
  settings: GenerationSettings;
  styleProfile: StyleProfile;
  label: SectionLabel;
  config: GrooveStyleConfig;
  avoidSections?: JamSection[];
}): GenerationResult<JamSection> {
  const {
    seed,
    settings,
    styleProfile,
    label,
    config,
    avoidSections = [],
  } = request;
  const random = createSeededRandom(
    deriveSeed(seed, `${config.styleId}:section:${label}`),
  );
  const archetype = config.archetype(
    styleProfile.archetypeId ?? config.defaultArchetypeId,
  );
  const selected = selectPattern({
    patterns: archetype.patterns,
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
    namespace: `${config.styleId}:${label}`,
    settings,
    label,
    archetypeId: styleProfile.archetypeId,
    usedFallback: selected.id.startsWith("groove-fallback"),
    color: (root, harmonicFunction) => colorRoman(
      root,
      harmonicFunction,
      selected,
      settings,
      config,
      random,
    ),
    functionOf: (index) => planned.functions[index] ?? "color",
  });
}
