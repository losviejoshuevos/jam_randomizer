import { compressSync, decompressSync, strFromU8, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { STYLE_OPTIONS, funkStyleProfile, resolveStyleProfile } from "@/data/styles";
import { generateSession } from "@/lib/music/generator";
import {
  generateWheelSession,
  WHEEL_DIFFICULTIES,
} from "@/lib/music/wheel/generate-wheel-session";
import {
  createSessionUrl,
  decodeSessionPayload,
  encodeSessionPayload,
  isJamSession,
  MAX_SESSION_PAYLOAD_LENGTH,
  SESSION_PAYLOAD_VERSION,
} from "@/lib/sharing/session-payload";
import { parseSessionFile, serializeSessionFile } from "@/lib/sharing/session-file";
import { CURRENT_SCHEMA_VERSION } from "@/lib/persistence/contracts";

function exampleSession() {
  return generateSession({
    seed: "portable-session",
    settings: {
      styleId: "funk",
      key: "Eb",
      mode: "minor",
      bpm: 104,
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

/** Packs any envelope the way a link does, damaged or not. */
function encodeEnvelope(envelope: unknown): string {
  const bytes = new Uint8Array(
    compressSync(strToU8(JSON.stringify(envelope)), { level: 9 }),
  );
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function linkEnvelope(session: unknown) {
  return { format: "jam-randomizer-session", version: SESSION_PAYLOAD_VERSION, session };
}

function fileEnvelope(session: unknown) {
  return { format: "jam-randomizer-session-file", version: 1, exportedAt: "2026-12-07T00:00:00.000Z", session };
}

/** Text that compression cannot shrink, so that only the length cap stops the link. */
function noise(length: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let state = 0x9e3779b9;
  let text = "";
  for (let index = 0; index < length; index += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    text += alphabet[state >>> 26];
  }
  return text;
}

describe("portable JamSession", () => {
  it("round-trips through a compressed URL payload", () => {
    const session = exampleSession();
    expect(decodeSessionPayload(encodeSessionPayload(session))).toEqual(session);
    expect(createSessionUrl(session, "https://jamrandomizer.ru")).toContain("/stage?jam=");
  });

  it("round-trips through a readable export file", () => {
    const session = exampleSession();
    expect(parseSessionFile(serializeSessionFile(session))).toEqual(session);
  });

  it("rejects damaged payloads and unrelated files", () => {
    expect(() => decodeSessionPayload("broken")).toThrow(/повреждена/u);
    expect(() => parseSessionFile('{"hello":"world"}')).toThrow(/не поддерживаемый/u);
  });

  it("accepts what the generators produce for every style", () => {
    for (const { id } of STYLE_OPTIONS) {
      for (const { id: difficulty } of WHEEL_DIFFICULTIES) {
        const { session } = generateWheelSession({ styleId: id, difficulty, seed: `guard-wheel-${id}` });
        expect(isJamSession(session), `${id}:${difficulty}`).toBe(true);
      }

      const seed = `guard-${id}`;
      const styleProfile = resolveStyleProfile(id, seed);
      const session = generateSession({
        seed,
        settings: {
          styleId: id,
          key: "Eb",
          mode: styleProfile.allowedModes[0]?.value ?? "minor",
          bpm: 104,
          meter: styleProfile.allowedMeters[0]?.value ?? "4/4",
          complexity: "medium",
          harmonicFreedom: "colorful",
          timing: {
            sectionADurationSeconds: 150,
            sectionBDurationSeconds: 90,
            transitionWarningSeconds: 10,
          },
        },
        styleProfile,
      }).value;

      expect(isJamSession(session), id).toBe(true);
      expect(decodeSessionPayload(encodeSessionPayload(session)), id).toEqual(session);
      expect(parseSessionFile(serializeSessionFile(session)), id).toEqual(session);
    }
  });

  it("keeps accepting sessions of older schemas", () => {
    const session = exampleSession();
    // The first saved schemas had no harmony settings on the sections; a migration adds them.
    const legacy = JSON.parse(
      JSON.stringify({
        ...session,
        schemaVersion: 1,
        sections: session.sections.map((section) => ({ ...section, harmonySettings: undefined })),
      }),
    );
    // A step of a freshly rearranged form has no duration until the session is retimed.
    const pending = { ...session, timeline: [{ ...session.timeline[0], durationSeconds: 0 }] };

    expect(isJamSession(legacy)).toBe(true);
    expect(isJamSession(pending)).toBe(true);
    // The editor and the stage read the harmony of every theme: an old link or
    // file must arrive with it filled in, not crash on the first theme.
    const restored = decodeSessionPayload(encodeSessionPayload(legacy));
    expect(restored.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(restored).toEqual({ ...session, schemaVersion: CURRENT_SCHEMA_VERSION });
    expect(parseSessionFile(serializeSessionFile(legacy))).toEqual(restored);
  });

  it("rejects sessions the editor or the stage could not survive", () => {
    const session = exampleSession();
    const [section] = session.sections;
    const [chord] = section?.chords ?? [];
    const [step] = session.timeline;
    if (!section || !chord || !step) throw new Error("The example session is incomplete.");

    const withSection = (patch: object) => ({
      sections: [{ ...section, ...patch }, ...session.sections.slice(1)],
    });
    const withChord = (patch: object) =>
      withSection({ chords: [{ ...chord, ...patch }, ...section.chords.slice(1)] });
    const withStep = (patch: object) => ({
      timeline: [{ ...step, ...patch }, ...session.timeline.slice(1)],
    });

    const damaged: [string, Record<string, unknown>][] = [
      ["without an id", { id: undefined }],
      ["with a seed that is not a string", { seed: 10 }],
      ["with a title that is not a string", { title: 7 }],
      ["with an unknown key", { key: "H" }],
      ["with an unknown mode", { mode: "dorian" }],
      ["with an unknown meter", { meter: "5/4" }],
      ["with a negative tempo", { bpm: -5000 }],
      ["with a tempo above the manual range", { bpm: 241 }],
      ["with a tempo below the manual range", { bpm: 39 }],
      ["with a fractional tempo", { bpm: 100.5 }],
      ["with a tempo that is not a number", { bpm: "104" }],
      ["without sections", { sections: [] }],
      ["with a null section", { sections: [null] }],
      ["with a section without chords", withSection({ chords: [] })],
      ["with a section of zero length", withSection({ bars: 0 })],
      ["with an unknown section label", withSection({ label: "E" })],
      ["with a section without a role", withSection({ role: 7 })],
      ["with broken harmony settings", withSection({ harmonySettings: null })],
      ["with harmony settings of another shape", withSection({ harmonySettings: { key: "C" } })],
      ["with a chord without a symbol", withChord({ renderedSymbol: "" })],
      ["with a chord of an unknown source", withChord({ source: "midi" })],
      ["with a chord of an unknown function", withChord({ harmonicFunction: "subdominant" })],
      ["with a chord that starts before the theme", withChord({ startBar: -1 })],
      ["with a chord without a length", withChord({ durationBars: 0 })],
      ["with a chord without an id", withChord({ id: undefined })],
      ["with a roman numeral that is not a string", withChord({ roman: 5 })],
      ["without a timeline", { timeline: [] }],
      ["with a timeline of numbers", { timeline: [42] }],
      ["with a step for an unknown theme", withStep({ sectionId: "section-missing" })],
      ["with a negative step duration", withStep({ durationSeconds: -1 })],
      ["with a step duration that is not a number", withStep({ durationSeconds: "150" })],
      ["with a negative transition warning", withStep({ transitionWarningSeconds: -1 })],
    ];

    // Neither a value outside its domain nor a missing object gets through.
    expect(isJamSession(null)).toBe(false);
    expect(isJamSession("session")).toBe(false);
    expect(isJamSession([])).toBe(false);
    for (const [name, patch] of damaged) {
      const broken = { ...session, ...patch };
      expect(isJamSession(broken), name).toBe(false);
      expect(() => decodeSessionPayload(encodeEnvelope(linkEnvelope(broken))), name).toThrow(/повреждена/u);
      expect(() => parseSessionFile(JSON.stringify(fileEnvelope(broken))), name).toThrow(/не поддерживаемый/u);
    }
  });

  it("refuses an oversized link payload with the usual error", () => {
    const session = exampleSession();
    // The same valid envelope: short enough it opens, too long it is refused.
    const short = encodeEnvelope({ ...linkEnvelope(session), padding: noise(20_000) });
    expect(decodeSessionPayload(short)).toEqual(session);

    let long = "";
    for (let size = 1_100_000; size <= 4_400_000 && long.length <= MAX_SESSION_PAYLOAD_LENGTH; size *= 2) {
      long = encodeEnvelope({ ...linkEnvelope(session), padding: noise(size) });
    }
    expect(long.length).toBeGreaterThan(MAX_SESSION_PAYLOAD_LENGTH);

    // It is refused for its length alone: the envelope itself is intact.
    const unpacked = JSON.parse(
      strFromU8(decompressSync(Buffer.from(long.replaceAll("-", "+").replaceAll("_", "/"), "base64"))),
    );
    expect(isJamSession(unpacked.session)).toBe(true);
    expect(() => decodeSessionPayload(long)).toThrow(/повреждена/u);
    expect(() => decodeSessionPayload(`${short}${"A".repeat(MAX_SESSION_PAYLOAD_LENGTH)}`)).toThrow(/повреждена/u);
  });
});
