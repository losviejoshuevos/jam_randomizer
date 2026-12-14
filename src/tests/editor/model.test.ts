import { describe, expect, it } from "vitest";
import { STYLE_OPTIONS, resolveStyleProfile } from "@/data/styles";
import type {
  GenerationSettings,
  JamSession,
  SectionHarmonySettings,
  SectionLabel,
} from "@/lib/music/domain/types";
import { generateSession, retimeSession } from "@/lib/music/generator";
import { addArchetypeToSessionCode } from "@/lib/music/session-code";
import { calculateTransitionWarningSeconds } from "@/lib/music/tempo/transition-timing";
import {
  applyTimingToSession,
  archetypeFit,
  canSetChordDuration,
  canSplitChord,
  createCard,
  createCardCode,
  createClientId,
  formatApproximateTime,
  formatComplexity,
  formatFallbackNotice,
  formatHarmonicFreedom,
  harmonySettingsFromGeneration,
  rebuildSectionChords,
  recalculateEditedSession,
  SECTION_LABELS,
  sectionSettingsFromSession,
  settingsFromSession,
} from "@/lib/editor/model";

function settings(patch: Partial<GenerationSettings> = {}): GenerationSettings {
  return {
    styleId: "funk",
    key: "C",
    mode: "minor",
    bpm: "random",
    meter: "4/4",
    complexity: "medium",
    harmonicFreedom: "colorful",
    timing: {
      sectionADurationSeconds: 150,
      sectionBDurationSeconds: 90,
      sectionADurationMode: "random",
      sectionBDurationMode: "random",
      sectionASquares: 16,
      sectionBSquares: 8,
      sectionDurations: {
        A: { mode: "random", seconds: 150, squares: 16 },
        B: { mode: "random", seconds: 90, squares: 8 },
        C: { mode: "random", seconds: 90, squares: 8 },
        D: { mode: "random", seconds: 60, squares: 8 },
      },
      transitionWarningSeconds: 10,
    },
    ...patch,
  };
}

function sectionSettings(): Record<SectionLabel, SectionHarmonySettings> {
  return Object.fromEntries(
    SECTION_LABELS.map((label) => [
      label,
      { key: "C", mode: "minor", complexity: "medium", harmonicFreedom: "colorful" },
    ]),
  ) as Record<SectionLabel, SectionHarmonySettings>;
}

/** Replaces the first theme with chords of the given length, as the editor does when it edits one. */
function withChordDurations(session: JamSession, durations: number[]): JamSession {
  const [section] = session.sections;
  const template = section?.chords[0];
  if (!section || !template) throw new Error("The session needs a theme with chords.");

  const chords = durations.map((durationBars, index) => ({
    ...template,
    id: `chord-${index}`,
    source: "manual" as const,
    durationBars,
  }));
  return {
    ...session,
    sections: [rebuildSectionChords(section, chords), ...session.sections.slice(1)],
  };
}

/** Looks through the styles for a setting where a sub-style has no pattern of its own. */
function findGeneratorFallback() {
  for (const { id } of STYLE_OPTIONS) {
    for (const mode of ["major", "minor"] as const) {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const seed = `fallback-${id}-${mode}-${attempt}`;
        if (!resolveStyleProfile(id, seed).allowedModes.some(({ value }) => value === mode)) continue;

        const card = createCard(seed, settings({ styleId: id, mode }), sectionSettings());
        if (card.usedFallback) return card;
      }
    }
  }
  return null;
}

describe("session editor model", () => {
  it("creates the same card for the same seed", () => {
    for (const { id } of STYLE_OPTIONS) {
      const draft = settings({ styleId: id });
      const first = createCard(`same-seed-${id}`, draft, sectionSettings());
      const second = createCard(`same-seed-${id}`, draft, sectionSettings());

      expect(second.code, id).toBe(first.code);
      expect({ ...second.session, createdAt: "" }, id).toEqual({ ...first.session, createdAt: "" });
      expect(second.settings, id).toEqual(first.settings);
      expect(Number.isInteger(first.settings.bpm), id).toBe(true);
      expect(first.settings.bpm, id).toBe(first.session.bpm);
      // The card owns its timing: later edits of the draft must not leak into it.
      expect(first.settings.timing, id).not.toBe(draft.timing);
      expect(first.settings.timing, id).toEqual(draft.timing);
    }
  });

  it("round-trips settings through a session", () => {
    for (const { id } of STYLE_OPTIONS) {
      const seed = `settings-${id}`;
      const styleProfile = resolveStyleProfile(id, seed);
      const draft = settings({
        styleId: id,
        mode: styleProfile.allowedModes[0]?.value ?? "minor",
        meter: styleProfile.allowedMeters[0]?.value ?? "4/4",
        bpm: 104,
      });
      const card = createCard(seed, draft, sectionSettings());
      const restored = settingsFromSession(card.session);
      const { session } = card;

      expect(restored, id).toMatchObject({
        styleId: id,
        key: draft.key,
        mode: draft.mode,
        meter: draft.meter,
        bpm: 104,
        complexity: draft.complexity,
        harmonicFreedom: draft.harmonicFreedom,
      });
      expect(restored.timing.transitionWarningSeconds, id).toBe(session.transitionWarningSeconds);
      expect(restored.timing.sectionADurationSeconds, id).toBe(session.timeline[0]?.durationSeconds);
      expect(restored.timing.sectionBDurationSeconds, id).toBe(session.timeline[1]?.durationSeconds);
      for (const section of session.sections) {
        const step = session.timeline.find(({ sectionId }) => sectionId === section.id);
        expect(restored.timing.sectionDurations?.[section.label]?.seconds, `${id}:${section.label}`).toBe(step?.durationSeconds);
      }
    }
  });

  it("round-trips section settings through the sections of a session", () => {
    const harmony: Record<SectionLabel, SectionHarmonySettings> = {
      A: { key: "C", mode: "major", complexity: "easy", harmonicFreedom: "strict" },
      B: { key: "F", mode: "minor", complexity: "advanced", harmonicFreedom: "adventurous" },
      C: { key: "Bb", mode: "major", complexity: "medium", harmonicFreedom: "colorful" },
      D: { key: "Bb", mode: "minor", complexity: "easy", harmonicFreedom: "colorful" },
    };

    for (const { id } of STYLE_OPTIONS) {
      const session = createCard(`sections-${id}`, settings({ styleId: id }), harmony).session;
      const restored = sectionSettingsFromSession(session);

      for (const section of session.sections) {
        expect(restored[section.label], `${id}:${section.label}`).toEqual(section.harmonySettings);
      }
      // Themes the session does not have fall back to its own harmony settings.
      const fallback = harmonySettingsFromGeneration(settingsFromSession(session));
      for (const label of SECTION_LABELS) {
        if (!session.sections.some((section) => section.label === label)) {
          expect(restored[label], `${id}:${label}`).toEqual(fallback);
        }
      }
    }

    // Saved drafts win over the session, label by label.
    const session = createCard("sections-drafts", settings(), harmony).session;
    const draftB = { ...harmony.B, key: "F#" as const };
    expect(sectionSettingsFromSession(session, { B: draftB }).B).toEqual(draftB);
    expect(sectionSettingsFromSession(session, { B: draftB }).A).toEqual(session.sections[0]?.harmonySettings);
    expect(sectionSettingsFromSession(session, null).B).toEqual(session.sections.find(({ label }) => label === "B")?.harmonySettings);
  });

  it("keeps the reasons of a generator fallback and names their themes", () => {
    const reason = (label: string) =>
      `rock/classic-modal/${label}: no eligible distinct pattern for minor, 4/4, easy/strict`;

    expect(formatFallbackNotice(false, [reason("A")])).toBeNull();
    expect(formatFallbackNotice(true, [reason("C")])).toBe(
      "Для темы C нет паттерна этого поджанра — использован общий паттерн стиля.",
    );
    expect(formatFallbackNotice(true, [reason("A"), reason("B"), reason("A")])).toBe(
      "Для тем A, B нет паттерна этого поджанра — использован общий паттерн стиля.",
    );
    expect(formatFallbackNotice(true)).toBe(
      "Одной из тем не нашлось паттерна этого поджанра — использован общий паттерн стиля.",
    );

    // The card reports exactly what the generator reported for the same seed and profile.
    for (const { id } of STYLE_OPTIONS) {
      const seed = `fallback-${id}`;
      const draft = settings({ styleId: id });
      const harmony = sectionSettings();
      const styleProfile = resolveStyleProfile(
        id,
        seed,
        undefined,
        undefined,
        archetypeFit(draft, harmony),
      );
      const code = addArchetypeToSessionCode(seed, styleProfile.archetypeId);

      const card = createCard(seed, draft, harmony);
      const direct = generateSession({ seed: code, settings: draft, styleProfile, sectionSettings: harmony });

      expect(card.code, id).toBe(code);
      expect(card.usedFallback, id).toBe(direct.usedFallback);
      expect(card.fallbackReasons, id).toEqual(direct.fallbackReasons);
    }

    // With a real fallback the notice names exactly the themes of its reasons. The engines may
    // yet gain a pattern for every setting: then there is simply nothing to look at here.
    const fallback = findGeneratorFallback();
    if (!fallback) return;
    const labels = [...new Set((fallback.fallbackReasons ?? []).map((item) => item.split("/")[2]?.split(":")[0]))];
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.every((label) => SECTION_LABELS.includes(label as SectionLabel))).toBe(true);
    expect(formatFallbackNotice(fallback.usedFallback, fallback.fallbackReasons)).toBe(
      `Для ${labels.length === 1 ? "темы" : "тем"} ${labels.join(", ")} нет паттерна этого поджанра — использован общий паттерн стиля.`,
    );
  });

  it("recalculates start bars and length when the chords of a theme are rebuilt", () => {
    const session = createCard("rebuild", settings(), sectionSettings()).session;
    const [section] = session.sections;
    const template = section?.chords[0];
    if (!section || !template) throw new Error("The session needs a theme with chords.");

    const chords = [0.5, 2, 1, 0.5].map((durationBars, index) => ({
      ...template,
      id: `chord-${index}`,
      startBar: 99,
      durationBars,
    }));
    const rebuilt = rebuildSectionChords(section, chords);

    expect(rebuilt.chords.map(({ startBar, durationBars }) => [startBar, durationBars])).toEqual([
      [0, 0.5],
      [0.5, 2],
      [2.5, 1],
      [3.5, 0.5],
    ]);
    expect(rebuilt.bars).toBe(4);
    expect(rebuilt.id).toBe(section.id);
    expect(rebuilt.harmonySettings).toEqual(section.harmonySettings);
    // The theme that came in is left alone.
    expect(chords.every((chord) => chord.startBar === 99)).toBe(true);
    expect(section.chords).toEqual(session.sections[0]?.chords);
  });

  it("keeps the tempo and the meter when an edited session is recalculated", () => {
    const card = createCard("recalculate", settings({ bpm: 137 }), sectionSettings());
    const shortened = withChordDurations(card.session, [2, 1]);
    const recalculated = recalculateEditedSession(shortened);

    expect(recalculated.bpm).toBe(137);
    expect(recalculated.meter).toBe(card.session.meter);
    expect(recalculated.seed).toBe(card.session.seed);
    expect(recalculated.sections[0]?.chords.map(({ startBar, durationBars }) => [startBar, durationBars])).toEqual([[0, 2], [2, 1]]);
    // The timeline follows the new length of the theme.
    expect(recalculated.timeline[0]?.transitionWarningSeconds).toBe(
      calculateTransitionWarningSeconds(3, 137, card.session.meter),
    );
  });

  it("allows half bars only in the meter of the session, not of the draft", () => {
    const base = withChordDurations(createCard("half-bars", settings(), sectionSettings()).session, [1, 1, 2]);
    const section = base.sections[0];
    if (!section) throw new Error("The session needs a theme.");
    const [wholeBar, , twoBars] = section.chords;
    const fourFour = { ...base, meter: "4/4" as const };
    const threeFour = { ...base, meter: "3/4" as const };

    expect(canSplitChord(fourFour, section.id, wholeBar?.id ?? "")).toBe(true);
    // A waltz stays a waltz however the draft meter is set.
    expect(canSplitChord(threeFour, section.id, wholeBar?.id ?? "")).toBe(false);
    expect(canSetChordDuration(threeFour, 0.5)).toBe(false);
    expect(canSetChordDuration(fourFour, 0.5)).toBe(true);
    expect(canSetChordDuration(threeFour, 1)).toBe(true);
    expect(canSetChordDuration(fourFour, 3)).toBe(false);
    expect(canSetChordDuration(fourFour, 0)).toBe(false);
    // Only a whole bar can be split, and only a chord that exists.
    expect(canSplitChord(fourFour, section.id, twoBars?.id ?? "")).toBe(false);
    expect(canSplitChord(fourFour, section.id, "chord-missing")).toBe(false);
    expect(canSplitChord(fourFour, "section-missing", wholeBar?.id ?? "")).toBe(false);

    // The reason for the rule: retiming follows the session, and in 3/4 it turns halves into whole bars.
    const splitInWaltz = recalculateEditedSession(withChordDurations(threeFour, [0.5, 0.5, 2]));
    expect(splitInWaltz.sections[0]?.chords.map(({ durationBars }) => durationBars)).toEqual([1, 1, 2]);
    const splitInFourFour = recalculateEditedSession(withChordDurations(fourFour, [0.5, 0.5, 2]));
    expect(splitInFourFour.sections[0]?.chords.map(({ durationBars }) => durationBars)).toEqual([0.5, 0.5, 2]);
  });

  it("keeps the tempo when the random draft timing is applied again and again", () => {
    const card = createCard("apply-timing", settings(), sectionSettings());
    const { session } = card;
    const styleProfile = resolveStyleProfile(session.styleId, session.seed, session.styleArchetypeId, session.styleChordTreatment);
    const draft = settings({
      bpm: "random",
      timing: {
        ...settings().timing,
        sectionADurationMode: "seconds",
        sectionDurations: { ...settings().timing.sectionDurations, A: { mode: "seconds", seconds: 120, squares: 16 } },
      },
    });

    // The editor gives a session a new seed on every edit, as a new code would.
    const applyWithSeed = (current: JamSession, seed: string) =>
      applyTimingToSession({ ...current, seed }, draft, styleProfile);
    const first = applyWithSeed(session, "FUNK-AAAAA-BBBBB");
    const second = applyWithSeed(first, "FUNK-CCCCC-DDDDD");
    const third = applyWithSeed(second, "FUNK-EEEEE-FFFFF");

    expect(first.bpm).toBe(session.bpm);
    expect(second.bpm).toBe(session.bpm);
    expect(third.bpm).toBe(session.bpm);
    // Everything else of the draft is applied.
    expect(first.timeline[0]?.durationSeconds).toBe(120);
    expect(first.sections[0]?.chords).toEqual(session.sections[0]?.chords);
    expect(applyTimingToSession(session, { ...draft, meter: "3/4" }, styleProfile).meter).toBe("3/4");
    // A tempo set by hand is applied as is.
    expect(applyTimingToSession(session, { ...draft, bpm: 128 }, styleProfile).bpm).toBe(128);
    expect(applyTimingToSession(session, { ...draft, bpm: "random" }, styleProfile).bpm).toBe(session.bpm);

    // Without keeping the tempo, re-rolling it on every new seed jumps sooner or later.
    const rerolled = new Set(
      ["FUNK-AAAAA-BBBBB", "FUNK-CCCCC-DDDDD", "FUNK-EEEEE-FFFFF", "FUNK-GGGGG-HHHHH", "FUNK-JJJJJ-KKKKK"].map((seed) =>
        retimeSession({ ...session, seed }, { ...draft, bpm: "random" }, styleProfile).bpm,
      ),
    );
    expect(rerolled.size).toBeGreaterThan(1);
  });

  it("formats identifiers and helper strings", () => {
    const code = "[2-9A-HJ-NP-Z]{5}";
    expect(createCardCode()).toMatch(new RegExp(`^FUNK-${code}-${code}$`, "u"));
    expect(createCardCode("neo-soul")).toMatch(new RegExp(`^NEO_SOUL-${code}-${code}$`, "u"));
    expect(createClientId()).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
    expect(new Set([createClientId(), createClientId(), createClientId()]).size).toBe(3);

    expect(formatComplexity("easy")).toBe("простая гармония");
    expect(formatComplexity("medium")).toBe("умеренное развитие");
    expect(formatComplexity("advanced")).toBe("развитая гармония");
    expect(formatHarmonicFreedom("strict")).toBe("строго в тональности");
    expect(formatHarmonicFreedom("colorful")).toBe("с гармоническими красками");
    expect(formatHarmonicFreedom("adventurous")).toBe("свободная гармония");
    expect(formatApproximateTime(0)).toBe("0:00");
    expect(formatApproximateTime(59.4)).toBe("0:59");
    expect(formatApproximateTime(59.6)).toBe("1:00");
    expect(formatApproximateTime(150)).toBe("2:30");
    expect(formatApproximateTime(-5)).toBe("0:00");
  });
});
