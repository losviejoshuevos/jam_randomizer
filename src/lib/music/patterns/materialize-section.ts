import type {
  GeneratedChord,
  GenerationSettings,
  HarmonicFunction,
  JamSection,
  SectionLabel,
  Seed,
} from "../domain/types";
import type { GenerationResult } from "../generator/contracts";
import { deriveSeed } from "../random";
import { renderRomanChord } from "../rendering/render-roman-chord";
import type { PhrasePlan } from "../structure/develop-phrase";
import type { PatternSettings } from "./eligibility";
import { sectionRole } from "./section-role";

export interface ChordColoring {
  /**
   * Turns a root into the final roman numeral. It is the only step that may
   * draw random values: the style closes over the section's `random` here, so
   * selection and coloring share one stream.
   */
  color: (
    root: string,
    harmonicFunction: HarmonicFunction,
    index: number,
  ) => string;
  /**
   * Harmonic function stored with the chord at `index`. It is evaluated
   * twice: before coloring, with the plain root, to steer `color`, and after
   * it, with the colored roman, for the stored value.
   */
  functionOf: (index: number, roman: string) => HarmonicFunction;
}

export interface MaterializePatternChordsRequest extends ChordColoring {
  /** The phrase to lay out, usually as returned by `developPhrase`. */
  planned: PhrasePlan;
  seed: Seed;
  /** `<style>:<label>`; every chord id derives from `<namespace>:chord:<index>`. */
  namespace: string;
  settings: GenerationSettings;
}

/**
 * Lays a phrase out as chords: `startBar` accumulates the durations and the
 * roots are colored in index order. `bars` is the total length; a missing
 * duration counts as one bar.
 */
export function materializePatternChords(
  request: MaterializePatternChordsRequest,
): { chords: GeneratedChord[]; bars: number } {
  const { planned, seed, namespace, settings, color, functionOf } = request;
  let startBar = 0;

  const chords = planned.roots.map((root, index) => {
    const roman = color(root, functionOf(index, root), index);
    const durationBars = planned.durations[index] ?? 1;
    const chord: GeneratedChord = {
      id: `chord-${deriveSeed(seed, `${namespace}:chord:${index}`)}`,
      source: "generated",
      roman,
      renderedSymbol: renderRomanChord(roman, settings.key, settings.mode),
      harmonicFunction: functionOf(index, roman),
      startBar,
      durationBars,
    };
    startBar += durationBars;
    return chord;
  });

  return { chords, bars: startBar };
}

/** The reason every pattern style reports when a theme falls back. */
export function fallbackReasonsFor(
  settings: PatternSettings & { styleId: string },
  archetypeId: string | undefined,
  label: SectionLabel,
): string[] {
  return [
    `${settings.styleId}/${archetypeId}/${label}: no eligible distinct pattern for ${settings.mode}, ${settings.meter}, ${settings.complexity}/${settings.harmonicFreedom}`,
  ];
}

export interface MaterializePatternSectionRequest
  extends MaterializePatternChordsRequest {
  label: SectionLabel;
  archetypeId: string | undefined;
  /** The style recognises its own fallback patterns by id. */
  usedFallback: boolean;
}

/**
 * The section every pattern style emits: the materialized chords wrapped in
 * the shared theme envelope (`Тема <label>`, its role, the harmony settings)
 * and the generation result that names the fallback when one was used.
 */
export function materializePatternSection(
  request: MaterializePatternSectionRequest,
): GenerationResult<JamSection> {
  const {
    label,
    archetypeId,
    usedFallback,
    seed,
    namespace,
    settings,
  } = request;
  const { chords, bars } = materializePatternChords(request);

  return {
    value: {
      id: `section-${deriveSeed(seed, `${namespace}:id`)}`,
      label,
      displayName: `Тема ${label}`,
      role: sectionRole(label),
      bars,
      repeats: 1,
      locked: false,
      generationSeed: seed,
      harmonySettings: {
        key: settings.key,
        mode: settings.mode,
        complexity: settings.complexity,
        harmonicFreedom: settings.harmonicFreedom,
      },
      chords,
    },
    attempts: 1,
    usedFallback,
    fallbackReasons: usedFallback
      ? fallbackReasonsFor(settings, archetypeId, label)
      : [],
  };
}
