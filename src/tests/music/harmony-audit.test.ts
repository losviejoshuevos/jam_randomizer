import { it, expect } from "vitest";
import { writeFileSync } from "node:fs";
import { resolveStyleProfile, STYLE_OPTIONS, ROCK_ARCHETYPES, BLUES_ARCHETYPES, SOUL_ARCHETYPES, JAZZ_ARCHETYPES, NEO_SOUL_ARCHETYPES, REGGAE_ARCHETYPES, DISCO_ARCHETYPES, COUNTRY_ARCHETYPES } from "@/data/styles";
import { generateSession, regenerateSessionSections } from "@/lib/music/generator";
import { generateWheelSession } from "@/lib/music/wheel/generate-wheel-session";
import { sectionSignature, structureEvidence } from "@/lib/music/analysis/harmony-structure";
import type { Complexity, HarmonicFreedom, GenerationSettings } from "@/lib/music/domain/types";

const archetypes: Record<string, { id: string }[]> = { funk: [{ id: "generic" }], rock: ROCK_ARCHETYPES, blues: BLUES_ARCHETYPES, soul: SOUL_ARCHETYPES, jazz: JAZZ_ARCHETYPES, "neo-soul": NEO_SOUL_ARCHETYPES, reggae: REGGAE_ARCHETYPES, disco: DISCO_ARCHETYPES, country: COUNTRY_ARCHETYPES };
export function auditSettings(styleId: string, complexity: Complexity, harmonicFreedom: HarmonicFreedom): GenerationSettings {
  return { styleId, complexity, harmonicFreedom, key: "C", mode: "major", meter: "4/4", bpm: 100, timing: { sectionADurationSeconds: 150, sectionBDurationSeconds: 90, transitionWarningSeconds: 10 } };
}
it.skipIf(!process.env.HARMONY_AUDIT)("writes a reproducible harmony audit", () => {
  const summary = [];
  const examples = [];
  const matrix = [];
  for (const { id } of STYLE_OPTIONS) {
    for (const [complexity, freedom] of [["easy", "strict"], ["medium", "colorful"], ["advanced", "adventurous"]] as const) {
      let developed = 0, fallback = 0, events = 0;
      const failures: string[] = [];
      for (let i = 0; i < 200; i++) {
        const seed = `harmony-audit-${i}`;
        const profile = resolveStyleProfile(id, seed);
        const settings = auditSettings(id, complexity, freedom);
        settings.mode = profile.allowedModes[0].value;
        settings.meter = profile.allowedMeters[0].value;
        const result = generateSession({ seed, settings, styleProfile: profile });
        const evidence = result.value.sections.flatMap(s=>structureEvidence(s,id));
        developed += Number(evidence.length > 0);
        if (!evidence.length) failures.push(`${seed}:${profile.archetypeId ?? "generic"}`);
        fallback += Number(result.usedFallback);
        events += result.value.sections.reduce((n,s) => n + s.chords.length, 0);
        if (i === 0) examples.push({ style: id, seed, archetype: profile.archetypeId, settings, sections: result.value.sections.map(s => ({ label: s.label, bars: s.bars, signature: sectionSignature(s), chords: s.chords.map(c => `${c.renderedSymbol}:${c.durationBars}`), evidence: structureEvidence(s,id) })) });
      }
      summary.push({ style: id, complexity, developed, total: 200, fallback, meanEvents: events / 400, failures });
    }
    for (const archetype of archetypes[id]) {
      const profile = resolveStyleProfile(id, "matrix", archetype.id);
      for (const complexity of ["easy", "medium", "advanced"] as const) for (const freedom of ["strict", "colorful", "adventurous"] as const) {
        let fallback = 0, invalid = 0, developed = 0, count = 0;
        const fallbackReasons = new Set<string>();
        for (const { value: mode } of profile.allowedModes) for (const { value: meter } of profile.allowedMeters) for (let i=0;i<20;i++) {
          const seed = `matrix-${i}`;
          const settings = { ...auditSettings(id, complexity, freedom), mode, meter };
          const base = generateSession({ seed, settings, styleProfile: profile });
          const h = { key: settings.key, mode, complexity, harmonicFreedom: freedom };
          const result = regenerateSessionSections({ session: base.value, seed, styleProfile: profile, sectionLabels: ["C", "D"], sectionSettings: { A:h,B:h,C:h,D:h } });
          fallback += Number(base.usedFallback || result.usedFallback);
          for(const reason of [...(base.fallbackReasons ?? []),...(result.fallbackReasons ?? [])]) fallbackReasons.add(reason);
          developed += Number(result.value.sections.some(s => structureEvidence(s,id).length));
          count++;
          for (const s of result.value.sections) {
            let end=0;
            for (const c of s.chords) { if(c.startBar!==end || !(c.durationBars>0) || (meter==="3/4"&&!Number.isInteger(c.durationBars))) invalid++; end += c.durationBars; }
            if(end!==s.bars || s.chords.length>24 || !s.chords.length) invalid++;
          }
        }
        matrix.push({ style:id, archetype:archetype.id, complexity, freedom, count, fallback, invalid, developed, fallbackReasons:[...fallbackReasons] });
      }
    }
  }
  const wheel = STYLE_OPTIONS.flatMap(({id}) => ([1,2,3,4,5,6] as const).map(difficulty => {
    const result = generateWheelSession({ styleId:id, difficulty, seed:"wheel-audit" });
    return {style:id,difficulty,complexity:result.settings.complexity,freedom:result.settings.harmonicFreedom,sections:result.session.sections.map(sectionSignature)};
  }));
  writeFileSync(`docs/harmony-audit-${process.env.HARMONY_AUDIT}.json`,JSON.stringify({summary,matrix,examples,wheel},null,2)+"\n");
  expect(matrix.every(m=>m.invalid===0)).toBe(true);
}, 120000);
