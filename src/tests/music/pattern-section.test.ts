import { resolveStyleProfile } from "@/data/styles";
import type {
  GenerationSettings,
  HarmonicFunction,
  SectionLabel,
} from "@/lib/music/domain/types";
import { generateBluesSection } from "@/lib/music/blues/generate-blues-section";
import { generateConfiguredGrooveSection } from "@/lib/music/groove/generate-configured-groove-section";
import { generateJazzSection } from "@/lib/music/jazz/generate-jazz-section";
import { generateRockSection } from "@/lib/music/rock/generate-rock-section";
import { generateSoulSection } from "@/lib/music/soul/generate-soul-section";
import {
  fallbackReasonsFor,
  materializePatternChords,
  materializePatternSection,
  sectionRole,
} from "@/lib/music/patterns";
import { deriveSeed } from "@/lib/music/random";
import { describe, expect, it } from "vitest";

function settings(styleId = "soul"): GenerationSettings {
  return {
    styleId,
    key: "C",
    mode: "major",
    bpm: "random",
    meter: "4/4",
    complexity: "medium",
    harmonicFreedom: "colorful",
    timing: {
      sectionADurationSeconds: 150,
      sectionBDurationSeconds: 90,
      transitionWarningSeconds: 10,
    },
  };
}

describe("sectionRole", () => {
  it("names the dramaturgical role of every theme", () => {
    expect(sectionRole("A")).toBe("theme");
    expect(sectionRole("B")).toBe("development");
    expect(sectionRole("C")).toBe("bridge");
    expect(sectionRole("D")).toBe("coda");
  });
});

describe("materializePatternChords", () => {
  const request = {
    planned: {
      roots: ["I", "IV", "V", "I"],
      durations: [4, 2, 1, 1],
      functions: ["tonic", "predominant", "dominant", "tonic"] as HarmonicFunction[],
    },
    seed: "materialize",
    namespace: "soul:B",
    settings: settings(),
  };

  it("accumulates startBar over the durations and returns the total as bars", () => {
    const { chords, bars } = materializePatternChords({
      ...request,
      color: (root) => root,
      functionOf: () => "color",
    });
    expect(chords.map(({ startBar, durationBars }) => [startBar, durationBars])).toEqual([
      [0, 4],
      [4, 2],
      [6, 1],
      [7, 1],
    ]);
    expect(bars).toBe(8);
  });

  it("counts a missing duration as one bar", () => {
    const { chords, bars } = materializePatternChords({
      ...request,
      planned: { ...request.planned, durations: [2] },
      color: (root) => root,
      functionOf: () => "color",
    });
    expect(chords.map(({ durationBars }) => durationBars)).toEqual([2, 1, 1, 1]);
    expect(bars).toBe(5);
  });

  it("colors the roots and resolves the functions in index order", () => {
    const colored: string[] = [];
    const resolved: string[] = [];
    const { chords } = materializePatternChords({
      ...request,
      color: (root, harmonicFunction, index) => {
        colored.push(`${index}:${root}:${harmonicFunction}`);
        return `${root}7`;
      },
      functionOf: (index, roman) => {
        resolved.push(`${index}:${roman}`);
        return request.planned.functions[index] ?? "color";
      },
    });
    expect(colored).toEqual([
      "0:I:tonic",
      "1:IV:predominant",
      "2:V:dominant",
      "3:I:tonic",
    ]);
    expect(resolved).toEqual([
      "0:I",
      "0:I7",
      "1:IV",
      "1:IV7",
      "2:V",
      "2:V7",
      "3:I",
      "3:I7",
    ]);
    expect(chords.map(({ roman, harmonicFunction, source }) => [roman, harmonicFunction, source])).toEqual([
      ["I7", "tonic", "generated"],
      ["IV7", "predominant", "generated"],
      ["V7", "dominant", "generated"],
      ["I7", "tonic", "generated"],
    ]);
  });

  it("hands color the function of the plain root and stores the one of the colored chord", () => {
    const { chords } = materializePatternChords({
      ...request,
      planned: { ...request.planned, functions: [] },
      color: (root, harmonicFunction) => `${root}${harmonicFunction === "tonic" ? "maj7" : "7"}`,
      functionOf: (_index, roman) => (roman.endsWith("7") ? "dominant" : "tonic"),
    });
    expect(chords.map(({ roman, harmonicFunction }) => [roman, harmonicFunction])).toEqual([
      ["Imaj7", "dominant"],
      ["IVmaj7", "dominant"],
      ["Vmaj7", "dominant"],
      ["Imaj7", "dominant"],
    ]);
  });

  it("derives every id from the seed, the namespace and the index", () => {
    const { chords } = materializePatternChords({
      ...request,
      color: (root) => root,
      functionOf: () => "color",
    });
    expect(chords.map(({ id }) => id)).toEqual([
      `chord-${deriveSeed("materialize", "soul:B:chord:0")}`,
      `chord-${deriveSeed("materialize", "soul:B:chord:1")}`,
      `chord-${deriveSeed("materialize", "soul:B:chord:2")}`,
      `chord-${deriveSeed("materialize", "soul:B:chord:3")}`,
    ]);
    expect(new Set(chords.map(({ id }) => id)).size).toBe(4);
  });

  it("renders each chord in the key and mode of the settings", () => {
    const { chords } = materializePatternChords({
      ...request,
      settings: { ...settings(), key: "E", mode: "minor" },
      color: (root) => root,
      functionOf: () => "color",
    });
    expect(chords.map(({ renderedSymbol }) => renderedSymbol)).toEqual(["E", "A", "B", "E"]);
  });

  it("returns a new chord list on every call and leaves the phrase untouched", () => {
    const color = (root: string): string => root;
    const functionOf = (): HarmonicFunction => "color";
    const first = materializePatternChords({ ...request, color, functionOf });
    const second = materializePatternChords({ ...request, color, functionOf });
    expect(first).toEqual(second);
    expect(first.chords[0]).not.toBe(second.chords[0]);
    expect(request.planned.durations).toEqual([4, 2, 1, 1]);
  });

  it("returns no chords and zero bars for an empty phrase", () => {
    expect(
      materializePatternChords({
        ...request,
        planned: { roots: [], durations: [], functions: [] },
        color: (root) => root,
        functionOf: () => "color",
      }),
    ).toEqual({ chords: [], bars: 0 });
  });
});

describe("fallbackReasonsFor", () => {
  it("names the style, archetype, theme and the settings that found no pattern", () => {
    expect(fallbackReasonsFor(settings("soul"), "motown-pop", "B")).toEqual([
      "soul/motown-pop/B: no eligible distinct pattern for major, 4/4, medium/colorful",
    ]);
  });

  it("keeps the same shape when the profile has no archetype", () => {
    expect(fallbackReasonsFor(settings("rock"), undefined, "D")).toEqual([
      "rock/undefined/D: no eligible distinct pattern for major, 4/4, medium/colorful",
    ]);
  });
});

describe("materializePatternSection", () => {
  const materialize = (label: SectionLabel, usedFallback = false) =>
    materializePatternSection({
      planned: {
        roots: ["I", "IV", "V"],
        durations: [1, 1, 2],
        functions: ["tonic", "predominant", "dominant"] as HarmonicFunction[],
      },
      seed: "section",
      namespace: `soul:${label}`,
      settings: settings(),
      label,
      archetypeId: "motown-pop",
      usedFallback,
      color: (root) => root,
      functionOf: (index) => (["tonic", "predominant", "dominant"] as const)[index] ?? "color",
    });

  it("wraps the chords in the theme envelope every pattern style emits", () => {
    const result = materialize("B");
    expect(result.attempts).toBe(1);
    expect(result.usedFallback).toBe(false);
    expect(result.fallbackReasons).toEqual([]);
    expect(result.value).toEqual({
      id: `section-${deriveSeed("section", "soul:B:id")}`,
      label: "B",
      displayName: "Тема B",
      role: "development",
      bars: 4,
      repeats: 1,
      locked: false,
      generationSeed: "section",
      harmonySettings: {
        key: "C",
        mode: "major",
        complexity: "medium",
        harmonicFreedom: "colorful",
      },
      chords: [
        expect.objectContaining({ id: `chord-${deriveSeed("section", "soul:B:chord:0")}`, roman: "I" }),
        expect.objectContaining({ id: `chord-${deriveSeed("section", "soul:B:chord:1")}`, roman: "IV" }),
        expect.objectContaining({ id: `chord-${deriveSeed("section", "soul:B:chord:2")}`, roman: "V" }),
      ],
    });
  });

  it("gives each theme its role and its own id", () => {
    const roles = (["A", "B", "C", "D"] as const).map((label) => materialize(label).value.role);
    expect(roles).toEqual(["theme", "development", "bridge", "coda"]);
    const ids = new Set((["A", "B", "C", "D"] as const).map((label) => materialize(label).value.id));
    expect(ids.size).toBe(4);
  });

  it("reports the fallback with its reason, and only then", () => {
    const reason = "soul/motown-pop/B: no eligible distinct pattern for major, 4/4, medium/colorful";
    expect(materialize("B", true)).toMatchObject({
      usedFallback: true,
      fallbackReasons: [reason],
    });
    expect(materialize("B", false)).toMatchObject({
      usedFallback: false,
      fallbackReasons: [],
    });
  });
});

describe("style generators on the shared skeleton", () => {
  const seed = "pattern-ids";

  it("derive the section and chord ids from the namespace of their style", () => {
    const cases = [
      {
        namespace: "blues",
        result: generateBluesSection({
          seed,
          settings: settings("blues"),
          styleProfile: resolveStyleProfile("blues", seed, "classic-12"),
          label: "B",
        }),
      },
      {
        namespace: "soul",
        result: generateSoulSection({
          seed,
          settings: settings("soul"),
          styleProfile: resolveStyleProfile("soul", seed, "motown-pop"),
          label: "B",
        }),
      },
      {
        namespace: "jazz",
        result: generateJazzSection({
          seed,
          settings: settings("jazz"),
          styleProfile: resolveStyleProfile("jazz", seed, "swing-standard"),
          label: "B",
        }),
      },
      {
        namespace: "reggae",
        result: generateConfiguredGrooveSection({
          seed,
          settings: settings("reggae"),
          styleProfile: resolveStyleProfile("reggae", seed, "roots-reggae"),
          label: "B",
          generatorKind: "reggae",
        }),
      },
      {
        namespace: "rock",
        result: generateRockSection({
          seed,
          settings: settings("rock"),
          styleProfile: resolveStyleProfile("rock", seed, "classic-modal", "triads"),
          label: "B",
        }),
      },
    ];

    for (const { namespace, result } of cases) {
      expect(result.value.chords.length).toBeGreaterThan(0);
      expect(result.value.id).toBe(`section-${deriveSeed(seed, `${namespace}:B:id`)}`);
      expect(result.value.chords.map(({ id }) => id)).toEqual(
        result.value.chords.map(
          (_chord, index) => `chord-${deriveSeed(seed, `${namespace}:B:chord:${index}`)}`,
        ),
      );
      expect(result.value.displayName).toBe("Тема B");
      expect(result.value.role).toBe("development");
      expect(result.attempts).toBe(1);
    }
  });

  it("names the fallback of a real style the same way", () => {
    const profile = resolveStyleProfile("jazz", seed, "bebop-cycle");
    const result = generateJazzSection({
      seed,
      settings: { ...settings("jazz"), complexity: "easy", harmonicFreedom: "strict" },
      styleProfile: profile,
      label: "D",
    });
    expect(result.usedFallback).toBe(true);
    expect(result.fallbackReasons).toEqual([
      "jazz/bebop-cycle/D: no eligible distinct pattern for major, 4/4, easy/strict",
    ]);
  });
});
