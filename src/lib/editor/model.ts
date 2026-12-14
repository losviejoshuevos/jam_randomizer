import { STYLE_OPTIONS, resolveStyleProfile } from "@/data/styles";
import type { PatternSettings } from "@/lib/music/patterns/eligibility";
import type { StyleProfile } from "@/lib/music/domain/style-profile";
import type {
  Complexity,
  GenerationSettings,
  HarmonicFreedom,
  JamChord,
  JamSection,
  JamSession,
  Meter,
  SectionHarmonySettings,
  SectionLabel,
} from "@/lib/music/domain/types";
import { generateSession, retimeSession } from "@/lib/music/generator";
import { MAX_MANUAL_BPM, MIN_MANUAL_BPM } from "@/lib/music/tempo/resolve-bpm";
import { addArchetypeToSessionCode } from "@/lib/music/session-code";
import { RANDOM_SQUARE_RANGES } from "@/lib/music/tempo/section-duration";
import { isSectionHarmonySettings } from "@/lib/sharing/session-payload";

export const SECTION_LABELS: SectionLabel[] = ["A", "B", "C", "D"];
const CARD_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export type ResolvedGenerationSettings = GenerationSettings & { bpm: number };

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const browserCrypto = globalThis.crypto;
  if (browserCrypto?.getRandomValues) {
    return browserCrypto.getRandomValues(bytes);
  }

  for (let index = 0; index < length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

export function createClientId(): string {
  const browserCrypto = globalThis.crypto;
  if (browserCrypto?.randomUUID) return browserCrypto.randomUUID();

  return Array.from(
    randomBytes(16),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function createCardCode(styleId = "funk"): string {
  const bytes = randomBytes(10);
  const characters = Array.from(
    bytes,
    (byte) => CARD_CODE_ALPHABET[byte % CARD_CODE_ALPHABET.length],
  );

  const styleMarker = styleId
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${styleMarker}-${characters.slice(0, 5).join("")}-${characters.slice(5).join("")}`;
}

export function harmonySettingsFromGeneration(
  settings: GenerationSettings,
): SectionHarmonySettings {
  return {
    key: settings.key,
    mode: settings.mode,
    complexity: settings.complexity,
    harmonicFreedom: settings.harmonicFreedom,
  };
}

export function sectionSettingsFromSession(
  session: JamSession,
  drafts?: Partial<Record<SectionLabel, SectionHarmonySettings>> | null,
): Record<SectionLabel, SectionHarmonySettings> {
  const fallback = harmonySettingsFromGeneration(settingsFromSession(session));
  return Object.fromEntries(
    SECTION_LABELS.map((label) => [
      label,
      drafts?.[label] ??
        session.sections.find((section) => section.label === label)
          ?.harmonySettings ??
        fallback,
    ]),
  ) as Record<SectionLabel, SectionHarmonySettings>;
}

export interface SessionCard {
  code: string;
  settings: ResolvedGenerationSettings;
  session: JamSession;
  usedFallback: boolean;
  fallbackReasons?: string[];
}

/**
 * The hidden sub-style is drawn for the harmony it has to serve, so it brings
 * its own patterns. The main theme decides: the other themes follow it unless
 * the musician tuned them separately.
 */
export function archetypeFit(
  settings: GenerationSettings,
  sectionSettings?: Partial<Record<SectionLabel, SectionHarmonySettings>> | null,
): PatternSettings {
  const mainTheme = sectionSettings?.A;
  return {
    mode: mainTheme?.mode ?? settings.mode,
    meter: settings.meter,
    complexity: mainTheme?.complexity ?? settings.complexity,
    harmonicFreedom: mainTheme?.harmonicFreedom ?? settings.harmonicFreedom,
  };
}

export function createCard(
  seed: string,
  settings: GenerationSettings,
  sectionSettings: Record<SectionLabel, SectionHarmonySettings>,
): SessionCard {
  const styleProfile = resolveStyleProfile(
    settings.styleId,
    seed,
    undefined,
    undefined,
    archetypeFit(settings, sectionSettings),
  );
  const sessionCode = addArchetypeToSessionCode(
    seed,
    styleProfile.archetypeId,
  );
  const result = generateSession({
    seed: sessionCode,
    settings,
    styleProfile,
    sectionSettings,
  });
  const resolvedSettings: ResolvedGenerationSettings = {
    ...settings,
    bpm: result.value.bpm,
    timing: { ...settings.timing },
  };

  return {
    code: sessionCode,
    settings: resolvedSettings,
    session: result.value,
    usedFallback: result.usedFallback,
    fallbackReasons: result.fallbackReasons,
  };
}

/**
 * Genre generators report a fallback as `style/archetype/Label: reason`. Only
 * the theme labels reach the user; the reason itself is for developers.
 */
export function formatFallbackNotice(
  usedFallback: boolean,
  reasons?: string[],
): string | null {
  if (!usedFallback) return null;

  const labels = [
    ...new Set((reasons ?? []).map(fallbackSectionLabel)),
  ].filter((label): label is string => label !== null);
  if (labels.length === 0) {
    return "Одной из тем не нашлось паттерна этого поджанра — использован общий паттерн стиля.";
  }

  const themes = labels.join(", ");
  return `Для ${labels.length === 1 ? "темы" : "тем"} ${themes} нет паттерна этого поджанра — использован общий паттерн стиля.`;
}

function fallbackSectionLabel(reason: string): string | null {
  const label = reason.split(":")[0]?.split("/").at(-1) ?? "";
  return SECTION_LABELS.includes(label as SectionLabel) ? label : null;
}

export function settingsFromSession(session: JamSession): GenerationSettings {
  const sectionDurations = Object.fromEntries(
    SECTION_LABELS.map((label) => {
      const section = session.sections.find((item) => item.label === label);
      const durationSeconds = session.timeline.find(
        (step) => step.sectionId === section?.id,
      )?.durationSeconds;
      return [
        label,
        {
          mode: "seconds" as const,
          seconds: durationSeconds ?? (label === "A" ? 150 : label === "D" ? 60 : 90),
          squares: RANDOM_SQUARE_RANGES[label].min,
        },
      ];
    }),
  ) as NonNullable<GenerationSettings["timing"]["sectionDurations"]>;
  return {
    styleId: session.styleId,
    key: session.key,
    mode: session.mode,
    bpm: session.bpm,
    meter: session.meter,
    complexity: session.complexity,
    harmonicFreedom: session.harmonicFreedom,
    timing: {
      sectionADurationSeconds: session.timeline[0]?.durationSeconds ?? 150,
      sectionBDurationSeconds: session.timeline[1]?.durationSeconds ?? 90,
      sectionADurationMode: "seconds",
      sectionBDurationMode: "seconds",
      sectionASquares: 16,
      sectionBSquares: 8,
      sectionDurations,
      transitionWarningSeconds: session.transitionWarningSeconds,
    },
  };
}

const METERS: readonly Meter[] = ["4/4", "3/4"];
const DURATION_MODES: readonly string[] = ["random", "seconds", "squares"];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isSectionTiming(
  value: unknown,
): value is GenerationSettings["timing"] {
  if (!value || typeof value !== "object") return false;
  const timing = value as Record<string, unknown>;
  const required = ["sectionADurationSeconds", "sectionBDurationSeconds"];
  const optional = ["sectionASquares", "sectionBSquares", "transitionWarningSeconds"];
  if (!required.every((field) => isFiniteNumber(timing[field]))) return false;
  if (optional.some((field) => timing[field] !== undefined && !isFiniteNumber(timing[field]))) {
    return false;
  }
  const durations = timing.sectionDurations;
  if (durations === undefined) return true;
  if (!durations || typeof durations !== "object") return false;
  return Object.values(durations).every(
    (entry) =>
      !!entry &&
      typeof entry === "object" &&
      DURATION_MODES.includes((entry as { mode: unknown }).mode as string) &&
      isFiniteNumber((entry as { seconds: unknown }).seconds) &&
      isFiniteNumber((entry as { squares: unknown }).squares),
  );
}

/**
 * Stored drafts are untrusted like the sessions. Settings without their timing
 * would fail the first render, so a damaged draft is replaced by the drafts of
 * the session itself.
 */
export function restorableSettings(
  value: unknown,
  session: JamSession,
): GenerationSettings {
  if (!value || typeof value !== "object") return settingsFromSession(session);
  const candidate = value as Partial<GenerationSettings>;
  const { bpm } = candidate;
  const restorableBpm =
    bpm === "random" ||
    (isFiniteNumber(bpm) &&
      Number.isInteger(bpm) &&
      bpm >= MIN_MANUAL_BPM &&
      bpm <= MAX_MANUAL_BPM);
  const restorable =
    STYLE_OPTIONS.some(({ id }) => id === candidate.styleId) &&
    isSectionHarmonySettings({
      key: candidate.key,
      mode: candidate.mode,
      complexity: candidate.complexity,
      harmonicFreedom: candidate.harmonicFreedom,
    }) &&
    METERS.includes(candidate.meter as Meter) &&
    isSectionTiming(candidate.timing);
  return restorable && restorableBpm
    ? (candidate as GenerationSettings)
    : settingsFromSession(session);
}

export function restorableSectionSettings(
  value: unknown,
  session: JamSession,
): Record<SectionLabel, SectionHarmonySettings> {
  const fallback = sectionSettingsFromSession(session);
  const stored =
    value && typeof value === "object"
      ? (value as Partial<Record<SectionLabel, unknown>>)
      : {};
  return Object.fromEntries(
    SECTION_LABELS.map((label) => [
      label,
      isSectionHarmonySettings(stored[label]) ? stored[label] : fallback[label],
    ]),
  ) as Record<SectionLabel, SectionHarmonySettings>;
}

export function rebuildSectionChords(
  section: JamSection,
  chords: JamChord[],
): JamSection {
  let startBar = 0;
  const normalizedChords = chords.map((chord) => {
    const normalized = { ...chord, startBar };
    startBar += chord.durationBars;
    return normalized;
  });

  return {
    ...section,
    bars: startBar,
    chords: normalizedChords,
  };
}

export function recalculateEditedSession(session: JamSession): JamSession {
  const timing = settingsFromSession(session).timing;
  return retimeSession(
    session,
    {
      ...settingsFromSession(session),
      bpm: session.bpm,
      meter: session.meter,
      timing,
    },
    resolveStyleProfile(
      session.styleId,
      session.seed,
      session.styleArchetypeId,
      session.styleChordTreatment,
    ),
  );
}

const CHORD_DURATION_OPTIONS = [0.5, 1, 2, 4];

/**
 * Chord edits are retimed with the meter of the session, and `retimeSession`
 * turns half bars into whole ones in 3/4. Half bars are therefore only
 * available while the session itself is in 4/4, whatever the draft meter is.
 */
export function canSetChordDuration(
  session: JamSession,
  durationBars: number,
): boolean {
  return (
    CHORD_DURATION_OPTIONS.includes(durationBars) &&
    (durationBars !== 0.5 || session.meter === "4/4")
  );
}

/**
 * Whether the chord is a whole bar that can be split into two halves. The
 * limit on the number of chords is left to the caller, who explains it.
 */
export function canSplitChord(
  session: JamSession,
  sectionId: string,
  chordId: string,
): boolean {
  const chord = session.sections
    .find(({ id }) => id === sectionId)
    ?.chords.find(({ id }) => id === chordId);
  return chord?.durationBars === 1 && canSetChordDuration(session, 0.5);
}

/**
 * Applies the draft meter and durations to the chords as they are. The random
 * tempo mode keeps the current BPM of the session: only a new harmony rolls a
 * new tempo, so applying the settings again never jumps it.
 */
export function applyTimingToSession(
  session: JamSession,
  draftSettings: GenerationSettings,
  styleProfile: StyleProfile,
): JamSession {
  return retimeSession(
    session,
    draftSettings.bpm === "random"
      ? { ...draftSettings, bpm: session.bpm }
      : draftSettings,
    styleProfile,
  );
}

export function formatComplexity(complexity: Complexity): string {
  return {
    easy: "простая гармония",
    medium: "умеренное развитие",
    advanced: "развитая гармония",
  }[complexity];
}

export function formatHarmonicFreedom(freedom: HarmonicFreedom): string {
  return {
    strict: "строго в тональности",
    colorful: "с гармоническими красками",
    adventurous: "свободная гармония",
  }[freedom];
}

export function formatApproximateTime(totalSeconds: number): string {
  const rounded = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(rounded / 60);
  const seconds = String(rounded % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}
