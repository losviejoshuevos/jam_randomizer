import { describe, expect, it } from "vitest";
import { STYLE_OPTIONS } from "@/data/styles";
import {
  generateWheelSession,
  WHEEL_DIFFICULTIES,
} from "@/lib/music/wheel/generate-wheel-session";
import { nextWheelStyle } from "@/lib/music/wheel/style-cycle";
import {
  CURRENT_SCHEMA_VERSION,
  type PersistedJamState,
} from "@/lib/persistence/contracts";
import { createJamPersistence } from "@/lib/persistence/local-storage";
import { decodeSessionPayload, encodeSessionPayload } from "@/lib/sharing/session-payload";

describe("Jam wheel", () => {
  it("offers the six agreed difficulty levels", () => {
    expect(WHEEL_DIFFICULTIES.map(({ id }) => id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("generates a Stage-compatible session for every public style", () => {
    for (const { id } of STYLE_OPTIONS) {
      const result = generateWheelSession({
        styleId: id,
        difficulty: 4,
        seed: `wheel-test-${id}`,
      });

      expect(result.session.styleId).toBe(id);
      expect(result.session.timeline.length).toBeGreaterThanOrEqual(3);
      expect(result.session.timeline.every(({ durationSeconds }) => durationSeconds > 0)).toBe(true);
      expect(result.session.sections.every(({ chords }) => chords.length > 0)).toBe(true);
      expect(result.settings.bpm).toBe(result.session.bpm);
    }
  });

  it("does not repeat a style before the current cycle is exhausted", () => {
    const styles = ["funk", "rock", "blues"];
    const first = nextWheelStyle(styles, [], 0);
    const second = nextWheelStyle(styles, first.remaining, 0);
    const third = nextWheelStyle(styles, second.remaining, 0);

    expect(new Set([first.selected, second.selected, third.selected]).size).toBe(3);
    expect(third.remaining).toEqual([]);
    expect(nextWheelStyle(styles, third.remaining, 0).selected).toBe("funk");
  });

  it("saves a session the editor and the stage can open again", () => {
    for (const { id } of STYLE_OPTIONS) {
      const result = generateWheelSession({ styleId: id, difficulty: 6, seed: `wheel-saved-${id}` });
      const state: PersistedJamState = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        currentSession: result.session,
        recentSessions: [result.session],
        favoriteSessions: [result.session],
        latestSettings: result.settings,
        latestSectionSettings: result.sectionSettings,
        appliedTimingSettings: result.settings,
        selectedTheme: "dark",
      };
      const values = new Map<string, string>();
      const persistence = createJamPersistence({
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: (key) => values.delete(key),
      });

      // The wheel stores the session it is about to open: the storage and link guards must let it through.
      expect(persistence.save(state).ok, id).toBe(true);
      expect(persistence.load(), id).toEqual({ ok: true, value: state });
      expect(decodeSessionPayload(encodeSessionPayload(result.session)), id).toEqual(result.session);
    }
  });
});
