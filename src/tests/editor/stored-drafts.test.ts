import { describe, expect, it } from "vitest";
import {
  archetypeFit,
  createCard,
  restorableSectionSettings,
  restorableSettings,
  SECTION_LABELS,
  sectionSettingsFromSession,
  settingsFromSession,
} from "@/lib/editor/model";
import type {
  GenerationSettings,
  SectionHarmonySettings,
  SectionLabel,
} from "@/lib/music/domain/types";
import {
  createJamPersistence,
  safeStorage,
} from "@/lib/persistence/local-storage";
import type { KeyValueStorage } from "@/lib/persistence/contracts";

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
      transitionWarningSeconds: 10,
    },
    ...patch,
  };
}

const MINOR = {
  key: "C",
  mode: "minor",
  complexity: "easy",
  harmonicFreedom: "strict",
} as const satisfies SectionHarmonySettings;

function harmonyFor(): Record<SectionLabel, SectionHarmonySettings> {
  return Object.fromEntries(
    SECTION_LABELS.map((label) => [label, { ...MINOR }]),
  ) as Record<SectionLabel, SectionHarmonySettings>;
}

function cardSession(patch: Partial<GenerationSettings> = {}) {
  return createCard("draft-seed", settings(patch), harmonyFor()).session;
}

const EMPTY_STATE = {
  schemaVersion: 3,
  currentSession: null,
  recentSessions: [],
  favoriteSessions: [],
  latestSettings: null,
  selectedTheme: "dark" as const,
};

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe("stored editor drafts are untrusted", () => {
  it("keeps a complete draft as it was saved", () => {
    const session = cardSession();
    const draft = settings({ bpm: 103, key: "Eb" });
    expect(restorableSettings(draft, session)).toBe(draft);
  });

  it("replaces a draft without its timing by the drafts of the session", () => {
    const session = cardSession();
    for (const damaged of [
      null,
      undefined,
      "settings",
      42,
      { ...settings(), timing: undefined },
      { ...settings(), timing: { sectionADurationSeconds: "150" } },
    ]) {
      expect(restorableSettings(damaged, session), String(damaged)).toEqual(
        settingsFromSession(session),
      );
    }
  });

  it("keeps a configured timing of a theme and replaces a damaged one", () => {
    const session = cardSession();
    const complete = settings();
    const configured = {
      ...complete.timing,
      sectionDurations: {
        A: { mode: "seconds" as const, seconds: 120, squares: 8 },
      },
    };
    expect(
      restorableSettings({ ...complete, timing: configured }, session).timing,
    ).toBe(configured);

    const withoutSeconds = {
      ...complete.timing,
      sectionDurations: { A: { mode: "seconds", squares: 8 } },
    };
    const wordForNumber = { ...complete.timing, sectionASquares: "16" };
    for (const damaged of [withoutSeconds, wordForNumber, { ...complete.timing, sectionDurations: "A" }]) {
      expect(restorableSettings({ ...complete, timing: damaged }, session)).toEqual(
        settingsFromSession(session),
      );
    }
  });

  it("keeps the random tempo and refuses one the editor cannot apply", () => {
    const session = cardSession();
    expect(restorableSettings(settings({ bpm: "random" }), session).bpm).toBe(
      "random",
    );
    expect(restorableSettings(settings({ bpm: 90 }), session).bpm).toBe(90);
    for (const bpm of [300, 12, 90.5, Number.NaN, "90"]) {
      expect(
        restorableSettings(
          settings({ bpm: bpm as GenerationSettings["bpm"] }),
          session,
        ),
        String(bpm),
      ).toEqual(settingsFromSession(session));
    }
  });

  it("replaces a draft of an unknown style, key, mode or meter", () => {
    const session = cardSession();
    for (const damaged of [
      { styleId: "polka" },
      { key: "H" },
      { mode: "dorian" },
      { meter: "7/8" },
      { complexity: "impossible" },
    ]) {
      expect(
        restorableSettings(
          { ...settings(), ...damaged } as Partial<GenerationSettings>,
          session,
        ),
        JSON.stringify(damaged),
      ).toEqual(settingsFromSession(session));
    }
  });

  it("restores the drafts of the themes one by one", () => {
    const session = cardSession();
    const fromSession = sectionSettingsFromSession(session);
    const kept = { ...MINOR, key: "F#" as const };
    const restored = restorableSectionSettings(
      { A: kept, B: null, C: { key: "H", mode: "minor" }, D: "D" },
      session,
    );
    expect(restored.A).toBe(kept);
    for (const label of ["B", "C", "D"] as const) {
      expect(restored[label]).toEqual(fromSession[label]);
    }
    expect(
      restorableSectionSettings(
        { A: session.sections[0]?.harmonySettings },
        session,
      ),
    ).toEqual(fromSession);
    for (const missing of [null, undefined, "A", 7]) {
      expect(restorableSectionSettings(missing, session)).toEqual(fromSession);
    }
  });
});

describe("a page that is denied storage", () => {
  it("reads as nothing saved and fails every write", () => {
    const persistence = createJamPersistence(
      safeStorage(() => {
        throw new Error("Access is denied for this document.");
      }),
    );
    expect(persistence.load()).toEqual({ ok: true, value: null });
    expect(persistence.clear()).toEqual({ ok: true, value: undefined });
    expect(persistence.save(EMPTY_STATE)).toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it("passes a working storage through", () => {
    const storage = memoryStorage();
    expect(safeStorage(() => storage)).toBe(storage);
    expect(
      createJamPersistence(safeStorage(() => storage)).save(EMPTY_STATE),
    ).toEqual({ ok: true, value: undefined });
    expect(storage.data.size).toBe(1);
  });
});

describe("the card's sub-style fits its harmony", () => {
  it("takes the harmony of the main theme and the meter of the session", () => {
    const draft = settings({
      mode: "major",
      complexity: "advanced",
      meter: "3/4",
    });
    expect(archetypeFit(draft, harmonyFor())).toEqual({
      mode: "minor",
      meter: "3/4",
      complexity: "easy",
      harmonicFreedom: "strict",
    });
    expect(archetypeFit(draft)).toEqual({
      mode: "major",
      meter: "3/4",
      complexity: "advanced",
      harmonicFreedom: "colorful",
    });
  });

  it("never draws a sub-style without patterns for the generated themes", () => {
    // The session says major, the themes are generated in minor.
    const soulMinor = new Set(
      Array.from({ length: 80 }, (_, index) =>
        createCard(
          `soul-${index}`,
          settings({ styleId: "soul", mode: "major" }),
          harmonyFor(),
        ).session.styleArchetypeId,
      ),
    );
    expect(soulMinor.has("motown-pop")).toBe(false);
    expect(soulMinor.size).toBeGreaterThan(1);

    const countrySubStyles = (seed: string, meter: "4/4" | "3/4") =>
      new Set(
        Array.from({ length: 80 }, (_, index) =>
          createCard(
            `${seed}-${index}`,
            settings({ styleId: "country", meter }),
            harmonyFor(),
          ).session.styleArchetypeId,
        ),
      );
    expect(countrySubStyles("waltz", "3/4").has("country-waltz")).toBe(true);
    expect(countrySubStyles("four", "4/4").has("country-waltz")).toBe(false);
  });
});
