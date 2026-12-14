"use client";

import { MAX_SECTION_CHORDS } from "@/lib/music/structure/develop-phrase";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  STYLE_OPTIONS,
  resolveStyleProfile,
  styleDescriptor,
} from "@/data/styles";
import type {
  Complexity,
  GenerationSettings,
  HarmonicFreedom,
  JamChord,
  JamSession,
  Meter,
  Mode,
  PitchClass,
  SectionHarmonySettings,
  SectionDurationMode,
  SectionLabel,
} from "@/lib/music/domain/types";
import {
  regenerateSessionSections,
  retimeSession,
  sessionForm,
  setSessionForm,
  transposeSessionSections,
} from "@/lib/music/generator";
import { getAvailableChordDefinitions } from "@/lib/music/harmony/availability";
import { renderRomanChord } from "@/lib/music/rendering/render-roman-chord";
import { parseChordSymbol } from "@/lib/music/rendering/parse-chord-symbol";
import { groupChordsForDisplay } from "@/lib/music/rendering/group-chords-for-display";
import {
  applyTimingToSession,
  canSetChordDuration,
  createCard,
  createCardCode,
  createClientId,
  formatApproximateTime,
  formatFallbackNotice,
  harmonySettingsFromGeneration,
  recalculateEditedSession,
  rebuildSectionChords,
  type ResolvedGenerationSettings,
  SECTION_LABELS,
  sectionSettingsFromSession,
  settingsFromSession,
  archetypeFit,
  restorableSectionSettings,
  restorableSettings,
} from "@/lib/editor/model";
import {
  CURRENT_SCHEMA_VERSION,
  MAX_RECENT_SESSIONS,
  type PersistedJamState,
} from "@/lib/persistence/contracts";
import {
  createJamPersistence,
  safeStorage,
} from "@/lib/persistence/local-storage";
import {
  MAX_MANUAL_BPM,
  MIN_MANUAL_BPM,
  resolveDifferentRandomBpm,
} from "@/lib/music/tempo/resolve-bpm";
import {
  durationSecondsFromSquares,
  RANDOM_SQUARE_RANGES,
  sectionDurationMode,
  sectionDurationSettings,
  squareDurationSeconds,
} from "@/lib/music/tempo/section-duration";
import { RouteLink } from "@/components/ui/route-link";
import { addArchetypeToSessionCode } from "@/lib/music/session-code";
import { SessionSharingPanel } from "@/components/sharing/session-sharing-panel";
import {
  decodeSessionPayload,
  SESSION_QUERY_KEY,
} from "@/lib/sharing/session-payload";
import { loadActiveHostRoom } from "@/lib/realtime/active-host-room";
import { publishRoomState } from "@/lib/realtime/room-client";
import { StylePerformanceGuide } from "@/components/style/style-performance-guide";
import { QuickStartGuide } from "@/components/onboarding/quick-start-guide";
import { FieldHelp } from "@/components/ui/field-help";
import { HarmonySectionCard } from "@/components/editor/harmony-section-card";

const KEYS: PitchClass[] = [
  "C",
  "C#",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];

const DEFAULT_SETTINGS: GenerationSettings = {
  styleId: "funk",
  key: "C",
  mode: "minor",
  bpm: "random",
  meter: "4/4",
  complexity: "easy",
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
};

const FORM_PRESETS: Record<string, SectionLabel[]> = {
  ABA: ["A", "B", "A"],
  ABAB: ["A", "B", "A", "B"],
  ABCABC: ["A", "B", "C", "A", "B", "C"],
  ABCD: ["A", "B", "C", "D"],
};

const FIELD_CLASS =
  "mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none transition focus:border-[var(--accent)]";
const INITIAL_CARD_CODE = "FUNK-START";
const MIN_SECTION_SECONDS = 30;
const MAX_SECTION_SECONDS = 1_800;
const MIN_SECTION_SQUARES = 1;
const MAX_SECTION_SQUARES = 64;
const STORAGE_UNAVAILABLE_MESSAGE =
  "Изменения применены, но браузер не разрешил сохранить сессию на этом устройстве.";

type CopyStatus = "idle" | "copied" | "failed";

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    const input = document.createElement("textarea");
    input.value = text;
    input.setAttribute("readonly", "");
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();

    const copied = document.execCommand("copy");
    input.remove();

    if (!copied) {
      throw new Error("Clipboard access is unavailable.");
    }
  }
}

export function SessionEditor() {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [appliedTimingSettings, setAppliedTimingSettings] =
    useState(DEFAULT_SETTINGS);
  const [sectionSettings, setSectionSettings] = useState<
    Record<SectionLabel, SectionHarmonySettings>
  >(
    Object.fromEntries(
      SECTION_LABELS.map((label) => [
        label,
        harmonySettingsFromGeneration(DEFAULT_SETTINGS),
      ]),
    ) as Record<SectionLabel, SectionHarmonySettings>,
  );
  const [focusedLabels, setFocusedLabels] = useState<SectionLabel[]>([]);
  const [activeSettingsLabel, setActiveSettingsLabel] =
    useState<SectionLabel>("A");
  const [manualBpm, setManualBpm] = useState(103);
  const [manualBpmInput, setManualBpmInput] = useState("103");
  const [durationInputs, setDurationInputs] = useState<Record<SectionLabel, string>>({
    A: "150", B: "90", C: "90", D: "60",
  });
  const [squaresInputs, setSquaresInputs] = useState<Record<SectionLabel, string>>({
    A: "16", B: "8", C: "8", D: "8",
  });
  const [recentSessions, setRecentSessions] = useState<JamSession[]>([]);
  const [favoriteSessions, setFavoriteSessions] = useState<JamSession[]>([]);
  const [card, setCard] = useState(() =>
    createCard(INITIAL_CARD_CODE, DEFAULT_SETTINGS, {
      A: harmonySettingsFromGeneration(DEFAULT_SETTINGS),
      B: harmonySettingsFromGeneration(DEFAULT_SETTINGS),
      C: harmonySettingsFromGeneration(DEFAULT_SETTINGS),
      D: harmonySettingsFromGeneration(DEFAULT_SETTINGS),
    }),
  );
  const [formEditorMode, setFormEditorMode] = useState<"preset" | "custom">("preset");
  const [error, setError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  const [persistenceMessage, setPersistenceMessage] = useState<string | null>(
    null,
  );
  const editingAllThemes = focusedLabels.length === 0;
  const activeThemeFocused =
    editingAllThemes || focusedLabels.includes(activeSettingsLabel);
  const activeHarmonySettings = sectionSettings[activeSettingsLabel];
  const existingLabels = card.session.sections.map(({ label }) => label);
  const selectedStyle = styleDescriptor(settings.styleId);
  const currentStyleProfile = resolveStyleProfile(
    card.session.styleId,
    card.session.seed,
    card.session.styleArchetypeId,
    card.session.styleChordTreatment,
  );
  const currentForm = sessionForm(card.session);
  const currentPreset = Object.entries(FORM_PRESETS).find(
    ([, form]) => form.join("") === currentForm.join(""),
  )?.[0];
  const allExistingThemesShare = <K extends keyof SectionHarmonySettings>(key: K) =>
    existingLabels.every(
      (label) => sectionSettings[label][key] === activeHarmonySettings[key],
    );
  const displayedKey =
    editingAllThemes && !allExistingThemesShare("key")
      ? ""
      : activeHarmonySettings.key;
  const displayedMode =
    editingAllThemes && !allExistingThemesShare("mode")
      ? ""
      : activeHarmonySettings.mode;
  const displayedComplexity =
    editingAllThemes &&
    !allExistingThemesShare("complexity")
      ? ""
      : activeHarmonySettings.complexity;
  const displayedFreedom =
    editingAllThemes &&
    !allExistingThemesShare("harmonicFreedom")
      ? ""
      : activeHarmonySettings.harmonicFreedom;
  const timingSettingsDirty =
    settings.bpm !== appliedTimingSettings.bpm ||
    settings.meter !== appliedTimingSettings.meter ||
    JSON.stringify(settings.timing) !==
      JSON.stringify(appliedTimingSettings.timing);
  const harmonyTargetLabels = focusedLabels.length
    ? focusedLabels
    : existingLabels;
  const transpositionBlockedByMode = harmonyTargetLabels.some((label) => {
    const section = card.session.sections.find((item) => item.label === label);
    return section?.harmonySettings.mode !== sectionSettings[label].mode;
  });
  const transpositionDirty =
    !transpositionBlockedByMode &&
    harmonyTargetLabels.some((label) => {
      const section = card.session.sections.find((item) => item.label === label);
      return section?.harmonySettings.key !== sectionSettings[label].key;
    });

  function syncTimingInputs(nextSettings: GenerationSettings) {
    setDurationInputs(
      Object.fromEntries(
        SECTION_LABELS.map((label) => [
          label,
          String(sectionDurationSettings(nextSettings.timing, label).seconds),
        ]),
      ) as Record<SectionLabel, string>,
    );
    setSquaresInputs(
      Object.fromEntries(
        SECTION_LABELS.map((label) => [
          label,
          String(sectionDurationSettings(nextSettings.timing, label).squares),
        ]),
      ) as Record<SectionLabel, string>,
    );
  }

  useEffect(() => {
    const activeRoom = loadActiveHostRoom();
    if (!activeRoom) return;
    const heartbeat = () => {
      void publishRoomState(activeRoom.roomId, activeRoom.hostToken, {
        heartbeat: true,
      }).catch(() => {});
    };
    heartbeat();
    const timer = window.setInterval(heartbeat, 10_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const restoreTimer = window.setTimeout(() => {
      const loaded = createJamPersistence(
        safeStorage(() => window.localStorage),
      ).load();
      const stored = loaded.ok ? loaded.value : null;
      const payload = new URLSearchParams(window.location.search).get(
        SESSION_QUERY_KEY,
      );

      // A link is self-contained, so it is imported even when local storage is damaged.
      // A broken link must stay visible after the local session is restored below.
      let importFailure: string | null = null;
      if (payload) {
        try {
          const importedSession = decodeSessionPayload(payload);
          const importedSettings = settingsFromSession(importedSession);
          const importedSectionSettings = sectionSettingsFromSession(importedSession);
          const nextRecent = [importedSession, ...(stored?.recentSessions ?? [])]
            .filter(
              (item, index, items) =>
                items.findIndex(({ id }) => id === item.id) === index,
            )
            .slice(0, MAX_RECENT_SESSIONS);
          setRecentSessions(nextRecent);
          setFavoriteSessions(stored?.favoriteSessions ?? []);
          setSettings(importedSettings);
          setAppliedTimingSettings(importedSettings);
          setSectionSettings(importedSectionSettings);
          setManualBpm(importedSession.bpm);
          setManualBpmInput(String(importedSession.bpm));
          syncTimingInputs(importedSettings);
          setCard({
            code: importedSession.seed,
            settings: { ...importedSettings, bpm: importedSession.bpm },
            session: importedSession,
            usedFallback: false,
          });
          createJamPersistence(
            safeStorage(() => window.localStorage),
          ).save({
            schemaVersion: CURRENT_SCHEMA_VERSION,
            currentSession: importedSession,
            recentSessions: nextRecent,
            favoriteSessions: stored?.favoriteSessions ?? [],
            latestSettings: importedSettings,
            latestSectionSettings: importedSectionSettings,
            appliedTimingSettings: importedSettings,
            selectedTheme: "dark",
          });
          window.history.replaceState({}, "", "/");
          setPersistenceMessage("Сессия импортирована из ссылки.");
          return;
        } catch (importError) {
          importFailure =
            importError instanceof Error
              ? importError.message
              : "Не удалось импортировать сессию из ссылки.";
          setPersistenceMessage(importFailure);
        }
      }

      if (!loaded.ok) {
        if (!payload) {
          setPersistenceMessage(
            "Не удалось восстановить локально сохранённую сессию.",
          );
        }
        return;
      }

      setRecentSessions(loaded.value?.recentSessions ?? []);
      setFavoriteSessions(loaded.value?.favoriteSessions ?? []);

      if (loaded.value?.currentSession) {
        const { currentSession } = loaded.value;
        const restoredSettings = restorableSettings(
          loaded.value.latestSettings,
          currentSession,
        );
        setSettings(restoredSettings);
        setAppliedTimingSettings(
          restorableSettings(
            loaded.value.appliedTimingSettings,
            currentSession,
          ),
        );
        setSectionSettings(
          restorableSectionSettings(
            loaded.value.latestSectionSettings,
            currentSession,
          ),
        );
        if (typeof restoredSettings.bpm === "number") {
          setManualBpm(restoredSettings.bpm);
          setManualBpmInput(String(restoredSettings.bpm));
        }
        syncTimingInputs(restoredSettings);
        setCard({
          code: currentSession.seed,
          settings: {
            ...restoredSettings,
            bpm: currentSession.bpm,
          },
          session: currentSession,
          usedFallback: false,
        });
        setPersistenceMessage(importFailure);
      }
    }, 0);

    return () => window.clearTimeout(restoreTimer);
  }, []);

  function saveCurrentSession(
    session: JamSession,
    latestSettings: GenerationSettings,
    addToFront = true,
    nextSectionSettings = sectionSettings,
    nextAppliedTimingSettings = appliedTimingSettings,
    statusNote: string | null = null,
  ) {
    const nextRecent = [
      ...(addToFront ? [session] : []),
      ...recentSessions.map((item) => (item.id === session.id ? session : item)),
    ]
      .filter(
        (item, index, items) =>
          items.findIndex(({ id }) => id === item.id) === index,
      )
      .slice(0, MAX_RECENT_SESSIONS);
    const persistedState: PersistedJamState = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      currentSession: session,
      recentSessions: nextRecent,
      favoriteSessions,
      latestSettings: {
        ...latestSettings,
        timing: { ...latestSettings.timing },
      },
      latestSectionSettings: nextSectionSettings,
      appliedTimingSettings: nextAppliedTimingSettings,
      selectedTheme: "dark",
    };
    const saved = createJamPersistence(
      safeStorage(() => window.localStorage),
    ).save(persistedState);
    setRecentSessions(nextRecent);
    setPersistenceMessage(
      [saved.ok ? null : STORAGE_UNAVAILABLE_MESSAGE, statusNote]
        .filter(Boolean)
        .join(" ") || null,
    );
  }

  function commitCardMutation(
    session: JamSession,
    message: string,
    nextSectionSettings = sectionSettings,
    nextAppliedTimingSettings = appliedTimingSettings,
  ) {
    const code = addArchetypeToSessionCode(
      createCardCode(session.styleId),
      session.styleArchetypeId,
    );
    const identifiedSession: JamSession = {
      ...session,
      id: `session-${code}`,
      seed: code,
      createdAt: new Date().toISOString(),
      schemaVersion: CURRENT_SCHEMA_VERSION,
    };
    setCard((current) => ({
      ...current,
      code,
      session: identifiedSession,
    }));
    // The message travels through the save so that a refused storage keeps
    // its warning in front of it.
    saveCurrentSession(
      identifiedSession,
      settings,
      true,
      nextSectionSettings,
      nextAppliedTimingSettings,
      message,
    );
    setCopyStatus("idle");
  }

  function openSession(session: JamSession) {
    const restoredSettings = settingsFromSession(session);
    setSettings(restoredSettings);
    setAppliedTimingSettings(restoredSettings);
    setSectionSettings(sectionSettingsFromSession(session));
    setFocusedLabels([]);
    setManualBpm(session.bpm);
    setManualBpmInput(String(session.bpm));
    syncTimingInputs(restoredSettings);
    setCard({
      code: session.seed,
      settings: { ...restoredSettings, bpm: session.bpm },
      session,
      usedFallback: false,
    });
    saveCurrentSession(
      session,
      restoredSettings,
      false,
      sectionSettingsFromSession(session),
      restoredSettings,
    );
    setCopyStatus("idle");
  }

  function toggleFavorite(session: JamSession) {
    const exists = favoriteSessions.some(({ id }) => id === session.id);
    const nextFavorites = exists
      ? favoriteSessions.filter(({ id }) => id !== session.id)
      : [session, ...favoriteSessions].slice(0, 100);
    setFavoriteSessions(nextFavorites);
    const saved = createJamPersistence(
      safeStorage(() => window.localStorage),
    ).save({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      currentSession: card.session,
      recentSessions,
      favoriteSessions: nextFavorites,
      latestSettings: settings,
      latestSectionSettings: sectionSettings,
      appliedTimingSettings,
      selectedTheme: "dark",
    });
    setPersistenceMessage(
      !saved.ok
        ? STORAGE_UNAVAILABLE_MESSAGE
        : exists
          ? "Удалено из избранного."
          : "Сохранено в избранное.",
    );
  }

  function generateNewHarmony() {
    try {
      const baseCode = createCardCode(settings.styleId);
      const changingStyle = settings.styleId !== card.session.styleId;
      const targetLabels: SectionLabel[] = !changingStyle && focusedLabels.length
        ? focusedLabels
        : card.session.sections.map(({ label }) => label);
      const regeneratingWholeSession = card.session.sections.every(({ label }) =>
        targetLabels.includes(label),
      );
      const styleProfile = resolveStyleProfile(
        settings.styleId,
        baseCode,
        regeneratingWholeSession ? undefined : card.session.styleArchetypeId,
        regeneratingWholeSession ? undefined : card.session.styleChordTreatment,
        // A kept sub-style is already fixed; a new one is drawn for this harmony.
        regeneratingWholeSession
          ? archetypeFit(settings, sectionSettings)
          : undefined,
      );
      const code = addArchetypeToSessionCode(
        baseCode,
        styleProfile.archetypeId,
      );
      const generationSession =
        settings.bpm === "random"
          ? {
              ...card.session,
              styleId: settings.styleId,
              styleArchetypeId: styleProfile.archetypeId,
              styleChordTreatment: styleProfile.chordTreatment,
              bpm: resolveDifferentRandomBpm(
                card.session.bpm,
                styleProfile.bpmRange,
                code,
                styleProfile.bpmRanges,
              ),
            }
          : {
              ...card.session,
              styleId: settings.styleId,
              styleArchetypeId: styleProfile.archetypeId,
              styleChordTreatment: styleProfile.chordTreatment,
              bpm: settings.bpm,
            };
      const result = regenerateSessionSections({
        session: generationSession,
        sectionLabels: targetLabels,
        sectionSettings,
        seed: code,
        styleProfile,
      });
      const retimedSession = retimeSession(
        result.value,
        {
          ...settings,
          bpm: result.value.bpm,
        },
        styleProfile,
      );
      const nextCard = {
        code,
        settings: {
          ...settings,
          key: result.value.key,
          mode: result.value.mode,
          complexity: result.value.complexity,
          harmonicFreedom: result.value.harmonicFreedom,
          bpm: result.value.bpm,
          timing: { ...settings.timing },
        } satisfies ResolvedGenerationSettings,
        session: retimedSession,
        usedFallback: result.usedFallback,
        fallbackReasons: result.fallbackReasons,
      };
      setCard(nextCard);
      setAppliedTimingSettings(settings);
      saveCurrentSession(
        nextCard.session,
        settings,
        true,
        sectionSettings,
        settings,
        formatFallbackNotice(result.usedFallback, result.fallbackReasons),
      );
      setError(null);
      setCopyStatus("idle");
    } catch (generationError) {
      setError(
        generationError instanceof Error
          ? generationError.message
          : "Не удалось создать гармонию.",
      );
    }
  }

  function applyTransposition() {
    const nextSession = transposeSessionSections(
      card.session,
      harmonyTargetLabels,
      Object.fromEntries(
        harmonyTargetLabels.map((label) => [label, sectionSettings[label].key]),
      ),
    );
    commitCardMutation(
      nextSession,
      `Транспонированы темы: ${harmonyTargetLabels.join(" + ")}.`,
    );
    setError(null);
  }

  function applyTimingSettings() {
    const nextSession = applyTimingToSession(
      card.session,
      settings,
      currentStyleProfile,
    );
    const nextSettings: ResolvedGenerationSettings = {
      ...card.settings,
      bpm: nextSession.bpm,
      meter: nextSession.meter,
      timing: { ...settings.timing },
    };
    setCard((current) => ({ ...current, settings: nextSettings }));
    setAppliedTimingSettings(settings);
    commitCardMutation(
      nextSession,
      "Темп, размер и длительности обновлены. Аккорды не изменились.",
      sectionSettings,
      settings,
    );
  }

  function replaceChord(sectionId: string, chordId: string, symbol: string): boolean {
    const targetSection = card.session.sections.find(
      (section) => section.id === sectionId,
    );
    if (!targetSection) return false;
    const draftSettings = sectionSettings[targetSection.label];
    const parsed = parseChordSymbol(
      symbol,
      targetSection.harmonySettings.key,
      targetSection.harmonySettings.mode,
    );
    if (!parsed) {
      setError(
        "Не удалось распознать аккорд. Используйте обозначение вроде C#m7b5, Bb13sus4 или C/E.",
      );
      return false;
    }
    const chordIndex = targetSection?.chords.findIndex(
      (chord) => chord.id === chordId,
    );
    const targetChord =
      chordIndex === undefined || chordIndex < 0
        ? undefined
        : targetSection?.chords[chordIndex];
    if (targetChord?.roman === parsed.roman) {
      setError(null);
      return true;
    }
    const previousChord =
      chordIndex === undefined || chordIndex < 1
        ? undefined
        : targetSection?.chords[chordIndex - 1];
    const nextHalfChord =
      chordIndex === undefined || chordIndex < 0
        ? undefined
        : targetSection?.chords[chordIndex + 1];
    const duplicatesHalfBarPartner =
      targetChord?.durationBars === 0.5 &&
      ((previousChord?.durationBars === 0.5 && previousChord.roman === parsed.roman) ||
        (nextHalfChord?.durationBars === 0.5 && nextHalfChord.roman === parsed.roman));

    if (duplicatesHalfBarPartner) {
      setError("В двух половинах одного такта должны быть разные аккорды.");
      return false;
    }

    const nextChord = (chord: JamChord): JamChord =>
      chord.id === chordId
        ? {
            ...chord,
            source: "manual",
            roman: parsed.roman,
            renderedSymbol: parsed.renderedSymbol,
            harmonicFunction: parsed.harmonicFunction,
          }
        : chord;
    const nextSession: JamSession = {
      ...card.session,
      sections: card.session.sections.map((section) =>
        section.id === sectionId
          ? {
              ...section,
              harmonySettings: {
                ...section.harmonySettings,
                complexity: draftSettings.complexity,
                harmonicFreedom: draftSettings.harmonicFreedom,
              },
              chords: section.chords.map(nextChord),
            }
          : section,
      ),
    };
    commitCardMutation(nextSession, "Аккорд изменён.");
    setError(null);
    return true;
  }

  function changeChordDuration(
    sectionId: string,
    chordId: string,
    durationBars: number,
  ) {
    const targetSection = card.session.sections.find(
      ({ id }) => id === sectionId,
    );
    if (!targetSection || ![0.5, 1, 2, 4].includes(durationBars)) return;
    if (!canSetChordDuration(card.session, durationBars)) {
      setError("Половина такта доступна только в размере 4/4.");
      return;
    }
    const chordIndex = targetSection.chords.findIndex(({ id }) => id === chordId);
    const chord = targetSection.chords[chordIndex];
    if (!chord) return;
    const previous = targetSection.chords[chordIndex - 1];
    const next = targetSection.chords[chordIndex + 1];
    if (
      durationBars === 0.5 &&
      ((previous?.durationBars === 0.5 && previous.roman === chord.roman) ||
        (next?.durationBars === 0.5 && next.roman === chord.roman))
    ) {
      setError("В двух половинах одного такта должны быть разные аккорды.");
      return;
    }

    const editedSection = rebuildSectionChords(
      targetSection,
      targetSection.chords.map((item) =>
        item.id === chordId
          ? { ...item, source: "manual", durationBars }
          : item,
      ),
    );
    const nextSession = recalculateEditedSession({
      ...card.session,
      sections: card.session.sections.map((section) =>
        section.id === sectionId ? editedSection : section,
      ),
    });
    commitCardMutation(
      nextSession,
      "Длительность аккорда изменена.",
    );
    setError(null);
  }

  function splitChord(sectionId: string, chordId: string) {
    if (!canSetChordDuration(card.session, 0.5)) {
      setError("Деление такта пополам доступно только в размере 4/4.");
      return;
    }
    const targetSection = card.session.sections.find(
      ({ id }) => id === sectionId,
    );
    const targetChord = targetSection?.chords.find(({ id }) => id === chordId);
    if (!targetSection || !targetChord || targetChord.durationBars !== 1) return;
    if (targetSection.chords.length >= MAX_SECTION_CHORDS) {
      setError(`В одной теме может быть не больше ${MAX_SECTION_CHORDS} аккордов.`);
      return;
    }
    const draftSettings = sectionSettings[targetSection.label];
    const editingSettings: ResolvedGenerationSettings = {
      ...card.settings,
      ...targetSection.harmonySettings,
      complexity: draftSettings.complexity,
      harmonicFreedom: draftSettings.harmonicFreedom,
    };
    const alternate = getAvailableChordDefinitions(
      currentStyleProfile,
      editingSettings,
    ).find(({ roman }) => roman !== targetChord.roman);
    if (!alternate) {
      setError("Для второй половины не найден другой доступный аккорд.");
      return;
    }
    const splitChords = targetSection.chords.flatMap((chord): JamChord[] =>
      chord.id === chordId
        ? [
            { ...chord, source: "manual", durationBars: 0.5 },
            {
              id: `chord-${createClientId()}`,
              source: "manual",
              roman: alternate.roman,
              renderedSymbol: renderRomanChord(
                alternate.roman,
                targetSection.harmonySettings.key,
                targetSection.harmonySettings.mode,
              ),
              harmonicFunction: alternate.harmonicFunction,
              startBar: chord.startBar + 0.5,
              durationBars: 0.5,
            },
          ]
        : [chord],
    );
    const editedSection = rebuildSectionChords(targetSection, splitChords);
    const nextSession = recalculateEditedSession({
      ...card.session,
      sections: card.session.sections.map((section) =>
        section.id === sectionId ? editedSection : section,
      ),
    });
    commitCardMutation(
      nextSession,
      "Такт разделён пополам.",
    );
    setError(null);
  }

  function addChord(sectionId: string) {
    const targetSection = card.session.sections.find(
      ({ id }) => id === sectionId,
    );
    if (!targetSection) return;
    if (targetSection.chords.length >= MAX_SECTION_CHORDS) {
      setError(`В одной теме может быть не больше ${MAX_SECTION_CHORDS} аккордов.`);
      return;
    }

    const draftSettings = sectionSettings[targetSection.label];
    const editingSettings: ResolvedGenerationSettings = {
      ...card.settings,
      ...targetSection.harmonySettings,
      complexity: draftSettings.complexity,
      harmonicFreedom: draftSettings.harmonicFreedom,
    };
    const available = getAvailableChordDefinitions(
      currentStyleProfile,
      editingSettings,
    );
    const previousRoman = targetSection.chords.at(-1)?.roman;
    const definition =
      available.find(({ roman }) => roman !== previousRoman) ?? available[0];
    if (!definition) {
      setError("Не удалось подобрать доступный аккорд.");
      return;
    }

    const addedChord: JamChord = {
      id: `chord-${createClientId()}`,
      source: "manual",
      roman: definition.roman,
      renderedSymbol: renderRomanChord(
        definition.roman,
        targetSection.harmonySettings.key,
        targetSection.harmonySettings.mode,
      ),
      harmonicFunction: definition.harmonicFunction,
      startBar: targetSection.bars,
      durationBars: 1,
    };
    const editedSection = rebuildSectionChords(targetSection, [
      ...targetSection.chords,
      addedChord,
    ]);
    const nextSession = recalculateEditedSession({
      ...card.session,
      sections: card.session.sections.map((section) =>
        section.id === sectionId ? editedSection : section,
      ),
    });
    commitCardMutation(nextSession, "Аккорд добавлен.");
    setError(null);
  }

  function removeChord(sectionId: string, chordId: string) {
    const targetSection = card.session.sections.find(
      ({ id }) => id === sectionId,
    );
    if (!targetSection) return;
    if (targetSection.chords.length <= 1) {
      setError("В теме должен остаться хотя бы один аккорд.");
      return;
    }

    const pairedGroup = groupChordsForDisplay(targetSection.chords).find(
      ({ chords }) =>
        chords.length === 2 && chords.some(({ id }) => id === chordId),
    );
    const partnerId = pairedGroup?.chords.find(({ id }) => id !== chordId)?.id;
    const remainingChords = targetSection.chords
      .filter(({ id }) => id !== chordId)
      .map((chord) =>
        chord.id === partnerId
          ? { ...chord, source: "manual" as const, durationBars: 1 }
          : chord,
      );
    const editedSection = rebuildSectionChords(
      targetSection,
      remainingChords,
    );
    const nextSession = recalculateEditedSession({
      ...card.session,
      sections: card.session.sections.map((section) =>
        section.id === sectionId ? editedSection : section,
      ),
    });
    commitCardMutation(nextSession, "Аккорд удалён.");
    setError(null);
  }

  function mergeChordPair(
    sectionId: string,
    firstId: string,
    secondId: string,
  ) {
    const targetSection = card.session.sections.find(
      ({ id }) => id === sectionId,
    );
    if (!targetSection) return;
    const first = targetSection.chords.find(({ id }) => id === firstId);
    const second = targetSection.chords.find(({ id }) => id === secondId);
    if (first?.durationBars !== 0.5 || second?.durationBars !== 0.5) return;
    const mergedChords = targetSection.chords
      .filter(({ id }) => id !== secondId)
      .map((chord) =>
        chord.id === firstId
          ? { ...chord, source: "manual" as const, durationBars: 1 }
          : chord,
      );
    const editedSection = rebuildSectionChords(targetSection, mergedChords);
    const nextSession = recalculateEditedSession({
      ...card.session,
      sections: card.session.sections.map((section) =>
        section.id === sectionId ? editedSection : section,
      ),
    });
    commitCardMutation(
      nextSession,
      "Половины такта объединены.",
    );
    setError(null);
  }

  async function copyCardCode() {
    try {
      await copyText(card.code);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  function commitManualBpm(rawValue: string) {
    const parsed = Number(rawValue);
    const nextBpm = Number.isFinite(parsed)
      ? Math.min(MAX_MANUAL_BPM, Math.max(MIN_MANUAL_BPM, parsed))
      : manualBpm;
    setManualBpm(nextBpm);
    setManualBpmInput(String(nextBpm));
    setSettings((current) => ({ ...current, bpm: nextBpm }));
  }

  function updateSectionTiming(
    part: SectionLabel,
    patch: Partial<ReturnType<typeof sectionDurationSettings>>,
  ) {
    setSettings((current) => {
      const nextValue = {
        ...sectionDurationSettings(current.timing, part),
        ...patch,
      };
      const timing = {
        ...current.timing,
        sectionDurations: {
          ...current.timing.sectionDurations,
          [part]: nextValue,
        },
      };
      if (part === "A") {
        timing.sectionADurationSeconds = nextValue.seconds;
        timing.sectionADurationMode = nextValue.mode;
        timing.sectionASquares = nextValue.squares;
      } else if (part === "B") {
        timing.sectionBDurationSeconds = nextValue.seconds;
        timing.sectionBDurationMode = nextValue.mode;
        timing.sectionBSquares = nextValue.squares;
      }
      return { ...current, timing };
    });
  }

  function commitDuration(part: SectionLabel, rawValue: string) {
    const fallback = sectionDurationSettings(settings.timing, part).seconds;
    const parsed = Number(rawValue);
    const duration = Number.isFinite(parsed)
      ? Math.min(MAX_SECTION_SECONDS, Math.max(MIN_SECTION_SECONDS, parsed))
      : fallback;
    setDurationInputs((current) => ({ ...current, [part]: String(duration) }));
    updateSectionTiming(part, { seconds: duration });
  }

  function updateDurationInput(part: SectionLabel, rawValue: string) {
    if (!/^\d{0,4}$/.test(rawValue)) return;
    setDurationInputs((current) => ({ ...current, [part]: rawValue }));
    const parsed = Number(rawValue);
    if (
      rawValue !== "" &&
      parsed >= MIN_SECTION_SECONDS &&
      parsed <= MAX_SECTION_SECONDS
    ) {
      updateSectionTiming(part, { seconds: parsed });
    }
  }

  function commitSquares(part: SectionLabel, rawValue: string) {
    const fallback = sectionDurationSettings(settings.timing, part).squares;
    const parsed = Number(rawValue);
    const squares = Number.isFinite(parsed)
      ? Math.min(
          MAX_SECTION_SQUARES,
          Math.max(MIN_SECTION_SQUARES, Math.round(parsed)),
        )
      : fallback;
    setSquaresInputs((current) => ({ ...current, [part]: String(squares) }));
    updateSectionTiming(part, { squares });
  }

  function updateSquaresInput(part: SectionLabel, rawValue: string) {
    if (!/^\d{0,2}$/.test(rawValue)) return;
    setSquaresInputs((current) => ({ ...current, [part]: rawValue }));
    const parsed = Number(rawValue);
    if (
      rawValue !== "" &&
      parsed >= MIN_SECTION_SQUARES &&
      parsed <= MAX_SECTION_SQUARES
    ) {
      updateSectionTiming(part, { squares: parsed });
    }
  }

  function setDurationMode(part: SectionLabel, mode: SectionDurationMode) {
    updateSectionTiming(part, { mode });
  }

  function applySessionForm(nextForm: SectionLabel[], custom = false) {
    try {
      const code = addArchetypeToSessionCode(
        createCardCode(card.session.styleId),
        card.session.styleArchetypeId,
      );
      const existing = new Set(card.session.sections.map(({ label }) => label));
      const missing = Array.from(new Set(nextForm)).filter(
        (label) => !existing.has(label),
      );
      const generated = missing.length
        ? regenerateSessionSections({
            session: card.session,
            sectionLabels: missing,
            sectionSettings,
            seed: code,
            styleProfile: currentStyleProfile,
          })
        : { value: card.session, usedFallback: false, fallbackReasons: [] };
      const formed = setSessionForm(generated.value, nextForm);
      const retimed = retimeSession(
        formed,
        { ...settings, bpm: card.session.bpm },
        currentStyleProfile,
      );
      setFormEditorMode(custom ? "custom" : "preset");
      setFocusedLabels((current) =>
        current.filter((label) => nextForm.includes(label)),
      );
      if (!nextForm.includes(activeSettingsLabel)) {
        setActiveSettingsLabel(nextForm[0] ?? "A");
      }
      commitCardMutation(
        retimed,
        [
          `Форма ${nextForm.join("")} применена.`,
          formatFallbackNotice(generated.usedFallback, generated.fallbackReasons),
        ]
          .filter(Boolean)
          .join(" "),
      );
      setError(null);
    } catch (formError) {
      setError(
        formError instanceof Error
          ? formError.message
          : "Не удалось изменить форму сессии.",
      );
    }
  }

  function appendFormLabel(label: SectionLabel) {
    applySessionForm([...sessionForm(card.session), label], true);
  }

  function removeFormStep(index: number) {
    const next = sessionForm(card.session).filter((_, stepIndex) => stepIndex !== index);
    if (!next.includes("A")) {
      setError("В форме должна остаться хотя бы одна тема A.");
      return;
    }
    applySessionForm(next, true);
  }

  function toggleFocus(label: SectionLabel) {
    setFocusedLabels((current) => {
      if (current.includes(label)) {
        const next = current.filter((item) => item !== label);
        if (activeSettingsLabel === label && next[0]) {
          setActiveSettingsLabel(next[0]);
        }
        return next;
      }

      setActiveSettingsLabel(label);
      return [...current, label];
    });
  }

  function updateActiveHarmonySettings(
    patch: Partial<SectionHarmonySettings>,
  ) {
    if (!activeThemeFocused) return;
    setSectionSettings((current) => {
      const next = editingAllThemes
        ? Object.fromEntries(
            SECTION_LABELS.map((label) => [
              label,
              existingLabels.includes(label)
                ? { ...current[label], ...patch }
                : current[label],
            ]),
          ) as Record<SectionLabel, SectionHarmonySettings>
        : {
            ...current,
            [activeSettingsLabel]: {
              ...current[activeSettingsLabel],
              ...patch,
            },
          };
      const persistedState: PersistedJamState = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        currentSession: card.session,
        recentSessions,
        favoriteSessions,
        latestSettings: settings,
        latestSectionSettings: next,
        appliedTimingSettings,
        selectedTheme: "dark",
      };
      createJamPersistence(
        safeStorage(() => window.localStorage),
      ).save(persistedState);
      return next;
    });
  }

  return (
    <main className="editor-shell mx-auto min-h-screen max-w-[1680px] px-5 py-8 !pb-28 sm:px-8 sm:!pb-28 lg:py-12">
      <header className="editor-header mb-10 grid items-center gap-5 lg:grid-cols-[1fr_auto_1fr]">
        <div>
          <h1 className="text-4xl font-black tracking-tight sm:text-6xl">
            Jam Randomizer
          </h1>
          <p className="mt-3 max-w-2xl text-[var(--muted)]">
            Соберите джем-сессию из тем A–D, настройте её форму и сохраните
            код понравившегося варианта.
          </p>
        </div>
        <Link
          className="wheel-entry-button inline-flex w-full items-center justify-center gap-3 justify-self-center rounded-2xl px-8 py-4 text-base font-black text-black transition active:scale-[0.98] sm:w-auto sm:min-w-[340px]"
          href="/wheel"
        >
          <span aria-hidden="true" className="text-xl">✦</span>
          Запустить колесо рандома
        </Link>
        <div className="editor-header-actions flex flex-wrap items-center gap-3 lg:justify-self-end">
          <QuickStartGuide />
          <StylePerformanceGuide
            className="rounded-full border border-white/15 px-5 py-3 text-sm font-bold text-white transition hover:border-[var(--accent-cool)] hover:text-[var(--accent-cool)] active:scale-95"
            styleId={settings.styleId}
          />
          <RouteLink href="/stage">На сцену</RouteLink>
        </div>
      </header>

      <div className="editor-layout grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
        <section className="control-panel min-w-0 rounded-3xl border border-white/10 p-5 sm:p-6">
          <h2 className="text-lg font-bold">Настройки тем</h2>
          <p className="mt-2 text-xs leading-5 text-neutral-500">
            По умолчанию изменения применяются ко всем созданным темам.
            Выберите карточки, чтобы настраивать и генерировать только их.
          </p>
          {focusedLabels.length ? (
            <div className="mt-4 grid grid-cols-2 gap-2" role="tablist">
                {existingLabels.map((label) => {
                  const focused = focusedLabels.includes(label);
                  return (
                    <button
                      aria-selected={activeSettingsLabel === label}
                      className={`rounded-xl border px-3 py-2 text-sm font-bold transition ${activeSettingsLabel === label ? focused ? "border-[var(--accent)] bg-[var(--accent)] text-black" : "border-white/25 bg-white/5 text-neutral-400" : focused ? "border-white/25 text-white hover:border-[var(--accent)]" : "border-white/10 text-neutral-600"}`}
                      key={label}
                      onClick={() => setActiveSettingsLabel(label)}
                      role="tab"
                      type="button"
                    >
                      Тема {label}{focused ? " · выбрана" : ""}
                    </button>
                  );
                })}
            </div>
          ) : null}

          <fieldset
            className="mt-5 grid grid-cols-2 gap-4 disabled:opacity-40 lg:grid-cols-1"
            disabled={!activeThemeFocused}
          >
            <label className="text-sm text-[var(--muted)]">
              Тональность
              <select
                className={FIELD_CLASS}
                onChange={(event) =>
                  updateActiveHarmonySettings({
                    key: event.target.value as PitchClass,
                  })
                }
                value={displayedKey}
              >
                {displayedKey === "" ? (
                  <option disabled value="">Разные значения</option>
                ) : null}
                {KEYS.map((key) => (
                  <option key={key}>{key}</option>
                ))}
              </select>
            </label>

            <label className="text-sm text-[var(--muted)]">
              Лад
              <select
                className={FIELD_CLASS}
                onChange={(event) =>
                  updateActiveHarmonySettings({
                    mode: event.target.value as Mode,
                  })
                }
                value={displayedMode}
              >
                {displayedMode === "" ? (
                  <option disabled value="">Разные значения</option>
                ) : null}
                <option value="major">Мажор</option>
                <option value="minor">Минор</option>
              </select>
            </label>

            <div className="text-sm text-[var(--muted)]">
              <div className="flex items-center">
                <label htmlFor="chord-complexity">Сложность гармонии</label>
                <FieldHelp label="Сложность гармонии">
                  Развивает последовательность и звучание аккордов: добавляет варианты фраз, подходы и контраст с учётом жанра. Высокий уровень сохраняет место для простых опор и повторений.
                </FieldHelp>
              </div>
              <select
                className={FIELD_CLASS}
                id="chord-complexity"
                onChange={(event) =>
                  updateActiveHarmonySettings({
                    complexity: event.target.value as Complexity,
                  })
                }
                value={displayedComplexity}
              >
                {displayedComplexity === "" ? (
                  <option disabled value="">Разные значения</option>
                ) : null}
                <option value="easy">Простые</option>
                <option value="medium">Средние</option>
                <option value="advanced">Сложные</option>
              </select>
            </div>

            <div className="col-span-2 text-sm text-[var(--muted)] lg:col-span-1">
              <div className="flex items-center">
                <label htmlFor="harmonic-freedom">Гармоническая свобода</label>
                <FieldHelp label="Гармоническая свобода">
                  Определяет выбор гармонии: только знакомые аккорды тональности, редкие заимствования или более смелые переходы в соседние тональности.
                </FieldHelp>
              </div>
              <select
                className={FIELD_CLASS}
                id="harmonic-freedom"
                onChange={(event) =>
                  updateActiveHarmonySettings({
                    harmonicFreedom: event.target.value as HarmonicFreedom,
                  })
                }
                value={displayedFreedom}
              >
                {displayedFreedom === "" ? (
                  <option disabled value="">Разные значения</option>
                ) : null}
                <option value="strict">Строго в тональности</option>
                <option value="colorful">С гармоническими красками</option>
                <option value="adventurous">Свободная гармония</option>
              </select>
            </div>
          </fieldset>
          {!activeThemeFocused ? (
            <p className="mt-3 text-xs text-neutral-500">
              Настройки темы {activeSettingsLabel} доступны только для
              просмотра. Добавьте тему в фокус, чтобы изменить их.
            </p>
          ) : editingAllThemes ? (
            <p className="mt-3 text-xs text-neutral-500">
              Изменение любого поля применится одновременно ко всем созданным темам.
            </p>
          ) : null}

          <button
            className="mt-4 w-full rounded-xl border border-[var(--accent-cool)]/50 px-4 py-2.5 text-sm font-bold text-[var(--accent-cool)] transition hover:bg-[var(--accent-cool)]/10 disabled:cursor-not-allowed disabled:border-white/10 disabled:text-neutral-600 disabled:hover:bg-transparent"
            disabled={!transpositionDirty}
            onClick={applyTransposition}
            type="button"
          >
            {transpositionBlockedByMode
              ? "Смена лада — через новую гармонию"
              : focusedLabels.length
                ? `Транспонировать: ${focusedLabels.join(" + ")}`
                : "Транспонировать все темы"}
          </button>

          <div className="my-6 border-t border-white/10" />
          <h2 className="text-lg font-bold">Настройки сессии</h2>
          <p className="mt-2 text-xs leading-5 text-neutral-500">
            Темп, размер и длительность меняются без замены аккордов.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-1">
            <label className="col-span-2 text-sm text-[var(--muted)] lg:col-span-1">
              Стиль
              <select
                aria-label="Стиль"
                className={FIELD_CLASS}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    styleId: event.target.value,
                  }))
                }
                value={settings.styleId}
              >
                {STYLE_OPTIONS.map(({ id, name }) => (
                  <option key={id} value={id}>{name}</option>
                ))}
              </select>
              <span className="mt-2 block text-xs text-neutral-500">
                Новый стиль применяется ко всей сессии при следующей генерации.
              </span>
            </label>

            <fieldset className="col-span-2 lg:col-span-1">
              <legend className="sr-only">Форма сессии</legend>
              <div className="flex items-center text-sm text-[var(--muted)]">
                <span>Форма сессии</span>
                <FieldHelp label="Форма сессии">
                  Задаёт порядок тем во время джема. Например, ABA означает: основная тема, развитие и возвращение к основной теме.
                </FieldHelp>
              </div>
              <select
                aria-label="Форма сессии"
                className={FIELD_CLASS}
                onChange={(event) => {
                  const choice = event.target.value;
                  if (choice === "custom") {
                    setFormEditorMode("custom");
                    return;
                  }
                  applySessionForm(FORM_PRESETS[choice] ?? FORM_PRESETS.ABA);
                }}
                value={formEditorMode === "custom" || !currentPreset ? "custom" : currentPreset}
              >
                {Object.keys(FORM_PRESETS).map((preset) => (
                  <option key={preset} value={preset}>{preset}</option>
                ))}
                <option value="custom">Своя форма</option>
              </select>
              {formEditorMode === "custom" || !currentPreset ? (
                <div className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
                  <div className="flex flex-wrap gap-2">
                    {currentForm.map((label, index) => (
                      <button
                        className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-2 text-sm font-black text-[var(--accent)]"
                        key={`${label}-${index}`}
                        onClick={() => removeFormStep(index)}
                        title={`Убрать тему ${label} из формы`}
                        type="button"
                      >
                        {label} ×
                      </button>
                    ))}
                  </div>
                  <p className="mt-3 text-xs text-neutral-500">Добавить следующий шаг:</p>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {SECTION_LABELS.map((label) => (
                      <button
                        className="rounded-lg border border-white/15 py-2 text-sm font-bold hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        key={label}
                        onClick={() => appendFormLabel(label)}
                        type="button"
                      >
                        + {label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <p className="mt-2 text-xs text-neutral-500">
                Текущая форма: {currentForm.join(" → ")}
              </p>
            </fieldset>

            <label className="text-sm text-[var(--muted)]">
              Размер
              <select
                className={FIELD_CLASS}
                onChange={(event) =>
                  setSettings((current) => ({
                    ...current,
                    meter: event.target.value as Meter,
                  }))
                }
                value={settings.meter}
              >
                <option value="4/4">4/4</option>
                <option value="3/4">3/4</option>
              </select>
            </label>

            <fieldset className="col-span-2 lg:col-span-1">
              <legend className="text-sm text-[var(--muted)]">Темп</legend>
              <div className="grid grid-cols-[1fr_112px] gap-2">
                <select
                  aria-label="Режим BPM"
                  className={FIELD_CLASS}
                  onChange={(event) =>
                    setSettings((current) => ({
                      ...current,
                      bpm:
                        event.target.value === "random" ? "random" : manualBpm,
                    }))
                  }
                  value={settings.bpm === "random" ? "random" : "manual"}
                >
                  <option value="random">Случайно</option>
                  <option value="manual">Вручную</option>
                </select>
                <input
                  aria-label="BPM"
                  className={`${FIELD_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}
                  disabled={settings.bpm === "random"}
                  max={MAX_MANUAL_BPM}
                  min={MIN_MANUAL_BPM}
                  onBlur={(event) => commitManualBpm(event.target.value)}
                  onChange={(event) => {
                    const rawValue = event.target.value;
                    if (!/^\d{0,3}$/.test(rawValue)) return;
                    setManualBpmInput(rawValue);
                    const parsed = Number(rawValue);
                    if (
                      rawValue !== "" &&
                      parsed >= MIN_MANUAL_BPM &&
                      parsed <= MAX_MANUAL_BPM
                    ) {
                      setManualBpm(parsed);
                      setSettings((current) => ({ ...current, bpm: parsed }));
                    }
                  }}
                  placeholder={`${selectedStyle.bpmRange.min}–${selectedStyle.bpmRange.max}`}
                  type="number"
                  value={settings.bpm === "random" ? "" : manualBpmInput}
                />
              </div>
              <p className="mt-2 text-xs text-neutral-500">
                Случайный темп для {selectedStyle.name}: {selectedStyle.bpmRange.min}–
                {selectedStyle.bpmRange.max} BPM
              </p>
            </fieldset>

            <fieldset className="col-span-2 lg:col-span-1">
              <legend className="text-sm text-[var(--muted)]">
                Длительность частей
              </legend>
              <div className="mt-2 space-y-3">
                {existingLabels.map((part) => {
                  const mode = sectionDurationMode(settings.timing, part);
                  const section = card.session.sections.find(
                    ({ label }) => label === part,
                  );
                  const currentDuration = card.session.timeline.find(
                    ({ sectionId }) => sectionId === section?.id,
                  )?.durationSeconds;
                  const currentRandomSquares = Math.max(
                    1,
                    Math.round(
                      (currentDuration ?? 0) /
                        squareDurationSeconds(
                          section?.bars ?? 4,
                          card.session.bpm,
                          card.session.meter,
                        ),
                    ),
                  );
                  const squares = sectionDurationSettings(
                    settings.timing,
                    part,
                  ).squares;
                  const approximateSeconds = durationSecondsFromSquares(
                    squares,
                    section?.bars ?? 4,
                    typeof settings.bpm === "number"
                      ? settings.bpm
                      : card.session.bpm,
                    settings.meter,
                  );

                  return (
                    <div
                      className="rounded-xl border border-white/10 bg-black/20 p-3"
                      key={part}
                    >
                      <p className="text-xs font-bold text-white">Тема {part}</p>
                      <div className="mt-2 grid grid-cols-1 gap-2">
                        <select
                          aria-label={`Режим длительности ${part}`}
                          className={`${FIELD_CLASS} mt-0 min-w-0`}
                          onChange={(event) =>
                            setDurationMode(
                              part,
                              event.target.value as SectionDurationMode,
                            )
                          }
                          value={mode}
                        >
                          <option value="random">Случайно</option>
                          <option value="seconds">Вручную, секунды</option>
                          <option value="squares">Вручную, квадраты</option>
                        </select>
                        <input
                          aria-label={`Значение длительности ${part}`}
                          className={`${FIELD_CLASS} mt-0 min-w-0 disabled:cursor-not-allowed disabled:opacity-45`}
                          disabled={mode === "random"}
                          max={
                            mode === "squares"
                              ? MAX_SECTION_SQUARES
                              : MAX_SECTION_SECONDS
                          }
                          min={
                            mode === "squares"
                              ? MIN_SECTION_SQUARES
                              : MIN_SECTION_SECONDS
                          }
                          onBlur={(event) =>
                            mode === "squares"
                              ? commitSquares(part, event.target.value)
                              : commitDuration(part, event.target.value)
                          }
                          onChange={(event) =>
                            mode === "squares"
                              ? updateSquaresInput(part, event.target.value)
                              : updateDurationInput(part, event.target.value)
                          }
                          type={mode === "random" ? "text" : "number"}
                          value={
                            mode === "random"
                              ? `${currentRandomSquares} кв.`
                              : mode === "squares"
                                ? squaresInputs[part]
                                : durationInputs[part]
                          }
                        />
                      </div>
                      <p className="mt-2 text-[0.68rem] text-neutral-500">
                        {mode === "random"
                          ? `При применении будет выбрано от ${RANDOM_SQUARE_RANGES[part].min} до ${RANDOM_SQUARE_RANGES[part].max} квадратов.`
                          : mode === "squares"
                            ? `Примерно ${formatApproximateTime(approximateSeconds)} при текущем квадрате.`
                            : "Точная длительность в секундах."}
                      </p>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          </div>

          <button
            className="mt-6 w-full rounded-xl border border-[var(--accent)]/60 px-5 py-3 font-bold text-[var(--accent)] transition hover:bg-[var(--accent)]/10 disabled:cursor-not-allowed disabled:border-white/10 disabled:text-neutral-600 disabled:hover:bg-transparent"
            disabled={!timingSettingsDirty}
            onClick={applyTimingSettings}
            type="button"
          >
            Применить BPM, размер и длительности
          </button>

          {error ? (
            <p className="mt-4 rounded-xl bg-red-950/60 p-3 text-sm text-red-200">
              {error}
            </p>
          ) : null}

          <p className="mt-4 text-xs leading-5 text-neutral-500">
            Сессии сохраняются только на этом устройстве. Они могут исчезнуть
            после очистки данных браузера или в приватном режиме.
          </p>
          {persistenceMessage ? (
            <p className="mt-2 text-xs text-[var(--muted)]">{persistenceMessage}</p>
          ) : null}

          <div className="fixed bottom-3 left-1/2 z-50 w-[min(calc(100%-1.5rem),32rem)] -translate-x-1/2 rounded-2xl border border-white/15 bg-[rgba(20,20,17,0.94)] p-3 shadow-[0_18px_70px_rgba(0,0,0,0.65)] backdrop-blur-xl sm:bottom-4 sm:p-4">
            <button
              className="w-full rounded-xl bg-[var(--accent)] px-5 py-3 font-bold text-black transition hover:brightness-90 active:scale-[0.99]"
              onClick={generateNewHarmony}
              type="button"
            >
              {focusedLabels.length
                ? `Новая гармония: ${focusedLabels.join(" + ")}`
                : "Новая гармония: все темы"}
            </button>
          </div>
        </section>

        <div className="min-w-0 space-y-5">
          <div className="session-strip flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 px-5 py-4">
            <h2 className="text-2xl font-black sm:text-3xl">
              {currentStyleProfile.name}-сессия
            </h2>
            <div className="text-sm text-[var(--muted)]">
              {card.settings.meter} ·{" "}
              <span data-testid="card-bpm">{card.settings.bpm} BPM</span> · {currentForm.join(" → ")}
            </div>
          </div>

          {card.session.sections.map((section) => (
            <HarmonySectionCard
              focused={focusedLabels.includes(section.label)}
              key={section.id}
              onChordChange={replaceChord}
              onAddChord={addChord}
              onDurationChange={changeChordDuration}
              onMergePair={mergeChordPair}
              onRemoveChord={removeChord}
              onSplitChord={splitChord}
              onToggleFocus={toggleFocus}
              section={section}
              session={card.session}
              styleProfile={currentStyleProfile}
              settings={{
                ...card.settings,
                ...section.harmonySettings,
                complexity: sectionSettings[section.label].complexity,
                harmonicFreedom:
                  sectionSettings[section.label].harmonicFreedom,
              }}
              warningSeconds={
                card.session.timeline.find(
                  ({ sectionId }) => sectionId === section.id,
                )?.transitionWarningSeconds ?? 0
              }
            />
          ))}

          <footer className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[var(--surface)] px-5 py-4 text-xs text-[var(--muted)]">
            <div className="flex flex-wrap items-center gap-3">
            <span data-testid="card-code">Код сессии: {card.code}</span>
              <button
                className="rounded-full border border-white/15 px-3 py-1.5 text-white transition hover:border-white/30"
                onClick={copyCardCode}
                type="button"
              >
                {copyStatus === "copied" ? "Скопировано" : "Копировать"}
              </button>
              <button
                className="rounded-full border border-white/15 px-3 py-1.5 text-white transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                onClick={() => toggleFavorite(card.session)}
                type="button"
              >
                {favoriteSessions.some(({ id }) => id === card.session.id)
                  ? "★ В избранном"
                  : "☆ В избранное"}
              </button>
              {copyStatus === "failed" ? (
                <span className="text-red-300">Не удалось скопировать</span>
              ) : null}
            </div>
          </footer>
        </div>
      </div>

      <SessionSharingPanel onImport={openSession} session={card.session} />

      <section className="history-panel mt-8 rounded-3xl border border-white/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-2xl font-black">Избранное</h2>
          <p className="text-xs text-neutral-500">Хранится на этом устройстве</p>
        </div>
        {favoriteSessions.length ? (
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {favoriteSessions.map((session) => (
              <article className="history-entry flex items-center justify-between gap-4 rounded-2xl border border-[var(--accent)]/20 bg-black/30 p-4" key={session.id}>
                <div className="min-w-0">
                  <p className="truncate font-bold text-white">★ {session.seed}</p>
                  <p className="mt-1 text-sm text-[var(--muted)]">{styleDescriptor(session.styleId).name} · {session.bpm} BPM · {session.meter}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button className="rounded-full border border-white/15 px-3 py-2 text-sm font-semibold hover:border-[var(--accent)]" onClick={() => openSession(session)} type="button">Открыть</button>
                  <button aria-label={`Удалить ${session.seed} из избранного`} className="rounded-full border border-red-400/20 px-3 py-2 text-sm text-red-200 hover:border-red-300" onClick={() => toggleFavorite(session)} type="button">×</button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-5 text-sm text-[var(--muted)]">Отмечайте удачные сессии звёздочкой — они не исчезнут из-за ограничения истории.</p>
        )}
      </section>

      <section className="history-panel mt-8 rounded-3xl border border-white/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-black">История сессий</h2>
          </div>
          <p className="text-xs text-neutral-500">До {MAX_RECENT_SESSIONS} сессий на этом устройстве</p>
        </div>
        {recentSessions.length ? (
          <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {recentSessions.map((session) => (
              <article
                className="history-entry flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-black/30 p-4"
                key={session.id}
              >
                <div className="min-w-0">
                  <p className="truncate font-bold text-white">{session.seed}</p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    {session.sections
                      .map(
                        (section) =>
                          `${section.label}: ${section.harmonySettings?.key ?? session.key} ${section.harmonySettings?.mode ?? session.mode}`,
                      )
                      .join(" · ")} · {session.bpm} BPM
                  </p>
                </div>
                <button
                  className="shrink-0 rounded-full border border-white/15 px-4 py-2 text-sm font-semibold transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  onClick={() => openSession(session)}
                  type="button"
                >
                  Открыть
                </button>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-5 text-sm text-[var(--muted)]">
            Здесь появятся созданные сессии.
          </p>
        )}
      </section>
    </main>
  );
}
