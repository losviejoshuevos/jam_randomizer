import type { JamChord, Meter } from "../domain/types";

export function formatStageDuration(durationBars: number): string {
  if (durationBars === 0.5) return "x½";
  return `x${durationBars}`;
}

export function beatsPerBar(meter: Meter): number {
  return Number.parseInt(meter.split("/")[0] ?? "4", 10);
}

export function nextBeatIndex(currentBeat: number, meter: Meter): number {
  return (currentBeat + 1) % beatsPerBar(meter);
}

export function nextSquareBeatIndex(
  currentBeat: number,
  meter: Meter,
  sectionBars: number,
): number {
  const squareBeats = Math.max(1, sectionBars * beatsPerBar(meter));
  return (currentBeat + 1) % squareBeats;
}

export function barDurationMilliseconds(bpm: number, meter: Meter): number {
  return (60_000 / bpm) * beatsPerBar(meter);
}

/**
 * The host restarts its square count at a theme handoff while the beat grid
 * runs on. Followers keep the older anchor for the beats and count the square
 * from this later one, or every longer theme would start half-way.
 */
export interface SquareAnchor {
  anchorAtMs: number;
  squareBeat: number;
}

export function synchronizedBeatPosition(options: {
  serverNowMs: number;
  anchorAtMs: number;
  beatMilliseconds: number;
  anchorBeatIndex: number;
  anchorSquareBeat: number;
  meter: Meter;
  squareBeats: number;
  squareAnchor?: SquareAnchor | null;
}) {
  const elapsed = Math.max(0, options.serverNowMs - options.anchorAtMs);
  const elapsedBeats = Math.floor(elapsed / options.beatMilliseconds);
  const squareElapsed = options.squareAnchor
    ? Math.max(0, options.serverNowMs - options.squareAnchor.anchorAtMs)
    : elapsed;
  const squareElapsedBeats = Math.floor(
    squareElapsed / options.beatMilliseconds,
  );
  return {
    beatIndex:
      (options.anchorBeatIndex + elapsedBeats) % beatsPerBar(options.meter),
    squareBeat:
      ((options.squareAnchor
        ? options.squareAnchor.squareBeat
        : options.anchorSquareBeat) +
        squareElapsedBeats) %
      Math.max(1, options.squareBeats),
    millisecondsUntilNextBeat: Math.max(
      16,
      options.beatMilliseconds - (elapsed % options.beatMilliseconds),
    ),
  };
}

/**
 * Clicks are scheduled this far ahead of the audio clock. A hidden tab limits
 * timers to about once a second, so a shorter lead drops beats in the background.
 */
export const AUDIO_LOOKAHEAD_SECONDS = 1.2;

/**
 * A full-screen flash on every beat stays below three flashes per second
 * (the photosensitivity safety limit) only while the beat is long enough.
 * Faster tempos flash on the downbeat alone.
 */
export function screenFlashOnEveryBeat(bpm: number): boolean {
  return 60_000 / bpm >= 350;
}

export function synchronizedRemainingSeconds(options: {
  remainingAtAnchor: number;
  anchorAtMs: number;
  serverNowMs: number;
}): number {
  const elapsedSeconds = Math.max(
    0,
    (options.serverNowMs - options.anchorAtMs) / 1_000,
  );
  return Math.max(0, options.remainingAtAnchor - elapsedSeconds);
}

export function shouldShowNextSectionPreview(options: {
  running: boolean;
  hasNextSection: boolean;
  transitionQueued: boolean;
  remainingSeconds: number;
  warningSeconds: number;
}): boolean {
  return (
    options.running &&
    options.hasNextSection &&
    (options.transitionQueued ||
      options.remainingSeconds <= options.warningSeconds)
  );
}

export function chordIdAtBeat(
  chords: readonly JamChord[],
  beatWithinSquare: number,
  meter: Meter,
  sectionBars: number,
): string | null {
  const beatCount = beatsPerBar(meter);
  const totalBeats = Math.max(1, sectionBars * beatCount);
  const normalizedBeat =
    ((beatWithinSquare % totalBeats) + totalBeats) % totalBeats;
  const positionBars = normalizedBeat / beatCount;

  return (
    chords.find(
      ({ startBar, durationBars }) =>
        positionBars >= startBar && positionBars < startBar + durationBars,
    )?.id ?? null
  );
}
