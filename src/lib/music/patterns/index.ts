export { positionalComparison, rootSetComparison } from "./comparison";
export type {
  PatternComparison,
  StructuralRoot,
} from "./comparison";
export { countUncoveredLabels, patternFitsSettings } from "./eligibility";
export type { PatternConstraints, PatternSettings } from "./eligibility";
export {
  fallbackReasonsFor,
  materializePatternChords,
  materializePatternSection,
} from "./materialize-section";
export type {
  ChordColoring,
  MaterializePatternChordsRequest,
  MaterializePatternSectionRequest,
} from "./materialize-section";
export {
  complexityWeight,
  eligiblePatterns,
  selectPattern,
} from "./select-pattern";
export type {
  CandidatePattern,
  NoDistinctPolicy,
  PatternAvoidance,
  SelectPatternRequest,
} from "./select-pattern";
export { sectionRole } from "./section-role";
