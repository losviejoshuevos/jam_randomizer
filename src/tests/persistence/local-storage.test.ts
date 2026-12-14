import { describe, expect, it } from "vitest";
import {
  CURRENT_SCHEMA_VERSION,
  type KeyValueStorage,
  type PersistedJamState,
} from "@/lib/persistence/contracts";
import {
  createJamPersistence,
  JAM_STORAGE_KEY,
} from "@/lib/persistence/local-storage";
import { funkStyleProfile } from "@/data/styles";
import { generateSession } from "@/lib/music/generator";

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

const emptyState: PersistedJamState = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  currentSession: null,
  recentSessions: [],
  favoriteSessions: [],
  latestSettings: null,
  selectedTheme: "dark",
};

function storedSession() {
  return generateSession({
    seed: "stored-session",
    settings: {
      styleId: "funk",
      key: "Eb",
      mode: "minor",
      bpm: 96,
      meter: "4/4",
      complexity: "medium",
      harmonicFreedom: "colorful",
      timing: {
        sectionADurationSeconds: 150,
        sectionBDurationSeconds: 90,
        transitionWarningSeconds: 10,
      },
    },
    styleProfile: funkStyleProfile,
  }).value;
}

describe("local Jam persistence", () => {
  it("round-trips state through storage", () => {
    const persistence = createJamPersistence(new MemoryStorage());

    expect(persistence.save(emptyState)).toEqual({ ok: true, value: undefined });
    expect(persistence.load()).toEqual({ ok: true, value: emptyState });
  });

  it("reports corrupt JSON without throwing", () => {
    const storage = new MemoryStorage();
    storage.setItem(JAM_STORAGE_KEY, "not-json");

    expect(createJamPersistence(storage).load()).toEqual({
      ok: false,
      error: "corrupt",
    });
  });

  it("migrates version-one sessions to independent section settings", () => {
    const storage = new MemoryStorage();
    const session = generateSession({
      seed: "legacy-session",
      settings: {
        styleId: "funk",
        key: "Eb",
        mode: "minor",
        bpm: 96,
        meter: "4/4",
        complexity: "medium",
        harmonicFreedom: "colorful",
        timing: {
          sectionADurationSeconds: 150,
          sectionBDurationSeconds: 90,
          transitionWarningSeconds: 10,
        },
      },
      styleProfile: funkStyleProfile,
    }).value;
    const legacySession = {
      ...session,
      schemaVersion: 1,
      sections: session.sections.map((section) => ({
        ...section,
        harmonySettings: undefined,
      })),
    };
    storage.setItem(
      JAM_STORAGE_KEY,
      JSON.stringify({
        ...emptyState,
        schemaVersion: 1,
        currentSession: legacySession,
        recentSessions: [legacySession],
      }),
    );

    const loaded = createJamPersistence(storage).load();

    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.value?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(
      loaded.value?.currentSession?.sections.every(
        ({ harmonySettings }) =>
          harmonySettings.key === "Eb" && harmonySettings.mode === "minor",
      ),
    ).toBe(true);
  });

  it("treats a damaged current session as not saved", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      JAM_STORAGE_KEY,
      JSON.stringify({
        ...emptyState,
        currentSession: { ...storedSession(), sections: [null] },
      }),
    );

    expect(createJamPersistence(storage).load()).toEqual({
      ok: true,
      value: { ...emptyState, currentSession: null },
    });
  });

  it("drops only the damaged sessions from the history and the favorites", () => {
    const session = storedSession();
    const favorite = { ...session, id: "favorite" };
    const damaged = [
      { ...session, id: "broken-sections", sections: [null] },
      { ...session, id: "broken-timeline", timeline: [42] },
      { ...session, id: "broken-tempo", bpm: -5000 },
      null,
      "not a session",
    ];
    const storage = new MemoryStorage();
    storage.setItem(
      JAM_STORAGE_KEY,
      JSON.stringify({
        ...emptyState,
        recentSessions: [...damaged, session],
        favoriteSessions: [...damaged, favorite],
      }),
    );

    expect(createJamPersistence(storage).load()).toEqual({
      ok: true,
      value: { ...emptyState, recentSessions: [session], favoriteSessions: [favorite] },
    });
  });

  it("migrates a legacy state even when one of its sessions is damaged", () => {
    const session = storedSession();
    const legacySession = {
      ...session,
      schemaVersion: 1,
      sections: session.sections.map((section) => ({
        ...section,
        harmonySettings: undefined,
      })),
    };
    const storage = new MemoryStorage();
    storage.setItem(
      JAM_STORAGE_KEY,
      JSON.stringify({
        ...emptyState,
        schemaVersion: 1,
        currentSession: legacySession,
        recentSessions: [{ ...legacySession, id: "broken", timeline: [42] }, legacySession],
        favoriteSessions: [legacySession],
      }),
    );

    const loaded = createJamPersistence(storage).load();
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.value?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    // Version one never had favorites, so the migration still clears them.
    expect(loaded.value?.favoriteSessions).toEqual([]);
    expect(loaded.value?.recentSessions).toHaveLength(1);
    for (const restored of [loaded.value?.currentSession, ...(loaded.value?.recentSessions ?? [])]) {
      expect(restored?.sections.every(({ harmonySettings }) => harmonySettings.key === "Eb")).toBe(true);
    }
  });

  it("reads a state that has no list of favorites", () => {
    const session = storedSession();
    const state: Record<string, unknown> = { ...emptyState, currentSession: session };
    delete state.favoriteSessions;
    const storage = new MemoryStorage();
    storage.setItem(JAM_STORAGE_KEY, JSON.stringify(state));

    expect(createJamPersistence(storage).load()).toEqual({
      ok: true,
      value: { ...emptyState, currentSession: session, favoriteSessions: [] },
    });
  });
});
