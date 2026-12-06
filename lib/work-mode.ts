/**
 * Work-mode signals — keep the search honest when LinkedIn's `f_WT` facet is
 * ignored or when the card only lists a city.
 *
 * Preferences come from `preferences.md`; postings may be English or Spanish.
 */

export type WorkModePreference = "remote" | "hybrid" | "on-site" | "not stated"
export type WorkModeSignal = WorkModePreference
export type WorkModeMatch = "match" | "mismatch" | "uncertain"

const HYBRID = /\b(h[ií]brid[oa]|hybrid)\b/i
const ON_SITE =
  /\b(on[- ]?site|presencial(?:es)?|in[- ]office|oficina|reuniones presenciales)\b/i
const REMOTE =
  /\b(remote|remoto|remota|100\s*%\s*remot[oa]|teletrabajo|home[- ]office)\b/i

/** Best-effort signal from a card, a posting body, or a feed post. */
export function detectWorkMode(text: string): WorkModeSignal {
  if (HYBRID.test(text)) return "hybrid"
  if (ON_SITE.test(text)) return "on-site"
  if (REMOTE.test(text)) return "remote"
  return "not stated"
}

export interface WorkPreference {
  location: string
  workMode: WorkModePreference
}

/**
 * Read the location/work-mode line from `preferences.md`.
 * `based in Argentina` wins for the location; the first segment is the
 * fallback, with mode words removed.
 */
export function parseWorkPreference(preferences: string): WorkPreference {
  const line =
    preferences
      .match(/^[-*]\s*(?:locations?|ubicaci[oó]n)(?:\s*\/\s*work mode)?\s*:\s*(.+)$/im)?.[1]
      ?.trim() ?? ""

  let workMode: WorkModePreference = "not stated"
  if (REMOTE.test(line)) workMode = "remote"
  else if (HYBRID.test(line)) workMode = "hybrid"
  else if (ON_SITE.test(line)) workMode = "on-site"

  const basedIn = line.match(/\bbased in\s+([A-ZÁÉÍÓÚÑ][A-Za-zÀ-ÿ\s]+)/)?.[1]?.trim()
  if (basedIn !== undefined && basedIn !== "") {
    return { location: basedIn, workMode }
  }

  const first = line.split(";")[0]?.trim() ?? ""
  const cleaned = first
    .replace(HYBRID, "")
    .replace(ON_SITE, "")
    .replace(REMOTE, "")
    .replace(/[,;].*$/, "")
    .trim()
  return { location: cleaned === "" ? "Remote" : cleaned, workMode }
}

/**
 * Remote-only is strict: a hybrid/on-site posting is a mismatch. Hybrid and
 * on-site preferences flag the opposite mode, but leave remote/hybrid
 * combinations as a match. Unknown signals are never treated as a match.
 */
export function workModeMatches(
  preference: WorkModePreference,
  detected: WorkModeSignal,
): WorkModeMatch {
  if (preference === "not stated" || detected === "not stated") return "uncertain"
  if (preference === "remote") return detected === "remote" ? "match" : "mismatch"
  if (preference === "hybrid") return detected === "on-site" ? "mismatch" : "match"
  if (preference === "on-site") return detected === "remote" ? "mismatch" : "match"
  return "uncertain"
}
