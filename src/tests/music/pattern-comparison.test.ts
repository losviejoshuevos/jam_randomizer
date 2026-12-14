import type {
  JamSection,
  SectionLabel,
} from "@/lib/music/domain/types";
import {
  positionalComparison,
  rootSetComparison,
} from "@/lib/music/patterns/comparison";
import { describe, expect, it } from "vitest";

function section(romans: string[], label: SectionLabel = "A"): JamSection {
  let startBar = 0;
  const chords = romans.map((roman, index) => {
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
    role: "theme",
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

/** A small stand-in for a style's `structuralRoot`. */
const strip = (roman: string): string => roman.replace(/(?:maj7|7|9)$/, "");

const positional = positionalComparison(strip);
const rootSet = rootSetComparison(strip);

describe("positionalComparison", () => {
  it("treats the same sequence of roots as a repeat", () => {
    expect(positional.tooSimilar(["I", "vi", "ii", "V"], section(["I", "vi", "ii", "V"]))).toBe(true);
  });

  it("compares structural roots, so suffixes do not hide a repeat", () => {
    expect(positional.tooSimilar(["I", "V"], section(["Imaj7", "V9"]))).toBe(true);
    expect(positional.tooSimilar(["I", "V"], section(["i", "V"]))).toBe(false);
  });

  it("never repeats a section of another length, even with the same roots", () => {
    expect(positional.tooSimilar(["I", "vi", "ii", "V"], section(["I", "V"]))).toBe(false);
    expect(positional.tooSimilar(["I", "V"], section(["I", "vi", "ii", "V"]))).toBe(false);
  });

  it("counts three of four equal positions as a repeat, exactly at the threshold", () => {
    expect(positional.tooSimilar(["I", "vi", "ii", "V"], section(["I", "vi", "ii", "IV"]))).toBe(true);
  });

  it("lets two of four equal positions pass", () => {
    expect(positional.tooSimilar(["I", "IV", "V", "vi"], section(["I", "IV", "vi", "V"]))).toBe(false);
  });

  it("needs four of five equal positions in a longer phrase", () => {
    expect(
      positional.tooSimilar(["I", "vi", "ii", "V", "I"], section(["I", "vi", "ii", "V", "vi"])),
    ).toBe(true);
    expect(
      positional.tooSimilar(["I", "vi", "ii", "V", "I"], section(["I", "vi", "IV", "V", "vi"])),
    ).toBe(false);
  });

  it("cares about the order of the roots", () => {
    expect(positional.tooSimilar(["I", "vi", "ii", "V"], section(["vi", "V", "I", "ii"]))).toBe(false);
  });

  it("only repeats an empty section with an empty pattern", () => {
    expect(positional.tooSimilar([], section([]))).toBe(true);
    expect(positional.tooSimilar([], section(["I"]))).toBe(false);
  });
});

describe("rootSetComparison", () => {
  it("treats the same sequence of roots as a repeat", () => {
    expect(rootSet.tooSimilar(["i", "bVII", "bVI", "V"], section(["i", "bVII", "bVI", "V"]))).toBe(true);
  });

  it("compares structural roots, so suffixes do not hide a repeat", () => {
    expect(rootSet.tooSimilar(["i", "iv"], section(["i9", "iv7"]))).toBe(true);
  });

  it("never repeats a section of another length, even with the same roots", () => {
    expect(rootSet.tooSimilar(["I", "IV", "I", "V"], section(["I", "IV", "V"]))).toBe(false);
  });

  it("treats the same roots in another order as a repeat, unlike the positional rule", () => {
    const shuffled = section(["V", "ii", "vi", "I"]);
    expect(rootSet.tooSimilar(["I", "vi", "ii", "V"], shuffled)).toBe(true);
    expect(positional.tooSimilar(["I", "vi", "ii", "V"], shuffled)).toBe(false);
  });

  it("shares three of four roots exactly at the threshold", () => {
    expect(rootSet.tooSimilar(["I", "IV", "V", "vi"], section(["I", "IV", "V", "I"]))).toBe(true);
  });

  it("needs more than three shared roots once five are involved", () => {
    const neighbour = section(["I", "vi", "ii", "IV"]);
    expect(rootSet.tooSimilar(["I", "vi", "ii", "V"], neighbour)).toBe(false);
    expect(positional.tooSimilar(["I", "vi", "ii", "V"], neighbour)).toBe(true);
  });

  it("counts every root once, whatever its position", () => {
    expect(rootSet.tooSimilar(["I", "I", "IV", "V"], section(["I", "IV", "V", "vi"]))).toBe(true);
  });

  it("only repeats an empty section with an empty pattern", () => {
    expect(rootSet.tooSimilar([], section([]))).toBe(true);
    expect(rootSet.tooSimilar([], section(["I"]))).toBe(false);
  });
});

describe("structural root parameter", () => {
  it("is supplied by the style, so each style strips its own suffixes", () => {
    const exact = positionalComparison((roman) => roman);
    expect(exact.tooSimilar(["I"], section(["Imaj7"]))).toBe(false);
    expect(positional.tooSimilar(["I"], section(["Imaj7"]))).toBe(true);

    const seventhsOnly = positionalComparison((roman) => roman.replace(/7$/, ""));
    expect(seventhsOnly.tooSimilar(["I"], section(["I7"]))).toBe(true);
    expect(seventhsOnly.tooSimilar(["I"], section(["I9"]))).toBe(false);
  });
});
