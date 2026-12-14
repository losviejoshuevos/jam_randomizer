import {
  CURRENT_SCHEMA_VERSION,
  type JamPersistence,
  type KeyValueStorage,
  type PersistedJamState,
  type PersistenceResult,
} from "./contracts";
import type { JamSession } from "../music/domain/types";
import { isJamSession } from "../sharing/session-payload";
import { migrateSession } from "./migrate-session";

export const JAM_STORAGE_KEY = "jam-randomizer:state";

const DENIED_STORAGE: KeyValueStorage = {
  getItem: () => null,
  setItem: () => {
    throw new Error("Storage is denied for this page.");
  },
  removeItem: () => undefined,
};

/**
 * Reading `window.localStorage` throws by itself when the page is denied
 * storage, before the adapter could guard anything. The denied stub reads as
 * "nothing saved" and fails on every write, so callers keep a single path for
 * "could not be saved".
 */
export function safeStorage(access: () => KeyValueStorage): KeyValueStorage {
  try {
    return access();
  } catch {
    return DENIED_STORAGE;
  }
}

function isPersistedState(value: unknown): value is PersistedJamState {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<PersistedJamState>;

  return (
    typeof candidate.schemaVersion === "number" &&
    Array.isArray(candidate.recentSessions) &&
    typeof candidate.selectedTheme === "string"
  );
}

function validSessions(value: unknown): JamSession[] {
  return Array.isArray(value) ? value.filter(isJamSession) : [];
}

/**
 * Storage is untrusted. A damaged session means "not saved", and it is dropped
 * on its own instead of taking the rest of the state with it.
 */
function dropDamagedSessions(state: PersistedJamState): PersistedJamState {
  return {
    ...state,
    currentSession: isJamSession(state.currentSession) ? state.currentSession : null,
    recentSessions: validSessions(state.recentSessions),
    favoriteSessions: validSessions(state.favoriteSessions),
  };
}

function migrateVersionOne(state: PersistedJamState): PersistedJamState {
  const currentSession = state.currentSession
    ? migrateSession(state.currentSession)
    : null;
  return {
    ...state,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    currentSession,
    recentSessions: state.recentSessions.map(migrateSession),
    favoriteSessions: [],
    latestSectionSettings: currentSession
      ? {
          A:
            currentSession.sections.find(({ label }) => label === "A")
              ?.harmonySettings ?? {
              key: currentSession.key,
              mode: currentSession.mode,
              complexity: currentSession.complexity,
              harmonicFreedom: currentSession.harmonicFreedom,
            },
          B:
            currentSession.sections.find(({ label }) => label === "B")
              ?.harmonySettings ?? {
              key: currentSession.key,
              mode: currentSession.mode,
              complexity: currentSession.complexity,
              harmonicFreedom: currentSession.harmonicFreedom,
            },
          C:
            currentSession.sections.find(({ label }) => label === "C")
              ?.harmonySettings,
          D:
            currentSession.sections.find(({ label }) => label === "D")
              ?.harmonySettings,
        }
      : null,
    appliedTimingSettings: state.latestSettings,
  };
}

function migrateVersionTwo(state: PersistedJamState): PersistedJamState {
  return {
    ...state,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    currentSession: state.currentSession ? migrateSession(state.currentSession) : null,
    recentSessions: state.recentSessions.map(migrateSession),
    favoriteSessions: [],
  };
}

export function createJamPersistence(storage: KeyValueStorage): JamPersistence {
  return {
    load(): PersistenceResult<PersistedJamState | null> {
      try {
        const serialized = storage.getItem(JAM_STORAGE_KEY);

        if (serialized === null) {
          return { ok: true, value: null };
        }

        const parsed: unknown = JSON.parse(serialized);

        if (!isPersistedState(parsed)) {
          return { ok: false, error: "corrupt" };
        }

        // Before the migrations: they map over the sessions and trust their shape.
        const state = dropDamagedSessions(parsed);

        if (state.schemaVersion === 1) {
          return { ok: true, value: migrateVersionOne(state) };
        }

        if (state.schemaVersion === 2) {
          return { ok: true, value: migrateVersionTwo(state) };
        }

        if (state.schemaVersion !== CURRENT_SCHEMA_VERSION) {
          return { ok: false, error: "incompatible" };
        }

        return { ok: true, value: state };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof SyntaxError ? "corrupt" : "unavailable",
        };
      }
    },

    save(state): PersistenceResult<void> {
      try {
        storage.setItem(JAM_STORAGE_KEY, JSON.stringify(state));
        return { ok: true, value: undefined };
      } catch {
        return { ok: false, error: "unavailable" };
      }
    },

    clear(): PersistenceResult<void> {
      try {
        storage.removeItem(JAM_STORAGE_KEY);
        return { ok: true, value: undefined };
      } catch {
        return { ok: false, error: "unavailable" };
      }
    },
  };
}
