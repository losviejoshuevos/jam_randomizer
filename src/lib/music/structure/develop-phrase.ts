import type { GenerationSettings, HarmonicFunction, SectionLabel } from "../domain/types";
import type { StyleProfile } from "../domain/style-profile";
import { createSeededRandom, deriveSeed } from "../random";

export const MAX_SECTION_CHORDS = 24;
export interface PhrasePlan {
  roots: string[];
  durations: number[];
  functions: HarmonicFunction[];
}
export interface DevelopmentDevice {
  kind: "target-approach" | "varied-answer" | "vamp-return" | "jazz-blues";
  level: "medium" | "advanced";
  styleId: string;
  archetypeId?: string;
  role: SectionLabel;
  meter: GenerationSettings["meter"];
  mode: GenerationSettings["mode"];
  target?: string;
}
export interface DevelopedPhrase extends PhrasePlan {
  device?: DevelopmentDevice;
}

const rootOf = (roman: string) => /^([b#]?[ivIV]+)/.exec(roman)?.[1] ?? roman;
const total = (durations: number[]) => durations.reduce((a,b)=>a+b,0);

/** A bounded phrase operation, selected before final chord coloring/materialization.
 * Source principles: Real Book reading notes; genre constraints in docs/*-style-research.
 * These are original short phrase models, not imported standard charts.
 */
export function developPhrase(
  phrase: PhrasePlan,
  settings: GenerationSettings,
  profile: StyleProfile,
  label: SectionLabel,
  seed: string,
): DevelopedPhrase {
  if (settings.complexity === "easy" || label === "D" || label === "C") return phrase;
  const random = createSeededRandom(deriveSeed(seed, "phrase-development"));
  const advanced = settings.complexity === "advanced";
  // Medium changes are restrained; spacious groove families keep their original A.
  if (!advanced && (label !== "B" || ["reggae", "funk"].includes(settings.styleId) || random.next() < 0.5)) return phrase;
  const minor = settings.mode === "minor";
  const tonic = minor ? "i" : "I";
  const subdominant = minor ? "iv" : "IV";
  const bars = total(phrase.durations);
  const device = (kind: DevelopmentDevice["kind"], target?: string): DevelopmentDevice => ({
    kind, level: settings.complexity as "medium" | "advanced", styleId: settings.styleId,
    archetypeId: profile.archetypeId, role: label, meter: settings.meter, mode: settings.mode, target,
  });
  const finish = (roots: string[], durations: number[], functions: HarmonicFunction[], operation: DevelopmentDevice): DevelopedPhrase => {
    // Every event must keep at least half a bar and sit on a bar half, or the
    // stage cannot show it and the editor cannot set it.
    if (roots.length > MAX_SECTION_CHORDS || roots.length !== durations.length
      || roots.length !== functions.length
      || durations.some(d=>!Number.isFinite(d) || d<0.5 || !Number.isInteger(d*2))
      || (settings.meter === "3/4" && durations.some(d=>!Number.isInteger(d)))) return phrase;
    return { roots, durations, functions, device: operation };
  };

  if (settings.styleId === "blues" && profile.archetypeId !== "one-chord-boogie") {
    // Keep each archetype's 8/12/16-bar frame and its IV landmark.
    if (advanced && bars === 12 && settings.meter === "4/4"
      && settings.harmonicFreedom === "adventurous"
      && ["classic-12", "slow-blues"].includes(profile.archetypeId ?? "classic-12")) {
      const roots = minor
        ? ["i7","iv7","i7","ii7b5","V7","iv7","i7","bVI7","V7","i7","ii7b5","V7"]
        : ["I7","IV7","I7","v7","I7","IV7","#IVdim7","I7","VI7","ii7","V7","I7","VI7","ii7","V7"];
      const durations = minor ? [1,1,1,0.5,0.5,2,2,1,1,1,0.5,0.5]
        : [1,1,1,0.5,0.5,1,1,1,1,1,1,0.5,0.5,0.5,0.5];
      // In minor the bar-4 ii–V points to i; IV remains the bar-5 landmark.
      if (minor) { roots[3]="v7b5"; roots[4]="I7"; }
      return finish(roots,durations,roots.map(r=>rootOf(r).toUpperCase()==="I"?"tonic":rootOf(r).toUpperCase()==="IV"?"predominant":"color"),device("jazz-blues",subdominant));
    }
    // A diatonic turnaround replaces V–IV with ii–V, leaving tonic/IV anchors intact.
    const roots = [...phrase.roots], functions = [...phrase.functions];
    const index = roots.findIndex((r,i)=>i>0 && rootOf(r)==="V" && /^(IV|iv)$/.test(rootOf(roots[i+1]??"")));
    if(index>=0) {
      roots[index]=minor?"ii7b5":"ii7"; roots[index+1]="V7";
      functions[index]="predominant"; functions[index+1]="dominant";
      return finish(roots,[...phrase.durations],functions,device("target-approach",tonic));
    }
    // Already altered/quick-change frames get a short ii–V preparation before the last tonic.
    const arrival=roots.findLastIndex((r,i)=>i>0 && /^(I|i)$/.test(rootOf(r)) && phrase.durations[i-1]>=2);
    if(arrival>0) {
      const durations=[...phrase.durations];
      const unit=settings.meter==="4/4"?0.5:1;
      if(durations[arrival-1]>=unit*3) {
        durations[arrival-1]-=unit*2;
        roots.splice(arrival,0,minor?"ii7b5":"ii7","V7");
        durations.splice(arrival,0,unit,unit);
        functions.splice(arrival,0,"predominant","dominant");
        return finish(roots,durations,functions,device("target-approach",tonic));
      }
    }
    return phrase;
  }

  const modal = settings.styleId === "rock" || settings.styleId === "reggae" || settings.styleId === "funk"
    || profile.archetypeId === "one-chord-boogie"
    || ["modal-quartal", "fusion-open", "hip-hop-soul"].includes(profile.archetypeId ?? "");
  const unique = new Set(phrase.roots.map(rootOf));
  if (unique.size <= 2 && advanced && settings.styleId === "country") {
    const span=Math.max(8,bars);
    return finish([tonic,subdominant,minor?"bVI":"vi","V",tonic],
      [span-4,1,1,1,1],["tonic","predominant","tonic","dominant","tonic"],device("varied-answer",tonic));
  }
  if (unique.size <= 2 && advanced) {
    // Hold the original field; a short answer leads back to it. No forced V–I in modal music.
    const anchor = phrase.roots[0];
    const departure = phrase.roots.find(r=>rootOf(r)!==rootOf(anchor)) ?? (rootOf(anchor)===tonic?subdominant:tonic);
    const hold = bars / 2;
    return finish([anchor,departure,anchor],[hold,bars/4,bars/4],
      [phrase.functions[0], "color", phrase.functions[0]],device("vamp-return",anchor));
  }

  if (!modal && settings.harmonicFreedom !== "strict") {
    // Insert a preparation inside the preceding held chord, never displace the target.
    const targets: Record<string,string> = { V:"II7", vi:"III7", ii:"VI7", iv:"I7" };
    const targetIndex = phrase.roots.findIndex((r,i)=>i>0 && targets[rootOf(r)] && phrase.durations[i-1]>=2);
    if(targetIndex>0) {
      const roots=[...phrase.roots], durations=[...phrase.durations], functions=[...phrase.functions];
      const approach=targets[rootOf(roots[targetIndex])];
      durations[targetIndex-1]-=1;
      roots.splice(targetIndex,0,approach); durations.splice(targetIndex,0,1); functions.splice(targetIndex,0,"dominant");
      return finish(roots,durations,functions,device("target-approach",phrase.roots[targetIndex]));
    }
  }
  if (!advanced) return phrase;

  // Reuse the established motif, changing just the answer and its pacing.
  // Long forms retain their length; short forms become an eight-bar question/answer.
  const roots=[...phrase.roots,...phrase.roots];
  const durations=[...phrase.durations,...phrase.durations];
  const functions=[...phrase.functions,...phrase.functions];
  const answerStart=phrase.roots.length;
  const directed = (r: string) => /^(?:II|III|VI|VII|V)(?:7|9|13)/.test(r) || r.includes("/V");
  const candidates = Array.from({length: phrase.roots.length-1},(_,i)=>roots.length-2-i)
    .filter(i=>i>=answerStart && !directed(roots[i-1] ?? "") && !directed(roots[i]));
  const index=candidates[0];
  if(index===undefined) return phrase;
  const options = minor ? ["iv","bVI","bVII","bIII"]
    : settings.styleId === "rock" && settings.harmonicFreedom!=="strict" ? ["bVII","IV","vi","ii"] : ["vi","ii","IV","iii"];
  const replacement=options.find(r=>rootOf(roots[index]).toUpperCase()!==r.toUpperCase() && rootOf(roots[index-1]??"").toUpperCase()!==r.toUpperCase() && rootOf(roots[index+1]??"").toUpperCase()!==r.toUpperCase()) ?? subdominant;
  roots[index]=replacement;
  functions[index]=["vi","iii","bIII"].includes(replacement)?"tonic":"predominant";
  // A longer arrival and a shorter approach create an answer, not only a root permutation.
  if (durations[index]>=2) { durations[index]-=1; durations[index+1]+=1; }
  if(bars>=8 && settings.meter==="4/4") for(let i=0;i<durations.length;i++) durations[i]/=2;
  if (answerStart < 2) return phrase;
  return finish(roots,durations,functions,device("varied-answer",roots.at(-1)));
}
