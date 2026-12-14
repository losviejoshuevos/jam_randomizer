import { compressSync, decompressSync, strFromU8, strToU8 } from "fflate";
import type {
  HarmonicFunction,
  JamChord,
  JamSection,
  JamSession,
  Meter,
  Mode,
  PitchClass,
  SectionHarmonySettings,
  SectionLabel,
} from "../music/domain/types";
import { MAX_MANUAL_BPM, MIN_MANUAL_BPM } from "../music/tempo/resolve-bpm";
import { completeSession } from "../persistence/migrate-session";

export const SESSION_QUERY_KEY = "jam";
export const SESSION_PAYLOAD_VERSION = 1;
/** Real links and files are a few kilobytes long; the cap keeps a compressed bomb from draining the tab. */
export const MAX_SESSION_PAYLOAD_LENGTH = 1_000_000;

interface PortableSessionEnvelope {
  format: "jam-randomizer-session";
  version: number;
  session: JamSession;
}

const PITCH_CLASSES: readonly PitchClass[] = [
  "C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B",
];
const MODES: readonly Mode[] = ["major", "minor"];
const METERS: readonly Meter[] = ["4/4", "3/4"];
const COMPLEXITIES = ["easy", "medium", "advanced"];
const HARMONIC_FREEDOMS = ["strict", "colorful", "adventurous"];
const SECTION_LABELS: readonly SectionLabel[] = ["A", "B", "C", "D"];
const CHORD_SOURCES = ["generated", "manual"];
const HARMONIC_FUNCTIONS: readonly HarmonicFunction[] = [
  "tonic", "predominant", "dominant", "color", "passing",
];

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === "string" && (options as readonly string[]).includes(value);
}

function isFiniteNumber(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum;
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Also guards the harmony drafts the editor restores from local storage. */
export function isSectionHarmonySettings(
  value: unknown,
): value is SectionHarmonySettings {
  return (
    isRecord(value) &&
    isOneOf(value.key, PITCH_CLASSES) &&
    isOneOf(value.mode, MODES) &&
    isOneOf(value.complexity, COMPLEXITIES) &&
    isOneOf(value.harmonicFreedom, HARMONIC_FREEDOMS)
  );
}

function isJamChord(value: unknown): value is JamChord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.roman === "string" &&
    typeof value.renderedSymbol === "string" &&
    value.renderedSymbol.length > 0 &&
    isOneOf(value.source, CHORD_SOURCES) &&
    isOneOf(value.harmonicFunction, HARMONIC_FUNCTIONS) &&
    isFiniteNumber(value.startBar, 0) &&
    isPositiveNumber(value.durationBars)
  );
}

function isJamSection(value: unknown): value is JamSection {
  if (!isRecord(value)) return false;
  const { harmonySettings } = value;
  return (
    typeof value.id === "string" &&
    isOneOf(value.label, SECTION_LABELS) &&
    typeof value.displayName === "string" &&
    typeof value.role === "string" &&
    isPositiveNumber(value.bars) &&
    Array.isArray(value.chords) &&
    value.chords.length > 0 &&
    value.chords.every(isJamChord) &&
    // Older schemas leave it out; `migrateSession` fills it in from the session.
    (harmonySettings === undefined || isSectionHarmonySettings(harmonySettings))
  );
}

/**
 * Guards every untrusted session: links, files and local storage. It checks
 * what the editor and the stage read to render, and nothing that a migration
 * adds afterwards.
 */
export function isJamSession(value: unknown): value is JamSession {
  if (!isRecord(value)) return false;

  const sections = value.sections;
  if (!Array.isArray(sections) || sections.length === 0) return false;
  if (!sections.every(isJamSection)) return false;

  // The stage looks themes up by these ids and stays empty for an unknown one.
  const sectionIds = new Set(sections.map((section) => section.id));

  return (
    typeof value.id === "string" &&
    typeof value.seed === "string" &&
    typeof value.styleId === "string" &&
    typeof value.title === "string" &&
    isOneOf(value.key, PITCH_CLASSES) &&
    isOneOf(value.mode, MODES) &&
    isOneOf(value.meter, METERS) &&
    // The rule of `resolveBpm`: anything else throws when the session is retimed.
    typeof value.bpm === "number" &&
    Number.isInteger(value.bpm) &&
    value.bpm >= MIN_MANUAL_BPM &&
    value.bpm <= MAX_MANUAL_BPM &&
    Array.isArray(value.timeline) &&
    value.timeline.length > 0 &&
    value.timeline.every(
      (step) =>
        isRecord(step) &&
        typeof step.sectionId === "string" &&
        sectionIds.has(step.sectionId) &&
        isFiniteNumber(step.durationSeconds, 0) &&
        isFiniteNumber(step.transitionWarningSeconds, 0),
    )
  );
}

export function encodeSessionPayload(session: JamSession): string {
  const envelope: PortableSessionEnvelope = {
    format: "jam-randomizer-session",
    version: SESSION_PAYLOAD_VERSION,
    session,
  };
  return bytesToBase64Url(compressSync(strToU8(JSON.stringify(envelope)), { level: 9 }));
}

export function decodeSessionPayload(payload: string): JamSession {
  try {
    if (payload.length > MAX_SESSION_PAYLOAD_LENGTH) throw new Error("invalid");
    const parsed: unknown = JSON.parse(
      strFromU8(decompressSync(base64UrlToBytes(payload))),
    );
    if (!parsed || typeof parsed !== "object") throw new Error("invalid");
    const envelope = parsed as Partial<PortableSessionEnvelope>;
    if (
      envelope.format !== "jam-randomizer-session" ||
      envelope.version !== SESSION_PAYLOAD_VERSION ||
      !isJamSession(envelope.session)
    ) {
      throw new Error("invalid");
    }
    // Links outlive the schema they were made in: every theme arrives with
    // its harmony settings.
    return completeSession(envelope.session);
  } catch {
    throw new Error("Ссылка Jam Randomizer повреждена или создана несовместимой версией.");
  }
}

export function createSessionUrl(
  session: JamSession,
  origin: string,
  options: { roomId?: string; guest?: boolean } = {},
): string {
  const url = new URL("/stage", origin);
  url.searchParams.set(SESSION_QUERY_KEY, encodeSessionPayload(session));
  if (options.roomId) url.searchParams.set("room", options.roomId);
  if (options.guest) url.searchParams.set("role", "guest");
  return url.toString();
}
