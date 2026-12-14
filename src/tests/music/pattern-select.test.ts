import {
  jazzArchetype,
  resolveJazzStyleProfile,
  resolveNeoSoulStyleProfile,
  resolveSoulStyleProfile,
} from "@/data/styles";
import { neoSoulArchetype } from "@/data/styles/neo-soul";
import { soulArchetype } from "@/data/styles/soul";
import type {
  Complexity,
  GenerationSettings,
  JamSection,
  SectionLabel,
} from "@/lib/music/domain/types";
import { generateConfiguredGrooveSection } from "@/lib/music/groove/generate-configured-groove-section";
import { generateJazzSection } from "@/lib/music/jazz/generate-jazz-section";
import { generateSoulSection } from "@/lib/music/soul/generate-soul-section";
import {
  complexityWeight,
  eligiblePatterns,
  patternFitsSettings,
  positionalComparison,
  selectPattern,
  type CandidatePattern,
  type PatternSettings,
} from "@/lib/music/patterns";
import type { RandomSource } from "@/lib/music/random";
import { describe, expect, it } from "vitest";

interface TestPattern extends CandidatePattern {
  id: string;
  tags?: string[];
}

function pattern(id: string, overrides: Partial<TestPattern> = {}): TestPattern {
  return {
    id,
    roots: [id],
    weight: 1,
    modes: ["major", "minor"],
    sections: ["A", "B", "C", "D"],
    minimumFreedom: "strict",
    ...overrides,
  };
}

const settings = (overrides: Partial<PatternSettings> = {}): PatternSettings => ({
  mode: "major",
  meter: "4/4",
  complexity: "medium",
  harmonicFreedom: "colorful",
  ...overrides,
});

function section(roots: string[], label: SectionLabel = "B"): JamSection {
  let startBar = 0;
  const chords = roots.map((roman, index) => {
    const chord = {
      id: `chord-${index}`,
      source: "generated" as const,
      roman,
      renderedSymbol: roman,
      harmonicFunction: "color" as const,
      startBar,
      durationBars: 1,
    };
    startBar += 1;
    return chord;
  });
  return {
    id: "section",
    label,
    displayName: `Тема ${label}`,
    role: "development",
    bars: startBar,
    repeats: 1,
    locked: false,
    generationSeed: "seed",
    harmonySettings: {
      key: "C",
      mode: "major",
      complexity: "easy",
      harmonicFreedom: "strict",
    },
    chords,
  };
}

/** A random source that answers a fixed sequence of values and counts its calls. */
function scripted(values: number[]): { random: RandomSource; calls: () => number } {
  let count = 0;
  return {
    random: {
      next: () => {
        const value = values[count % values.length];
        count += 1;
        return value;
      },
    },
    calls: () => count,
  };
}

const fallback = pattern("fallback");
const baseWeight = (candidate: TestPattern): number => candidate.weight;
const exactRoots = (roman: string): string => roman;

describe("pattern filter", () => {
  const fits = (candidate: TestPattern, selected: PatternSettings, label: SectionLabel = "A") =>
    patternFitsSettings(candidate, selected, label);

  it("keeps only the patterns written for the selected mode", () => {
    const minor = pattern("minor", { modes: ["minor"] });
    expect(fits(minor, settings({ mode: "major" }))).toBe(false);
    expect(fits(minor, settings({ mode: "minor" }))).toBe(true);
  });

  it("keeps only the patterns written for the theme", () => {
    const themeOnly = pattern("theme", { sections: ["A"] });
    expect(fits(themeOnly, settings(), "A")).toBe(true);
    expect(fits(themeOnly, settings(), "B")).toBe(false);
    expect(fits(themeOnly, settings(), "D")).toBe(false);
  });

  it("needs the selected freedom to reach the minimum of the pattern", () => {
    const adventurous = pattern("adventurous", { minimumFreedom: "adventurous" });
    expect(fits(adventurous, settings({ harmonicFreedom: "strict" }))).toBe(false);
    expect(fits(adventurous, settings({ harmonicFreedom: "colorful" }))).toBe(false);
    expect(fits(adventurous, settings({ harmonicFreedom: "adventurous" }))).toBe(true);
    expect(fits(pattern("plain"), settings({ harmonicFreedom: "strict" }))).toBe(true);
  });

  it("needs the selected complexity to reach the minimum of the pattern", () => {
    const advanced = pattern("advanced", { minimumComplexity: "advanced" });
    expect(fits(advanced, settings({ complexity: "easy" }))).toBe(false);
    expect(fits(advanced, settings({ complexity: "medium" }))).toBe(false);
    expect(fits(advanced, settings({ complexity: "advanced" }))).toBe(true);
  });

  it("keeps a pattern with allowed meters only in those meters", () => {
    const waltz = pattern("waltz", { allowedMeters: ["3/4"] });
    expect(fits(waltz, settings({ meter: "3/4" }))).toBe(true);
    expect(fits(waltz, settings({ meter: "4/4" }))).toBe(false);
  });

  it("drops half-bar events from 3/4", () => {
    const syncopated = pattern("syncopated", { durations: [2, 0.5, 0.5, 1] });
    expect(fits(syncopated, settings({ meter: "3/4" }))).toBe(false);
    expect(fits(syncopated, settings({ meter: "4/4" }))).toBe(true);
    expect(fits(pattern("plain", { durations: [2, 2, 2] }), settings({ meter: "3/4" }))).toBe(true);
  });

  it("leaves a pattern without the optional fields unrestricted", () => {
    const bare = pattern("bare");
    for (const complexity of ["easy", "medium", "advanced"] as const) {
      for (const meter of ["4/4", "3/4"] as const) {
        expect(fits(bare, settings({ complexity, meter }), "C")).toBe(true);
      }
    }
  });

  it("needs every condition to hold at once", () => {
    const demanding = pattern("demanding", {
      modes: ["minor"],
      sections: ["D"],
      minimumFreedom: "adventurous",
      minimumComplexity: "advanced",
      allowedMeters: ["3/4"],
      durations: [1, 2],
    });
    expect(fits(demanding, settings({ mode: "minor", meter: "3/4", complexity: "advanced", harmonicFreedom: "adventurous" }), "D")).toBe(true);
    expect(fits(demanding, settings({ mode: "minor", meter: "3/4", complexity: "advanced", harmonicFreedom: "colorful" }), "D")).toBe(false);
    expect(fits(demanding, settings({ mode: "minor", meter: "4/4", complexity: "advanced", harmonicFreedom: "adventurous" }), "D")).toBe(false);
  });

  it("keeps the data order of the eligible patterns", () => {
    const first = pattern("first");
    const skipped = pattern("skipped", { modes: ["minor"] });
    const last = pattern("last", { sections: ["A"] });
    expect(eligiblePatterns([first, skipped, last], settings(), "A")).toEqual([first, last]);
    expect(eligiblePatterns([first, skipped, last], settings({ mode: "minor" }), "B")).toEqual([first, skipped]);
  });
});

describe("complexityWeight", () => {
  it("leaves every weight alone at the easy level", () => {
    expect(complexityWeight(8, "advanced", "easy")).toBe(8);
    expect(complexityWeight(8, undefined, "easy")).toBe(8);
  });

  it("boosts by rank at the medium level", () => {
    expect(complexityWeight(10, "easy", "medium")).toBe(10);
    expect(complexityWeight(10, "medium", "medium")).toBe(30);
    expect(complexityWeight(10, "advanced", "medium")).toBe(50);
  });

  it("boosts by rank twice as steeply at the advanced level", () => {
    expect(complexityWeight(10, "easy", "advanced")).toBe(10);
    expect(complexityWeight(10, "medium", "advanced")).toBe(50);
    expect(complexityWeight(10, "advanced", "advanced")).toBe(90);
  });

  it("treats a pattern without a minimum complexity as easy", () => {
    expect(complexityWeight(7, undefined, "medium")).toBe(7);
    expect(complexityWeight(7, undefined, "advanced")).toBe(7);
  });
});

describe("selectPattern", () => {
  it("returns the fallback when no pattern fits the theme", () => {
    const { random, calls } = scripted([0.5]);
    const selected = selectPattern({
      patterns: [pattern("minor", { modes: ["minor"] })],
      settings: settings(),
      label: "A",
      fallback,
      weightOf: baseWeight,
      random,
    });
    expect(selected).toBe(fallback);
    expect(calls()).toBe(0);
  });

  it("draws one random value and picks by weight among the eligible patterns", () => {
    const light = pattern("light", { weight: 1 });
    const heavy = pattern("heavy", { weight: 3 });
    const draw = (value: number): TestPattern => {
      const { random, calls } = scripted([value]);
      const selected = selectPattern({
        patterns: [light, heavy],
        settings: settings(),
        label: "A",
        fallback,
        weightOf: baseWeight,
        random,
      });
      expect(calls()).toBe(1);
      return selected;
    };
    expect(draw(0.24)).toBe(light);
    expect(draw(0.25)).toBe(heavy);
    expect(draw(0.99)).toBe(heavy);
  });

  it("hands the theme label and the selected complexity to the weight function", () => {
    const seen: [string, SectionLabel, Complexity][] = [];
    selectPattern({
      patterns: [pattern("a")],
      settings: settings({ complexity: "advanced" }),
      label: "C",
      fallback,
      weightOf: (candidate, label, complexity) => {
        seen.push([candidate.id, label, complexity]);
        return candidate.weight;
      },
      random: scripted([0]).random,
    });
    expect(seen).toEqual([["a", "C", "advanced"]]);
  });

  it("skips an ineligible pattern of zero weight without drawing for it", () => {
    const silent = pattern("silent", { weight: 0 });
    const heard = pattern("heard", { weight: 2 });
    const selected = selectPattern({
      patterns: [silent, heard],
      settings: settings(),
      label: "A",
      fallback,
      weightOf: baseWeight,
      random: scripted([0]).random,
    });
    expect(selected).toBe(heard);
  });
});

describe("selectPattern with avoided sections", () => {
  const repeated = pattern("repeated", { roots: ["I", "vi", "ii", "V"] });
  const fresh = pattern("fresh", { roots: ["i", "bVII", "bVI", "V"] });
  const earlier = section(["I", "vi", "ii", "V"]);
  const comparison = positionalComparison(exactRoots);
  const select = (
    patterns: TestPattern[],
    avoidSections: JamSection[],
    noDistinctPolicy: "reuse-similar" | "fallback-unless-advanced",
    value = 0,
    complexity: Complexity = "medium",
    compare = comparison,
  ): TestPattern =>
    selectPattern({
      patterns,
      settings: settings({ complexity }),
      label: "B",
      fallback,
      avoid: { sections: avoidSections, comparison: compare, noDistinctPolicy },
      weightOf: baseWeight,
      random: scripted([value]).random,
    });

  it("picks only among the patterns that differ from the avoided sections", () => {
    expect(select([repeated, fresh], [earlier], "reuse-similar", 0)).toBe(fresh);
    expect(select([repeated, fresh], [earlier], "fallback-unless-advanced", 0.99)).toBe(fresh);
  });

  it("compares against the structural roots, not the colored chords", () => {
    const colored = section(["Imaj9", "vi9", "ii9", "V13"]);
    const strip = (roman: string): string => roman.replace(/(?:maj9|9|13)$/, "");
    expect(
      select([repeated, fresh], [colored], "reuse-similar", 0, "medium", positionalComparison(strip)),
    ).toBe(fresh);
    expect(select([repeated, fresh], [colored], "reuse-similar", 0)).toBe(repeated);
  });

  it("reuses the similar patterns when nothing differs under the reuse-similar policy", () => {
    expect(select([repeated], [earlier], "reuse-similar", 0, "easy")).toBe(repeated);
    expect(select([repeated], [earlier], "reuse-similar", 0, "advanced")).toBe(repeated);
  });

  it("falls back when nothing differs under the fallback-unless-advanced policy", () => {
    expect(select([repeated], [earlier], "fallback-unless-advanced", 0, "easy")).toBe(fallback);
    expect(select([repeated], [earlier], "fallback-unless-advanced", 0, "medium")).toBe(fallback);
  });

  it("keeps a similar pattern at the advanced level under either policy", () => {
    expect(select([repeated], [earlier], "fallback-unless-advanced", 0, "advanced")).toBe(repeated);
  });

  it("never falls back while some pattern differs", () => {
    expect(select([repeated, fresh], [earlier], "fallback-unless-advanced", 0.99, "easy")).toBe(fresh);
  });

  it("never falls back when there is nothing to avoid", () => {
    expect(select([repeated], [], "fallback-unless-advanced", 0, "easy")).toBe(repeated);
  });

  it("still returns the fallback when nothing is eligible, whatever is avoided", () => {
    expect(select([pattern("minor", { modes: ["minor"] })], [earlier], "reuse-similar", 0)).toBe(fallback);
  });

  it("checks every avoided section", () => {
    const other = section(["IV", "I", "V", "I"]);
    expect(select([repeated, fresh], [earlier, section(fresh.roots)], "reuse-similar", 0)).toBe(repeated);
    expect(select([fresh], [other], "reuse-similar", 0)).toBe(fresh);
  });
});

function generationSettings(styleId: string): GenerationSettings {
  return {
    styleId,
    key: "C",
    mode: "major",
    bpm: "random",
    meter: "4/4",
    complexity: "easy",
    harmonicFreedom: "colorful",
    timing: {
      sectionADurationSeconds: 150,
      sectionBDurationSeconds: 90,
      transitionWarningSeconds: 10,
    },
  };
}

/** Sections that spell every pattern the archetype could use for the theme. */
function everyPatternAsSection(
  patterns: readonly { roots: string[]; modes: readonly string[]; sections: readonly SectionLabel[] }[],
): JamSection[] {
  return patterns
    .filter((candidate) => candidate.modes.includes("major") && candidate.sections.includes("B"))
    .map((candidate) => section(candidate.roots));
}

describe("style policies", () => {
  it("lets soul fall back below advanced when every pattern repeats an earlier theme", () => {
    const profile = resolveSoulStyleProfile("policy", "motown-pop");
    const avoidSections = everyPatternAsSection(soulArchetype("motown-pop").patterns);
    const generate = (complexity: Complexity) =>
      generateSoulSection({
        seed: "policy",
        settings: { ...generationSettings("soul"), complexity },
        styleProfile: profile,
        label: "B",
        avoidSections,
      });
    const easy = generate("easy");
    const medium = generate("medium");
    const advanced = generate("advanced");
    expect(easy.usedFallback).toBe(true);
    expect(medium.usedFallback).toBe(true);
    expect(easy.fallbackReasons).toEqual([
      "soul/motown-pop/B: no eligible distinct pattern for major, 4/4, easy/colorful",
    ]);
    expect(advanced.usedFallback).toBe(false);
    expect(advanced.fallbackReasons).toEqual([]);
  });

  it("lets jazz keep a repeating pattern instead of the fallback", () => {
    const profile = resolveJazzStyleProfile("policy", "swing-standard");
    const result = generateJazzSection({
      seed: "policy",
      settings: generationSettings("jazz"),
      styleProfile: profile,
      label: "B",
      avoidSections: everyPatternAsSection(jazzArchetype("swing-standard").patterns),
    });
    expect(result.usedFallback).toBe(false);
    expect(result.fallbackReasons).toEqual([]);
  });

  it("lets a groove style keep a repeating pattern instead of the fallback", () => {
    const profile = resolveNeoSoulStyleProfile("policy", "neo-soul-vamp");
    const result = generateConfiguredGrooveSection({
      seed: "policy",
      settings: generationSettings("neo-soul"),
      styleProfile: profile,
      label: "B",
      generatorKind: "neo-soul",
      avoidSections: everyPatternAsSection(neoSoulArchetype("neo-soul-vamp").patterns),
    });
    expect(result.usedFallback).toBe(false);
    expect(result.fallbackReasons).toEqual([]);
  });
});
