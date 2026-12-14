import { CURRENT_SCHEMA_VERSION } from "./contracts";
import type { JamSession } from "../music/domain/types";

/**
 * Fills what older schemas left out, so nothing downstream has to guess.
 * Every untrusted source runs through it: storage, links and files.
 */
export function migrateSession(session: JamSession): JamSession {
  return {
    ...session,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    sections: session.sections.map((section) => ({
      ...section,
      harmonySettings: section.harmonySettings ?? {
        key: session.key,
        mode: session.mode,
        complexity: session.complexity,
        harmonicFreedom: session.harmonicFreedom,
      },
    })),
  };
}

/**
 * The same for a session that already carries its version: it is returned as
 * it is unless a theme lacks its harmony settings. The editor and the stage
 * read them for every theme.
 */
export function completeSession(session: JamSession): JamSession {
  return session.sections.every((section) => section.harmonySettings)
    ? session
    : migrateSession(session);
}
