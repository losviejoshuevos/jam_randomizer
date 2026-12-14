"use client";

import { MAX_SECTION_CHORDS } from "@/lib/music/structure/develop-phrase";

import type { StyleProfile } from "@/lib/music/domain/style-profile";
import type {
  GenerationSettings,
  JamChord,
  JamSection,
  JamSession,
  SectionLabel,
} from "@/lib/music/domain/types";
import { getAvailableChordDefinitions } from "@/lib/music/harmony/availability";
import { renderRomanChord } from "@/lib/music/rendering/render-roman-chord";
import { formatRomanChord } from "@/lib/music/rendering/format-roman-chord";
import { formatChordDuration } from "@/lib/music/rendering/format-chord-duration";
import { groupChordsForDisplay } from "@/lib/music/rendering/group-chords-for-display";
import {
  canSetChordDuration,
  canSplitChord,
  formatComplexity,
  formatHarmonicFreedom,
} from "@/lib/editor/model";
import { ChordCombobox } from "@/components/editor/chord-combobox";

const SECTION_DESCRIPTIONS: Record<SectionLabel, string> = {
  A: "Основная тема",
  B: "Развитие",
  C: "Бридж",
  D: "Кода",
};

export function HarmonySectionCard({
  section,
  session,
  warningSeconds,
  settings,
  onChordChange,
  onDurationChange,
  onSplitChord,
  onMergePair,
  onAddChord,
  onRemoveChord,
  focused,
  onToggleFocus,
  styleProfile,
}: {
  section: JamSection;
  /** Half bars depend on the meter of the session, not on the draft in `settings`. */
  session: JamSession;
  warningSeconds: number;
  settings: GenerationSettings;
  onChordChange: (sectionId: string, chordId: string, symbol: string) => boolean;
  onDurationChange: (
    sectionId: string,
    chordId: string,
    durationBars: number,
  ) => void;
  onSplitChord: (sectionId: string, chordId: string) => void;
  onMergePair: (sectionId: string, firstId: string, secondId: string) => void;
  onAddChord: (sectionId: string) => void;
  onRemoveChord: (sectionId: string, chordId: string) => void;
  focused: boolean;
  onToggleFocus: (label: SectionLabel) => void;
  styleProfile: StyleProfile;
}) {
  const chordOptions = Array.from(
    new Map(
      [
        ...getAvailableChordDefinitions(styleProfile, settings),
        ...styleProfile.chordVocabulary.filter(({ roman }) =>
          section.chords.some((chord) => chord.roman === roman),
        ),
      ]
        .map((definition) => [definition.roman, definition]),
    ).values(),
  );
  const chordGroups = groupChordsForDisplay(section.chords);
  const hasHalfBarPair = chordGroups.some(({ chords }) => chords.length === 2);

  function renderChordEditor(
    chord: JamChord,
    index: number,
    partnerRoman?: string,
    halfBar = false,
  ) {
    const availableOptions = chordOptions.filter(
      ({ roman }) => roman === chord.roman || roman !== partnerRoman,
    );
    const splittable = canSplitChord(session, section.id, chord.id);

    return (
      <div
        className={`flex min-w-0 flex-col justify-center [container-type:inline-size] ${halfBar ? "p-4 text-center sm:p-5" : "overflow-hidden rounded-2xl border border-white/10 bg-[var(--surface)] p-5"}`}
        key={chord.id}
      >
        <div className="flex items-center justify-between text-xs text-[var(--muted)]">
          <span>{index + 1}</span>
          {halfBar ? (
            <span className="font-black uppercase tracking-[0.15em] text-[var(--accent)]">
              ½ такта
            </span>
          ) : (
            <span className="rounded-full bg-[var(--accent)]/10 px-3 py-1 text-sm font-bold text-[var(--accent)]">
              {formatChordDuration(chord.durationBars)}
            </span>
          )}
        </div>
        <p
          className={`mt-5 min-w-0 whitespace-nowrap font-black leading-none tracking-[-0.04em] ${
            chord.renderedSymbol.length > 5
              ? halfBar
                ? "text-[clamp(1rem,14cqw,2.5rem)]"
                : "text-[clamp(1rem,16cqw,3rem)]"
              : halfBar
                ? "text-[clamp(1.5rem,21cqw,3.25rem)]"
                : "text-[clamp(1.75rem,22cqw,3.75rem)]"
          }`}
        >
          {chord.renderedSymbol}
        </p>
        <p className="mt-3 text-sm font-semibold tracking-[0.12em] text-neutral-400">
          {formatRomanChord(chord.roman, settings.mode)}
        </p>
        <div className="mt-4 block text-left text-xs text-neutral-500">
          <p>Заменить аккорд</p>
          <ChordCombobox
            chordId={chord.id}
            key={`${chord.id}-${chord.renderedSymbol}`}
            label={`Аккорд ${section.label}${index + 1}`}
            mode={settings.mode}
            onCommit={(symbol) =>
              onChordChange(section.id, chord.id, symbol)
            }
            options={availableOptions.map((definition) => ({
              symbol: renderRomanChord(
                definition.roman,
                settings.key,
                settings.mode,
              ),
              roman: definition.roman,
            }))}
          />
        </div>
        <div className="mt-3">
          <label className="block text-left text-xs text-neutral-500">
            Длительность
            <select
              aria-label={`Длительность ${section.label}${index + 1}`}
              className="mt-1 w-full rounded-lg border border-white/10 bg-black/50 px-2 py-2 text-sm text-white"
              onChange={(event) =>
                onDurationChange(
                  section.id,
                  chord.id,
                  Number(event.target.value),
                )
              }
              value={chord.durationBars}
            >
              {canSetChordDuration(session, 0.5) ? (
                <option value="0.5">½ такта</option>
              ) : null}
              <option value="1">1 такт</option>
              <option value="2">2 такта</option>
              <option value="4">4 такта</option>
            </select>
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              aria-hidden={!splittable}
              className={`rounded-lg border border-white/15 px-2 py-2 text-xs font-bold text-white transition hover:border-[var(--accent)] hover:text-[var(--accent)] ${splittable ? "visible" : "invisible pointer-events-none"}`}
              disabled={section.chords.length >= MAX_SECTION_CHORDS || !splittable}
              onClick={() => onSplitChord(section.id, chord.id)}
              tabIndex={splittable ? 0 : -1}
              type="button"
            >
              Разбить
            </button>
            <button
              className="rounded-lg border border-red-400/25 px-2 py-2 text-xs font-bold text-red-200 transition hover:border-red-300 hover:bg-red-950/30 disabled:cursor-not-allowed disabled:border-white/5 disabled:text-neutral-700"
              disabled={section.chords.length <= 1}
              onClick={() => onRemoveChord(section.id, chord.id)}
              title={
                section.chords.length <= 1
                  ? "В теме должен остаться хотя бы один аккорд"
                  : "Удалить аккорд"
              }
              type="button"
            >
              Удалить
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section
      className={`jam-card flex min-h-[420px] flex-col rounded-3xl border p-6 transition sm:p-8 xl:p-10 ${focused ? "border-[var(--accent)] shadow-[0_0_32px_rgba(220,255,65,0.10)]" : "border-white/10"}`}
      data-testid={`harmony-card-${section.label.toLowerCase()}`}
    >
      <div className="harmony-card-header flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.28em] text-[var(--accent)]">
            {styleProfile.name} · Тема {section.label}
          </p>
          <p className="mt-2 text-sm text-neutral-500">
            {SECTION_DESCRIPTIONS[section.label]}
            {" · "}следующая тема появится за {warningSeconds} сек.
          </p>
          <p className="mt-2 text-sm font-semibold text-neutral-300">
            {section.harmonySettings.key}{" "}
            {section.harmonySettings.mode === "major" ? "мажор" : "минор"}
            {" · "}{formatComplexity(section.harmonySettings.complexity)}{" · "}
            {formatHarmonicFreedom(section.harmonySettings.harmonicFreedom)}
          </p>
        </div>
        <div className="harmony-card-actions flex items-center gap-2">
          <button
            className="rounded-full border border-white/15 px-4 py-2 text-sm font-bold text-white transition hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:border-white/5 disabled:text-neutral-600"
            disabled={section.chords.length >= MAX_SECTION_CHORDS}
            onClick={() => onAddChord(section.id)}
            title={
              section.chords.length >= MAX_SECTION_CHORDS
                ? `В теме уже максимум ${MAX_SECTION_CHORDS} аккорда`
                : "Добавить аккорд в конец темы"
            }
            type="button"
          >
            + Аккорд
          </button>
          <button
            aria-pressed={focused}
            className={`rounded-full border px-4 py-2 text-sm font-bold transition ${focused ? "border-[var(--accent)] bg-[var(--accent)] text-black" : "border-white/15 text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"}`}
            onClick={() => onToggleFocus(section.label)}
            type="button"
          >
            {focused ? "Настраивается" : "Настроить отдельно"}
          </button>
          <div className="rounded-full border border-white/15 px-4 py-2 text-sm text-[var(--muted)]">
            {formatChordDuration(section.bars)}
          </div>
        </div>
      </div>

      <div className={`my-auto grid gap-4 py-8 sm:grid-cols-2 ${hasHalfBarPair ? "2xl:grid-cols-3" : "2xl:grid-cols-4"}`}>
        {chordGroups.map((group) =>
          group.chords.length === 2 ? (
            <div
              className="min-w-0 overflow-hidden rounded-2xl border border-white/15 bg-[var(--surface)]"
              key={group.id}
            >
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <span className="text-xs font-bold uppercase tracking-[0.16em] text-neutral-500">
                  Один такт · две смены
                </span>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[var(--accent)]/10 px-3 py-1 text-sm font-black text-[var(--accent)]">
                    1 такт
                  </span>
                  <button
                    className="rounded-full border border-white/15 px-3 py-1 text-xs font-bold text-white hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    onClick={() =>
                      onMergePair(
                        section.id,
                        group.chords[0]!.id,
                        group.chords[1]!.id,
                      )
                    }
                    type="button"
                  >
                    Объединить
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 divide-x divide-white/10">
                {renderChordEditor(
                  group.chords[0]!,
                  group.startIndex,
                  group.chords[1]?.roman,
                  true,
                )}
                {renderChordEditor(
                  group.chords[1]!,
                  group.startIndex + 1,
                  group.chords[0]?.roman,
                  true,
                )}
              </div>
            </div>
          ) : (
            renderChordEditor(group.chords[0]!, group.startIndex)
          ),
        )}
      </div>
    </section>
  );
}
