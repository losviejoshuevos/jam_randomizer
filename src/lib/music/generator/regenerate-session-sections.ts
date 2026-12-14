import type {
  GenerationSettings,
  JamSection,
  JamSession,
  SectionHarmonySettings,
  SectionLabel,
} from "../domain/types";
import { deriveSeed } from "../random";
import { calculateTransitionWarningSeconds } from "../tempo/transition-timing";
import { limitSessionHarmonicSpice } from "../harmony/limit-session-spice";
import type {
  GenerationResult,
  RegenerateSessionSectionsRequest,
} from "./contracts";
import { generateSectionA } from "./generate-section-a";
import { generateSectionB } from "./generate-section-b";

function generationSettings(
  session: JamSession,
  harmony: SectionHarmonySettings,
): GenerationSettings {
  return {
    styleId: session.styleId,
    ...harmony,
    bpm: session.bpm,
    meter: session.meter,
    timing: {
      sectionADurationSeconds: session.timeline[0]?.durationSeconds ?? 150,
      sectionBDurationSeconds: session.timeline[1]?.durationSeconds ?? 90,
      transitionWarningSeconds: session.transitionWarningSeconds,
    },
  };
}

function preserveExtendedSectionGrid(
  generated: JamSection,
  current: JamSection | undefined,
  seed: string,
): JamSection {
  if (!current || current.chords.length <= 4 || generated.chords.length === 0) {
    return generated;
  }

  const chordCount = current.chords.length;
  const generatedCount = generated.chords.length;
  return {
    ...generated,
    bars: current.bars,
    chords: current.chords.map((slot, index) => {
      const generatedIndex = chordCount > generatedCount
        ? index === chordCount - 1
          ? generatedCount - 1
          : index % Math.max(1, generatedCount - 1)
        : chordCount === 1
          ? 0
          : Math.round((index * (generatedCount - 1)) / (chordCount - 1));
      const chord = generated.chords[generatedIndex];
      return {
        ...chord,
        id: `chord-${deriveSeed(seed, `grid:${generated.label}:${index}`)}`,
        startBar: slot.startBar,
        durationBars: slot.durationBars,
      };
    }),
  };
}

export function regenerateSessionSections(
  request: RegenerateSessionSectionsRequest,
): GenerationResult<JamSession> {
  const { session, sectionLabels, sectionSettings, seed, styleProfile } = request;
  const targets = new Set<SectionLabel>(sectionLabels.filter(label => {
    const section = session.sections.find(s => s.label === label);
    // An explicit "new harmony" request replaces edited chords as well.
    // Only a section deliberately marked as locked is protected.
    return !section || !section.locked;
  }));
  const currentA = session.sections.find(({ label }) => label === "A");

  if (!currentA) {
    throw new Error("Сессия должна содержать тему A.");
  }

  let attempts = 0;
  let usedFallback = false;
  const fallbackReasons: string[] = [];
  let sectionA: JamSection = currentA;
  const generatedByLabel = new Map<SectionLabel, JamSection>();

  if (targets.has("A")) {
    const result = generateSectionA({
      seed: deriveSeed(seed, "section:A"),
      settings: generationSettings(session, sectionSettings.A),
      styleProfile,
    });
    sectionA = preserveExtendedSectionGrid(
      result.value,
      currentA,
      seed,
    );
    generatedByLabel.set("A", sectionA);
    attempts += result.attempts;
    usedFallback ||= result.usedFallback;
    fallbackReasons.push(...(result.fallbackReasons ?? []));
  }

  for (const label of ["B", "C", "D"] as const) {
    const current = session.sections.find((section) => section.label === label);
    if (!targets.has(label)) {
      if (current) generatedByLabel.set(label, current);
      continue;
    }

    const result = generateSectionB({
      seed: deriveSeed(seed, `section:${label}`),
      settings: generationSettings(session, sectionSettings[label]),
      styleProfile,
      sectionA,
      label,
      avoidSections: [sectionA, ...generatedByLabel.values()],
    });
    generatedByLabel.set(
      label,
      preserveExtendedSectionGrid(result.value, current, seed),
    );
    attempts += result.attempts;
    usedFallback ||= result.usedFallback;
    fallbackReasons.push(...(result.fallbackReasons ?? []));
  }

  if (!generatedByLabel.has("A")) generatedByLabel.set("A", sectionA);
  const generatedSections = (["A", "B", "C", "D"] as const)
    .map(
      (label) =>
        generatedByLabel.get(label) ??
        session.sections.find((section) => section.label === label),
    )
    .filter((section): section is JamSection => Boolean(section));
  const sections = limitSessionHarmonicSpice(
    generatedSections,
    targets,
    styleProfile,
    seed,
  );
  const sectionByOldId = new Map(
    session.sections.flatMap((oldSection) => {
      const replacement = sections.find(
        ({ label }) => label === oldSection.label,
      );
      return replacement ? [[oldSection.id, replacement] as const] : [];
    }),
  );
  const timeline = session.timeline.map((step) => {
    const section = sectionByOldId.get(step.sectionId);
    if (!section) return step;

    return {
      ...step,
      id: `timeline-${deriveSeed(seed, `${step.id}:${section.label}`)}`,
      sectionId: section.id,
      transitionWarningSeconds: calculateTransitionWarningSeconds(
        section.bars,
        session.bpm,
        session.meter,
      ),
    };
  });
  const aSettings = sectionA.harmonySettings;

  return {
    value: {
      ...session,
      id: `session-${deriveSeed(seed, "session:id")}`,
      seed,
      title: `${styleProfile.name} ${aSettings.key} ${aSettings.mode}`,
      styleArchetypeId: styleProfile.archetypeId,
      styleChordTreatment: styleProfile.chordTreatment,
      key: aSettings.key,
      mode: aSettings.mode,
      complexity: aSettings.complexity,
      harmonicFreedom: aSettings.harmonicFreedom,
      sections,
      timeline,
      transitionWarningSeconds: Math.max(
        ...timeline.map(({ transitionWarningSeconds }) =>
          transitionWarningSeconds,
        ),
      ),
      createdAt: new Date().toISOString(),
      schemaVersion: 2,
    },
    attempts,
    usedFallback,
    fallbackReasons,
  };
}
