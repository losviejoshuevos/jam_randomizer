import type { JamSection } from "../domain/types";

/** Preserve essential quality and bass, but ignore decorative extensions. */
export function structuralChord(roman: string): string {
  const normalized = roman.replace(/^V(?:7|13)\/V$/, "II7");
  const match = /^([b#]?[ivIV]+)(.*?)(\/@.*)?$/.exec(normalized);
  if (!match) return normalized;
  const [, root, suffix, bass = ""] = match;
  const quality = suffix.includes("dim") ? "dim"
    : suffix.includes("b5") && root === root.toLowerCase() ? "half-diminished"
    : suffix.includes("aug") ? "aug"
    : suffix.includes("sus") ? "sus"
    : suffix === "5" ? "power"
    : root === root.toLowerCase() ? (suffix.includes("maj") ? "minor-major" : "minor")
    : /^(7|9|11|13)/.test(suffix) ? "dominant" : "major";
  return `${root.toUpperCase()}:${quality}${bass}`;
}

export function sectionSignature(section: JamSection): string {
  return section.chords.map(c => `${structuralChord(c.roman)}@${c.startBar}:${c.durationBars}`).join("|");
}

export function structureEvidence(section: JamSection, styleId?: string): string[] {
  const chords = section.chords;
  const roots = chords.map(c => structuralChord(c.roman).split(":")[0]);
  const distinct = new Set(roots);
  const evidence: string[] = [];
  const essential = chords.map(c=>structuralChord(c.roman));
  for(let i=0;i<chords.length-1;i++) {
    const from=essential[i], to=essential[i+1];
    if ((from.startsWith("II:dominant") && to.startsWith("V:"))
      || (from.startsWith("III:dominant") && to.startsWith("VI:minor"))
      || (from.startsWith("VI:dominant") && to.startsWith("II:minor"))
      || (from.startsWith("I:dominant") && to.startsWith("IV:minor"))) evidence.push("targeted-tonicization");
    if(styleId==="blues" && (from.startsWith("II:minor") || from.startsWith("II:half-diminished")) && to.startsWith("V:dominant")
      && roots.slice(i+2).includes("I")) evidence.push("blues-cadence-variation");
  }
  // Root movement beyond the three-chord frame, with enough phrase context.
  if (distinct.size >= 4 && chords.length >= 5) evidence.push("expanded-root-path");
  if (chords.some(c => c.roman.includes("/@")) && distinct.size >= 2) evidence.push("bass-line");
  // A held field, departure, and return: a real phrase, not a repeated two-state loop.
  if (chords.length >= 3 && roots[0] === roots.at(-1)
    && roots.some(r => r !== roots[0])
    && chords[0].durationBars >= section.bars / 2
    && chords.at(-1)!.durationBars >= 1) evidence.push("vamp-departure-return");
  if (distinct.size >= 4 && chords.length >= 5
    && new Set(chords.map(c => c.durationBars)).size >= 2
    && chords.some(c => c.durationBars >= 2)) evidence.push("phrase-pacing");
  // A -> A': same opening, different ending. Exact duplication does not qualify.
  for (let i = 2; i < chords.length - 1; i++) {
    if (roots[i] !== roots[0] || roots[i + 1] !== roots[1]) continue;
    const left = roots.slice(0, i), right = roots.slice(i);
    if (left.length === right.length && left.some((r, j) => r !== right[j])
      && distinct.size >= 3) evidence.push("varied-answer");
  }
  return [...new Set(evidence)];
}
