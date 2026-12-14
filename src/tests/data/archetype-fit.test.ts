import { describe, expect, it } from "vitest";
import { chooseArchetype } from "@/data/styles/archetype-fit";
import {
  resolveStyleProfile,
  ROCK_ARCHETYPES,
  SOUL_ARCHETYPES,
  JAZZ_ARCHETYPES,
} from "@/data/styles";
import { generateSession, regenerateSessionSections } from "@/lib/music/generator";
import { createSeededRandom, deriveSeed, weightedChoice } from "@/lib/music/random";
import type {
  Complexity,
  GenerationSettings,
  HarmonicFreedom,
  Meter,
  Mode,
  SectionLabel,
} from "@/lib/music/domain/types";

const SEEDS = 400;
const fit = (mode: Mode, meter: Meter, complexity: Complexity = "easy", harmonicFreedom: HarmonicFreedom = "strict") => ({
  mode,
  meter,
  complexity,
  harmonicFreedom,
});
const chosenArchetypes = (
  styleId: string,
  settings: ReturnType<typeof fit>,
  seeds = SEEDS,
) =>
  new Set(
    Array.from({ length: seeds }, (_, index) =>
      resolveStyleProfile(styleId, `fit-${index}`, undefined, undefined, settings)
        .archetypeId,
    ),
  );
const patternsForMode = (styleId: "rock" | "soul" | "jazz", mode: Mode) => {
  const archetypes = { rock: ROCK_ARCHETYPES, soul: SOUL_ARCHETYPES, jazz: JAZZ_ARCHETYPES }[styleId];
  return new Set<string>(
    archetypes
      .filter(({ patterns }) => patterns.some((pattern) => pattern.modes.includes(mode)))
      .map(({ id }) => id),
  );
};

describe("sub-style fits the chosen settings", () => {
  it("never draws a sub-style that has no pattern for the chosen mode", () => {
    for (const styleId of ["rock", "soul", "jazz"] as const) {
      for (const mode of ["major", "minor"] as const) {
        const withPatterns = patternsForMode(styleId, mode);
        const drawn = chosenArchetypes(styleId, fit(mode, "4/4"));
        // The check is meaningful only when some sub-styles are single-mode.
        expect(withPatterns.size, `${styleId} ${mode}`).toBeLessThan(
          { rock: 8, soul: 8, jazz: 9 }[styleId],
        );
        expect(drawn, `${styleId} ${mode}`).toEqual(
          new Set([...drawn].filter((id) => id !== undefined && withPatterns.has(id))),
        );
      }
    }
  });

  it("leaves out a waltz sub-style in four four and keeps it for three four", () => {
    expect(chosenArchetypes("country", fit("major", "4/4")).has("country-waltz")).toBe(false);
    expect(chosenArchetypes("country", fit("major", "3/4")).has("country-waltz")).toBe(true);
    // The jazz waltz brings its own themes to four four as well.
    expect(chosenArchetypes("jazz", fit("major", "3/4")).has("jazz-waltz")).toBe(true);
  });

  it("still prefers sub-style variety and stays deterministic", () => {
    const soulMinor = chosenArchetypes("soul", fit("minor", "4/4"));
    expect(soulMinor.size).toBeGreaterThanOrEqual(3);
    for (let index = 0; index < 20; index += 1) {
      expect(
        resolveStyleProfile("soul", `twice-${index}`, undefined, undefined, fit("major", "4/4"))
          .archetypeId,
      ).toBe(
        resolveStyleProfile("soul", `twice-${index}`, undefined, undefined, fit("major", "4/4"))
          .archetypeId,
      );
    }
  });

  it("keeps an explicitly requested sub-style and the plain weights without settings", () => {
    expect(
      resolveStyleProfile("jazz", "s", "jazz-waltz", undefined, fit("minor", "4/4"))
        .archetypeId,
    ).toBe("jazz-waltz");
    // Without fit the draw is the weighted one over every sub-style.
    for (let index = 0; index < 40; index += 1) {
      const expected = weightedChoice(
        SOUL_ARCHETYPES.map(({ id, weight }) => ({ value: id, weight })),
        createSeededRandom(deriveSeed(`plain-${index}`, "soul:session-profile")),
      );
      expect(resolveStyleProfile("soul", `plain-${index}`).archetypeId).toBe(expected);
    }
  });

  it("falls back to the plain weights when nothing fits", () => {
    const archetypes = [
      { id: "major-only", weight: 1, patterns: [{ modes: ["major" as const], sections: ["A" as SectionLabel], minimumFreedom: "strict" as const }] },
      { id: "also-major", weight: 1, patterns: [{ modes: ["major" as const], sections: ["A" as const], minimumFreedom: "strict" as const }] },
    ];
    const chosen = chooseArchetype(archetypes, createSeededRandom("none"), fit("minor", "4/4"));
    expect(chosen.id).toBe("major-only");
    const unfitted = chooseArchetype(archetypes, createSeededRandom("none"));
    expect(unfitted.id).toBe("major-only");
  });

  it("removes the fallbacks caused by a sub-style from the other mode", () => {
    const settingsFor = (
      styleId: string,
      mode: Mode,
      complexity: Complexity,
      harmonicFreedom: HarmonicFreedom,
    ): GenerationSettings => ({
      styleId,
      key: "C",
      mode,
      meter: "4/4",
      bpm: 100,
      complexity,
      harmonicFreedom,
      timing: { sectionADurationSeconds: 150, sectionBDurationSeconds: 90, transitionWarningSeconds: 10 },
    });
    const fallbackShare = (
      styleId: string,
      settings: GenerationSettings,
      withFit: boolean,
    ) => {
      let fallback = 0;
      let sections = 0;
      for (let index = 0; index < SEEDS; index += 1) {
        const seed = `fallback-${index}`;
        const profile = resolveStyleProfile(styleId, seed, undefined, undefined, withFit ? settings : undefined);
        const first = generateSession({ seed, settings, styleProfile: profile });
        const harmony = {
          key: "C" as const,
          mode: settings.mode,
          complexity: settings.complexity,
          harmonicFreedom: settings.harmonicFreedom,
        };
        const expanded = regenerateSessionSections({
          session: first.value,
          seed,
          styleProfile: profile,
          sectionLabels: ["C", "D"],
          sectionSettings: { A: harmony, B: harmony, C: harmony, D: harmony },
        });
        fallback += Number(first.usedFallback) + Number(expanded.usedFallback);
        sections += expanded.value.sections.length;
      }
      return fallback / sections;
    };

    // Rock keeps three sub-styles for one mode only; matching the mode leaves
    // no reason for a generic pattern at any level.
    for (const mode of ["major", "minor"] as const) {
      for (const [complexity, harmonicFreedom] of [
        ["easy", "strict"],
        ["medium", "colorful"],
        ["advanced", "adventurous"],
      ] as const) {
        expect(
          fallbackShare("rock", settingsFor("rock", mode, complexity, harmonicFreedom), true),
          `rock ${mode} ${complexity}`,
        ).toBe(0);
      }
      expect(
        fallbackShare("rock", settingsFor("rock", mode, "easy", "strict"), false),
        `rock ${mode} plain weights`,
      ).toBeGreaterThan(0);
    }

    // Other styles keep some generic patterns where a sub-style has no pattern
    // of its own for a theme; matching the mode can only lower the share.
    const sparse: [string, Mode][] = [
      ["soul", "minor"],
      ["soul", "major"],
      ["jazz", "major"],
      ["jazz", "minor"],
      ["neo-soul", "major"],
      ["country", "minor"],
      ["disco", "major"],
    ];
    for (const [styleId, mode] of sparse) {
      const settings = settingsFor(styleId, mode, "easy", "strict");
      const plain = fallbackShare(styleId, settings, false);
      expect(fallbackShare(styleId, settings, true), `${styleId} ${mode}`).toBeLessThan(plain);
    }
    expect(fallbackShare("jazz", settingsFor("jazz", "minor", "easy", "strict"), true)).toBeLessThan(0.2);
  });
});
