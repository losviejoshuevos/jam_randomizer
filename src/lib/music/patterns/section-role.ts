import type { SectionLabel, SectionRole } from "../domain/types";

/**
 * Dramaturgical role of a theme. Every pattern style names its four themes
 * alike: A is the theme, B develops it, C is the bridge and D closes.
 */
export function sectionRole(label: SectionLabel): SectionRole {
  if (label === "A") return "theme";
  if (label === "B") return "development";
  if (label === "C") return "bridge";
  return "coda";
}
