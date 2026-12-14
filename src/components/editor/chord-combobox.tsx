"use client";

import { useState } from "react";
import type { Mode } from "@/lib/music/domain/types";
import { formatRomanChord } from "@/lib/music/rendering/format-roman-chord";

const JAZZ_CHORD_INPUT_SUGGESTIONS = [
  ["", "мажорное трезвучие"],
  ["m", "минорное трезвучие"],
  ["min", "минор — альтернативная запись"],
  ["-", "минор — джазовая запись"],
  ["6", "мажорный секстаккорд"],
  ["6/9", "секстаккорд с ноной"],
  ["7", "доминантсептаккорд"],
  ["maj7", "большой мажорный септаккорд"],
  ["M7", "maj7 — альтернативная запись"],
  ["Δ7", "maj7 — джазовая запись"],
  ["m7", "минорный септаккорд"],
  ["min7", "m7 — альтернативная запись"],
  ["-7", "m7 — джазовая запись"],
  ["9", "доминантовый нонаккорд"],
  ["maj9", "большой мажорный нонаккорд"],
  ["m9", "минорный нонаккорд"],
  ["11", "ундецимаккорд"],
  ["m11", "минорный ундецимаккорд"],
  ["13", "терцдецимаккорд"],
  ["m13", "минорный терцдецимаккорд"],
  ["sus2", "аккорд с задержанной второй"],
  ["sus4", "аккорд с задержанной четвёртой"],
  ["add9", "трезвучие с добавленной ноной"],
  ["7b9", "доминанта с пониженной ноной"],
  ["7#9", "доминанта с повышенной ноной"],
  ["13sus4", "терцдецимаккорд sus4"],
  ["m7b5", "полууменьшённый септаккорд"],
  ["ø7", "m7b5 — джазовая запись"],
  ["dim", "уменьшённое трезвучие"],
  ["dim7", "уменьшённый септаккорд"],
  ["°7", "dim7 — джазовая запись"],
  ["aug", "увеличенное трезвучие"],
  ["+", "aug — джазовая запись"],
] as const;

export function ChordCombobox({
  chordId,
  label,
  mode,
  options,
  onCommit,
}: {
  chordId: string;
  label: string;
  mode: Mode;
  options: { symbol: string; roman: string }[];
  onCommit: (symbol: string) => boolean;
}) {
  const [draft, setDraft] = useState("");
  const listId = `chord-options-${chordId}`;
  const rootMatch = /^([A-Ga-g])([#b♯♭]?)/.exec(draft.trim());
  const inputRoot = rootMatch
    ? `${rootMatch[1].toUpperCase()}${rootMatch[2] ?? ""}`
    : null;
  const suggestions = Array.from(
    new Map(
      [
        ...options.map(({ symbol, roman }) => ({
          symbol,
          description: formatRomanChord(roman, mode),
        })),
        ...(inputRoot
          ? JAZZ_CHORD_INPUT_SUGGESTIONS.map(([suffix, description]) => ({
              symbol: `${inputRoot}${suffix}`,
              description,
            }))
          : []),
      ].map((suggestion) => [suggestion.symbol, suggestion]),
    ).values(),
  );

  function commit(): boolean {
    const normalized = draft.trim();
    if (normalized === "") return false;
    // A rejected symbol stays in the input so it can be corrected in place.
    if (!onCommit(normalized)) return false;
    setDraft("");
    return true;
  }

  return (
    <div className="mt-1 flex min-w-0 gap-2">
      <input
        aria-label={label}
        autoComplete="off"
        className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/50 px-2 py-2 text-sm text-white outline-none transition focus:border-[var(--accent)]"
        list={listId}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (commit()) event.currentTarget.blur();
        }}
        placeholder="Новый аккорд"
        value={draft}
      />
      <datalist id={listId}>
        {suggestions.map(({ symbol, description }) => (
          <option key={`${description}-${symbol}`} value={symbol}>
            {description}
          </option>
        ))}
      </datalist>
      <button
        aria-label={`Применить ${label.toLowerCase()}`}
        className="shrink-0 rounded-lg border border-white/15 px-3 py-2 text-xs font-black text-white transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
        disabled={draft.trim() === ""}
        onClick={commit}
        type="button"
      >
        OK
      </button>
    </div>
  );
}
