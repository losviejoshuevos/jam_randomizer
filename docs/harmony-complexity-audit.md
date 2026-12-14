# Аудит развития гармонии

Доработаны все девять жанров. На максимальном уровне структурное развитие обнаружено в 193/200 карточек фанка и 200/200 остальных жанров. В матрице 37 080 комбинаций ошибок длительностей, размеров и лимитов нет. Прошли 197 тестов, сборка и ESLint. Ниже — методика, ограничения и воспроизводимые примеры до/после для игры.

2026-09-25. Local implementation of the approved beta-feedback plan.

## Method

Same 200 seeds per style and level: easy/strict, medium/colorful, advanced/adventurous. Signatures preserve roots, essential quality, bass, positions and durations; transposition and decorative 9/13 changes do not count. Evidence includes directed approaches, varied answers, departure/return and harmonic pacing. This is a structural check, not an artistic quality score.

The baseline uses pre-change HEAD generator files with the same current analyzer. JSON files retain settings, examples, failures and the full archetype matrix.

## Advanced/adventurous results

| Style | Before / 200 | After / 200 | Reported fallback after |
|---|---:|---:|---:|
| funk | 5 | 193 | 0 |
| rock | 16 | 200 | 62 |
| blues | 48 | 200 | 0 |
| soul | 0 | 200 | 24 |
| jazz | 169 | 200 | 0 |
| neo-soul | 30 | 200 | 0 |
| reggae | 0 | 200 | 0 |
| disco | 0 | 200 | 0 |
| country | 34 | 200 | 0 |

Matrix: 37080 seed/settings combinations; 0 duration, meter or event-limit violations. Every archetype reaches 90% for advanced/adventurous. Wheel: 54 style/level combinations.

Fallback flags now report missing eligible patterns by role/mode; a safe genre pattern is developed instead. Baseline zero does not mean substitution never occurred: it was previously silent. See matrix.fallbackReasons for explanations.

Seven funk cards have no detected structural development after the spice limiter. These remain groove-compatible results; the contract is a 90% threshold, not a 100% guarantee. Seeds: harmony-audit-4:generic, harmony-audit-8:generic, harmony-audit-20:generic, harmony-audit-24:generic, harmony-audit-52:generic, harmony-audit-87:generic, harmony-audit-112:generic.

## Implementation and source principles

- Real Book: repetition with variation, contrast and return adapted into original A/A-prime phrases and held-center departures. No complete standard charts were copied.
- Quick Jazz Theory and Jazz Handbook: target-directed approaches, linked ii-V and turnarounds; developed 12-bar blues retains IV at bar five.
- Comping reference: preserve ensemble space and long anchors in funk, reggae and modal forms.
- Rock varies the answer while retaining its center; country develops a departure/return phrase; soul, jazz and neo-soul use directed approaches; disco keeps its groove while developing the phrase.
- Complexity controls structure separately from key/color. Maximum section length is 24 events. Both upper wheel levels select advanced. Bulk regeneration preserves manual and locked sections.
- The spice limiter retains/replaces linked non-core pairs atomically. Extended stage grids scroll internally and follow the active chord.

## Reproducible playing examples

All examples: C, 100 BPM, seed harmony-audit-0. Mode/meter shown per row. Chord:duration is measured in bars. Compare the same seed and level before/after.

### funk

- easy, Before (major, 4/4): A = F:4 | F:4; B = G:4 | C:4
- easy, After (major, 4/4): A = F:4 | F:4; B = G:4 | C:4
- medium, Before (major, 4/4): A = F9:4 | C9:4; B = G7:4 | Cmaj7:4
- medium, After (major, 4/4): A = F9:4 | C9:4; B = G7:4 | Cmaj7:4
- advanced, Before (major, 4/4): A = Fmaj7:2 | Fmaj9:2 | Cmaj9:2 | Fmaj7:2; B = Dm11:2 | Cmaj7:2
- advanced, After (major, 4/4): A = Fmaj7:2 | Fmaj9:2 | Cmaj9:2 | Fmaj7:2; B = Dm11:2 | C9:1 | Dm11:1

### rock

- easy, Before (major, 4/4): A = C5:2 | Bb5:2; B = C5:1 | Bb:1 | F5:2
- easy, After (major, 4/4): A = C5:2 | Bb5:2; B = C5:1 | Bb:1 | F5:2
- medium, Before (major, 4/4): A = Csus2:2 | Bb:2; B = C:1 | Bbsus2:1 | F:2
- medium, After (major, 4/4): A = Csus2:2 | Bb:2; B = C:1 | Bbsus2:1 | F:2
- advanced, Before (major, 4/4): A = Csus2:2 | Bbsus2:2; B = C:1 | Bbsus2:1 | Fsus4:2
- advanced, After (major, 4/4): A = Csus2:2 | Bbsus2:1 | C:1; B = C:1 | Bbsus2:1 | Fsus4:2 | Csus2:1 | Asus4:1 | F:2

### blues

- easy, Before (major, 4/4): A = C7:4 | F7:2 | C7:2 | G7:1 | F7:1 | C7:1 | G7:1; B = C7:4 | F7:2 | C7:2 | G7:1 | F7:1 | C7:1 | G7:1
- easy, After (major, 4/4): A = C7:4 | F7:2 | C7:2 | G7:1 | F7:1 | C7:1 | G7:1; B = C7:4 | F7:2 | C7:2 | G7:1 | F7:1 | C7:1 | G7:1
- medium, Before (major, 4/4): A = C6:4 | F7:2 | C9:2 | G9:1 | F7:1 | C7:1 | G7sus4:1; B = C6:4 | F9:2 | C7:2 | Ab7:1 | G9:1 | C9:1 | G7sus4:1
- medium, After (major, 4/4): A = C6:4 | F7:2 | C9:2 | G9:1 | F7:1 | C7:1 | G7sus4:1; B = C6:4 | F9:1 | Dm7:0.5 | G7:0.5 | C7:2 | Ab7:1 | G9:1 | C9:1 | G7sus4:1
- advanced, Before (major, 4/4): A = C6:4 | F9:2 | C13:2 | G13:1 | F9:1 | C9:1 | G9sus4:1; B = C6:4 | F13:2 | C7:2 | Ab7:1 | G7#9:1 | C13:1 | G9sus4:1
- advanced, After (major, 4/4): A = C6:4 | F9:2 | C13:2 | Dm7:1 | G7:1 | C9:1 | G9:1; B = C6:4 | F13:1 | F#dim7:1 | C7:2 | Dm7:1 | G7:1 | C13:1 | G13:1

### soul

- easy, Before (major, 4/4): A = C:2 | F:2; B = C:1 | Dm:1 | F:1 | G:1
- easy, After (major, 4/4): A = C:2 | F:2; B = C:1 | Dm:1 | F:1 | G:1
- medium, Before (major, 4/4): A = Cmaj7:2 | Fmaj7:2; B = C6:1 | Dm7:1 | Fmaj7:1 | G9:1
- medium, After (major, 4/4): A = Cmaj7:2 | Fmaj7:2; B = C6:1 | Dm7:1 | Fmaj7:1 | G9:1
- advanced, Before (major, 4/4): A = Cmaj9:2 | Fmaj9:2; B = Cmaj9:1 | Dm9:1 | F6/9:1 | G13:1
- advanced, After (major, 4/4): A = Cmaj9:2 | Fmaj9:1 | Cmaj9:1; B = Cmaj9:1 | Dm9:1 | F6/9:1 | G13:1 | C6/9:1 | Dm9:1 | Am7:1 | G9:1

### jazz

- easy, Before (major, 4/4): A = C:2 | A:2 | Dm:2 | G:2; B = C:2 | A:2 | Dm:2 | G:2
- easy, After (major, 4/4): A = C:2 | A:2 | Dm:2 | G:2; B = C:2 | A:2 | Dm:2 | G:2
- medium, Before (major, 4/4): A = Cmaj7:2 | Dmaj7:2 | Dm7:1 | G7:1 | C:2; B = Cmaj7:2 | A9:2 | Dm7:2 | G7:2
- medium, After (major, 4/4): A = Cmaj7:2 | Dmaj7:2 | Dm7:1 | G7:1 | C:2; B = Cmaj7:2 | A9:1 | A7:1 | Dm7:2 | G7:2
- advanced, Before (major, 4/4): A = Cmaj9:2 | Dmaj9:2 | Dm9:1 | G7#9:1 | Cmaj7#11:2; B = Cmaj9:2 | A7#9:2 | Dm11:2 | G7b9:2
- advanced, After (major, 4/4): A = Cmaj9:2 | Dmaj9:1 | A7:1 | Dm9:1 | G7#9:1 | Cmaj7#11:2; B = Cmaj9:2 | D13:1 | A7:1 | Dm11:1 | G7b9:1 | Cmaj9:2

### neo-soul

- easy, Before (minor, 4/4): A = Cm:4 | Fm:4; B = Fm:2 | Eb:2 | Ab:2 | G:2
- easy, After (minor, 4/4): A = Cm:4 | Fm:4; B = Fm:2 | Eb:2 | Ab:2 | G:2
- medium, Before (minor, 4/4): A = Cm9:4 | Fm11:4; B = Fm7:2 | Eb6:2 | Abmaj9:2 | G9:2
- medium, After (minor, 4/4): A = Cm9:4 | Fm11:4; B = Fm7:2 | Eb6:2 | Abmaj9:1 | D7:1 | G9:2
- advanced, Before (minor, 4/4): A = Cm11:4 | Fm7:4; B = Fm11:2 | Ebmaj7:2 | Abmaj7#11:2 | G13:2
- advanced, After (minor, 4/4): A = Cm11:4 | Fm7:2 | Cm11:2; B = Fm11:2 | Ebmaj7:2 | Abmaj7#11:1 | D7:1 | G13:2

### reggae

- easy, Before (minor, 4/4): A = Cm:2 | Bb:2 | Ab:2 | Bb:2; B = Eb:2 | Bb:2 | Cm:2 | Ab:2
- easy, After (minor, 4/4): A = Cm:2 | Bb:2 | Ab:2 | Bb:2; B = Eb:2 | Bb:2 | Cm:2 | Ab:2
- medium, Before (minor, 4/4): A = Cmadd9:2 | Bb:2 | Ab:2 | Bbadd9:2; B = Eb:2 | Bb:2 | Cm7:2 | Ab:2
- medium, After (minor, 4/4): A = Cmadd9:2 | Bb:2 | Ab:2 | Bbadd9:2; B = Eb:2 | Bb:2 | Cm7:2 | Ab:2
- advanced, Before (minor, 4/4): A = Cm:2 | Bb6:2 | Ab6:2 | Bb:2; B = Eb6:2 | Bb6:2 | Cm:2 | Abmaj7:2
- advanced, After (minor, 4/4): A = Cm:1 | Bb6:1 | Ab6:1 | Bb:1 | Cm11:1 | Bb9:1 | Fm7:0.5 | Bb6:1.5; B = Eb6:1 | Bb6:1 | Cm:1 | Abmaj7:1 | Eb9:1 | Bbmaj7:1 | Fm7:0.5 | Abmaj7:1.5

### disco

- easy, Before (minor, 4/4): A = Cm:4 | Fm:4; B = Cm:2 | Eb:2 | Fm:2 | G:2
- easy, After (minor, 4/4): A = Cm:4 | Fm:4; B = Cm:2 | Eb:2 | Fm:2 | G:2
- medium, Before (minor, 4/4): A = Cm:4 | Fm9:4; B = Cm7:2 | Eb6:2 | Fm:2 | G7:2
- medium, After (minor, 4/4): A = Cm:4 | Fm9:4; B = Cm7:2 | Eb6:1 | C7:1 | Fm:2 | G7:2
- advanced, Before (minor, 4/4): A = Cm:4 | Fm7:4; B = Cm9:2 | Ebmaj7:2 | Fm7:2 | G13:2
- advanced, After (minor, 4/4): A = Cm:4 | Fm7:2 | Cm11:2; B = Cm9:4 | Fm7:2 | Cm7:2

### country

- easy, Before (major, 4/4): A = C:2 | F:1 | C:1 | G:2 | F:1 | C:1; B = Am:2 | F:2 | C:2 | G:2
- easy, After (major, 4/4): A = C:2 | F:1 | C:1 | G:2 | F:1 | C:1; B = Am:2 | F:2 | C:2 | G:2
- medium, Before (major, 4/4): A = Cadd9:2 | Bb:2 | Fadd9:2 | Cadd9:2; B = C6:2 | Fadd9:1 | Cadd9:1 | G7:2 | F:1 | C:1
- medium, After (major, 4/4): A = Cadd9:2 | Bb:2 | Fadd9:2 | Cadd9:2; B = C6:2 | Fadd9:1 | Cadd9:1 | G7:2 | F:1 | C:1
- advanced, Before (major, 4/4): A = C:2 | Bb6:2 | F:2 | C:2; B = Cmaj7:2 | F:1 | C:1 | G7:2 | F6:1 | Cadd9:1
- advanced, After (major, 4/4): A = C:1 | Bb6:1 | F:1 | C:1 | C6:1 | Bbmaj7:1 | Am:0.5 | C6:1.5; B = Cmaj7:1 | Bb:1 | F:1 | Cadd9:1 | C6:1 | Bbadd9:1 | Am7:0.5 | C6:1.5

## Verification and limits

- 197 tests pass; the dedicated audit is separately enabled with HARMONY_AUDIT=after npx vitest run src/tests/music/harmony-audit.test.ts.
- Three original regressions checked over 100 seeds; determinism, transposition, manual/locked preservation, 3/4, wheel levels 5/6, file/URL/local-storage round trips covered.
- Browser: wheel levels 1 and 6, editor and stage with 15 events in 12 bars, desktop 1280x900 and mobile 390x844, reload preserves the chart. No JavaScript errors observed.
- Production build and ESLint pass. Generated dist output from the existing alternative bundler is excluded from lint.
- No new 6/4 meter, melody, voicings, comping or audio engine. West Coast Blues was a reference for principles, not an imported chart.
- Musical quality still requires playing/listening by a musician. New generation from an old seed can change; already saved chord events are not regenerated.

Data: [before](harmony-audit-before.json), [after](harmony-audit-after.json).
