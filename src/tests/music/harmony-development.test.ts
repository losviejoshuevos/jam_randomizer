import { describe, expect, it } from "vitest";
import { parseSessionFile, serializeSessionFile } from "@/lib/sharing/session-file";
import { createJamPersistence } from "@/lib/persistence/local-storage";
import { CURRENT_SCHEMA_VERSION } from "@/lib/persistence/contracts";
import { limitSessionHarmonicSpice } from "@/lib/music/harmony/limit-session-spice";
import { STYLE_OPTIONS, resolveStyleProfile } from "@/data/styles";
import { generateSession, regenerateSessionSections } from "@/lib/music/generator";
import { generateWheelSession } from "@/lib/music/wheel/generate-wheel-session";
import { developPhrase, MAX_SECTION_CHORDS, type PhrasePlan } from "@/lib/music/structure/develop-phrase";
import { sectionSignature, structuralChord, structureEvidence } from "@/lib/music/analysis/harmony-structure";
import { encodeSessionPayload, decodeSessionPayload } from "@/lib/sharing/session-payload";
import { renderRomanChord } from "@/lib/music/rendering/render-roman-chord";
import type { GenerationSettings } from "@/lib/music/domain/types";

function settings(styleId: string): GenerationSettings {
  return { styleId, complexity:"advanced", harmonicFreedom:"adventurous", key:"C", mode:"major", meter:"4/4", bpm:100,
    timing:{sectionADurationSeconds:150,sectionBDurationSeconds:90,transitionWarningSeconds:10} };
}
const phrase: PhrasePlan = {roots:["I","IV","V","I"],durations:[2,2,2,2],functions:["tonic","predominant","dominant","tonic"]};

describe("structural harmony development",()=>{
  it("round-trips extended blues through file and persisted current/favorite sessions",()=>{
    const session=generateSession({seed:"extended-storage",settings:settings("blues"),styleProfile:resolveStyleProfile("blues","extended-storage","classic-12")}).value;
    expect(session.sections[0].chords.length).toBeGreaterThan(8);
    expect(parseSessionFile(serializeSessionFile(session))).toEqual(session);
    const values=new Map<string,string>();
    const persistence=createJamPersistence({getItem:key=>values.get(key)??null,setItem:(key,value)=>{values.set(key,value);},removeItem:key=>{values.delete(key);}});
    const state={schemaVersion:CURRENT_SCHEMA_VERSION,currentSession:session,recentSessions:[session],favoriteSessions:[session],latestSettings:settings("blues"),selectedTheme:"dark" as const};
    expect(persistence.save(state).ok).toBe(true);
    expect(persistence.load()).toEqual({ok:true,value:state});
  });
  it("does not keep half an approach when the spice budget cannot afford the pair",()=>{
    const profile=resolveStyleProfile("funk","atomic");
    const base=profile.chordVocabulary[0];
    const vocabulary=[
      {...base,roman:"I7",harmonicPool:"core" as const,harmonicFunction:"tonic" as const,tags:[],allowedModes:["major" as const],minimumComplexity:"easy" as const,allowedComplexities:undefined},
      {...base,roman:"ii7",harmonicPool:"nearby" as const,harmonicFunction:"predominant" as const,tags:[],allowedModes:["major" as const],minimumComplexity:"easy" as const,allowedComplexities:undefined},
      {...base,roman:"V7",harmonicPool:"nearby" as const,harmonicFunction:"dominant" as const,tags:[],allowedModes:["major" as const],minimumComplexity:"easy" as const,allowedComplexities:undefined},
    ];
    const section=generateSession({seed:"atomic",settings:settings("funk"),styleProfile:profile}).value.sections[0];
    const pair={...section,chords:vocabulary.slice(1).map((d,i)=>({...section.chords[0],id:`pair-${i}`,roman:d.roman,harmonicFunction:d.harmonicFunction,source:"generated" as const,startBar:i/2,durationBars:0.5}))};
    for(let i=0;i<20;i++) {
      const limited=limitSessionHarmonicSpice([pair],new Set([pair.label]),{...profile,chordVocabulary:vocabulary,maximumGeneratedNonCoreChords:1},`atomic-${i}`);
      expect(limited[0].chords.map(c=>c.roman)).toEqual(["I7","I7"]);
      const retained=limitSessionHarmonicSpice([pair],new Set([pair.label]),{...profile,chordVocabulary:vocabulary,maximumGeneratedNonCoreChords:2},`atomic-${i}`);
      expect(retained[0].chords.map(c=>c.roman)).toEqual(["ii7","V7"]);
    }
  });
  it("meets the genre-level contract on 200 fixed seeds without counting chord suffixes",()=>{
    for(const {id} of STYLE_OPTIONS) {
      let developed=0;
      for(let i=0;i<200;i++) {
        const seed=`harmony-audit-${i}`, profile=resolveStyleProfile(id,seed);
        const config={...settings(id),mode:profile.allowedModes[0].value,meter:profile.allowedMeters[0].value};
        const {value}=generateSession({seed,settings:config,styleProfile:profile});
        if(value.sections.some(s=>structureEvidence(s,id).length)) developed++;
        for(const s of value.sections) {
          expect(s.chords.length).toBeLessThanOrEqual(MAX_SECTION_CHORDS);
          expect(s.chords.reduce((n,c)=>n+c.durationBars,0)).toBe(s.bars);
          expect(s.chords.every(c=>c.renderedSymbol===renderRomanChord(c.roman,config.key,config.mode))).toBe(true);
        }
      }
      expect(developed, id).toBeGreaterThanOrEqual(180);
    }
  });
  it("fixes the three reported cases and preserves the fifth-bar blues landmark",()=>{
    for(let i=0;i<100;i++) {
      for(const [styleId,archetype] of [["blues","classic-12"],["rock","classic-modal"],["country","bakersfield"]]) {
        const seed=`regression-${i}`;
        const session=generateSession({seed,settings:settings(styleId),styleProfile:resolveStyleProfile(styleId,seed,archetype)}).value;
        expect(session.sections.some(s=>structureEvidence(s,styleId).length),`${styleId}:${seed}`).toBe(true);
        if(styleId==="country") expect(new Set(session.sections.flatMap(s=>s.chords.map(c=>structuralChord(c.roman).split(":")[0]))).size).toBeGreaterThan(2);
        if(styleId==="blues") for(const s of session.sections) {
          expect(s.bars).toBe(12);
          expect(s.chords.length).toBeGreaterThan(8);
          expect(s.chords.find(c=>c.startBar<=4 && c.startBar+c.durationBars>4)?.roman).toMatch(/^IV/);
        }
      }
    }
  });
  it("keeps a directed approach and its original arrival together",()=>{
    const config=settings("soul"),profile=resolveStyleProfile("soul","target");
    const result=developPhrase(phrase,config,profile,"B","target");
    const index=result.roots.indexOf("II7");
    expect(index).toBeGreaterThan(0);
    expect(result.roots[index+1]).toBe("V");
    expect(result.durations.reduce((a,b)=>a+b,0)).toBe(8);
    expect(result.device?.target).toBe("V");
  });
  it("preserves modal space without imposing ii–V, and leaves simple and coda forms alone",()=>{
    const config={...settings("jazz"),mode:"minor" as const};
    const profile=resolveStyleProfile("jazz","modal","modal-quartal");
    const modal:PhrasePlan={roots:["i7"],durations:[8],functions:["tonic"]};
    const result=developPhrase(modal,config,profile,"A","modal");
    expect(result.roots[0]).toBe("i7"); expect(result.roots.at(-1)).toBe("i7");
    expect(result.durations[0]).toBe(4);
    expect(result.roots.some(r=>/^(ii|V7|II7)/.test(r))).toBe(false);
    expect(developPhrase(modal,{...config,complexity:"easy"},profile,"A","modal")).toEqual(modal);
    expect(developPhrase(phrase,config,profile,"D","coda")).toEqual(phrase);
  });
  it("distinguishes bass and essential quality but not decorative suffixes",()=>{
    expect(structuralChord("I9")).toBe(structuralChord("I13"));
    expect(structuralChord("Imaj9")).not.toBe(structuralChord("I9"));
    expect(structuralChord("i7")).not.toBe(structuralChord("I7"));
    expect(structuralChord("I/@III")).not.toBe(structuralChord("I/@V"));
    const base=generateSession({seed:"evidence",settings:settings("country"),styleProfile:resolveStyleProfile("country","evidence")}).value.sections[0];
    const repeated={...base,bars:8,chords:Array.from({length:8},(_,i)=>({...base.chords[0],roman:i%2?"IV13":"I13",startBar:i,durationBars:1}))};
    expect(structureEvidence(repeated)).toEqual([]);
  });
  it("preserves locked sections but regenerates explicitly targeted manual sections",()=>{
    const config=settings("blues"), profile=resolveStyleProfile("blues","preserve","classic-12");
    const session=generateSession({seed:"preserve",settings:config,styleProfile:profile}).value;
    session.sections[0].locked=true;
    session.sections[1].chords[0].source="manual";
    const h=session.sections[0].harmonySettings;
    const nextB={...h,key:"F#" as const};
    const result=regenerateSessionSections({session,seed:"new",styleProfile:profile,sectionLabels:["A","B","C","D"],sectionSettings:{A:h,B:nextB,C:h,D:h}}).value;
    expect(result.sections[0]).toEqual(session.sections[0]);
    expect(result.sections[1]).not.toEqual(session.sections[1]);
    expect(result.sections[1].harmonySettings.key).toBe("F#");
    expect(result.sections[1].chords.every(chord=>chord.source==="generated")).toBe(true);
    expect(result.sections.map(s=>s.label)).toEqual(["A","B","C","D"]);
  });
  it("preserves an extended chord grid when generating new harmony",()=>{
    const config=settings("funk"), profile=resolveStyleProfile("funk","extended-grid");
    const session=generateSession({seed:"extended-grid",settings:config,styleProfile:profile}).value;
    const originalB=session.sections[1];
    const template=originalB.chords[0];
    originalB.bars=6;
    originalB.chords=Array.from({length:6},(_,index)=>({
      ...template,
      id:`manual-${index}`,
      source:"manual" as const,
      startBar:index,
      durationBars:1,
    }));
    const nextB={...originalB.harmonySettings,key:"F#" as const};
    const result=regenerateSessionSections({
      session,
      seed:"extended-grid-next",
      styleProfile:profile,
      sectionLabels:["B"],
      sectionSettings:{A:session.sections[0].harmonySettings,B:nextB,C:nextB,D:nextB},
    }).value;
    const regenerated=result.sections[1];
    expect(regenerated.chords).toHaveLength(6);
    expect(regenerated.bars).toBe(6);
    expect(regenerated.chords.map(chord=>[chord.startBar,chord.durationBars])).toEqual(
      originalB.chords.map(chord=>[chord.startBar,chord.durationBars]),
    );
    expect(regenerated.harmonySettings.key).toBe("F#");
    expect(regenerated.chords.every(chord=>chord.source==="generated")).toBe(true);
    const regeneratedAgain=regenerateSessionSections({
      session:result,
      seed:"extended-grid-again",
      styleProfile:profile,
      sectionLabels:["B"],
      sectionSettings:{A:session.sections[0].harmonySettings,B:{...nextB,key:"G"},C:nextB,D:nextB},
    }).value.sections[1];
    expect(regeneratedAgain.chords).toHaveLength(6);
    expect(regeneratedAgain.bars).toBe(6);
    expect(regeneratedAgain.harmonySettings.key).toBe("G");
  });
  it("round-trips a >8-event blues and is deterministic and transposition invariant",()=>{
    for(const {id} of STYLE_OPTIONS) {
      const config=settings(id), profile=resolveStyleProfile(id,"portable");
      const first=generateSession({seed:"portable",settings:config,styleProfile:profile}).value;
      const next=generateSession({seed:"portable",settings:config,styleProfile:profile}).value;
      expect(first.sections).toEqual(next.sections);
      expect(decodeSessionPayload(encodeSessionPayload(first))).toEqual(first);
      const shifted=generateSession({seed:"portable",settings:{...config,key:"F#"},styleProfile:profile}).value;
      expect(shifted.sections.map(sectionSignature)).toEqual(first.sections.map(sectionSignature));
    }
  });
  it("keeps waltz events on whole bars and compares duration in beats",()=>{
    const config={...settings("country"),meter:"3/4" as const};
    const profile=resolveStyleProfile("country","waltz","country-waltz");
    const section=generateSession({seed:"waltz",settings:config,styleProfile:profile}).value.sections[0];
    expect(section.chords.every(c=>Number.isInteger(c.durationBars))).toBe(true);
    expect(section.chords.reduce((n,c)=>n+c.durationBars*3,0)).toBe(section.bars*3);
  });
  it("keeps both upper wheel levels advanced",()=>{
    for(let i=0;i<30;i++) for(const difficulty of [5,6] as const) {
      const result=generateWheelSession({styleId:"country",difficulty,seed:`level-${i}`});
      expect(result.settings.complexity).toBe("advanced");
      expect(result.settings.harmonicFreedom).toBe(difficulty===5?"colorful":"adventurous");
    }
  });
});
