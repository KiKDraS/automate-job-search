/**
 * Setup readiness for the Welcome session.
 *
 * First contact uses these signals to decide whether to lead with setup, ask
 * for the chat language, or show the returning-user menu. The files are the
 * same ones the setup flow writes; no separate state is stored.
 */
import { promises as fs } from "node:fs"
import path from "node:path"

export interface SetupSignals {
  language: boolean
  profile: boolean
  preferences: boolean
}

export type SetupReadiness = "ready" | "needs-language" | "needs-setup"

/** decide the next welcome step from the files that exist */
export function setupReadiness(signals: SetupSignals): SetupReadiness {
  if (!signals.profile || !signals.preferences) return "needs-setup"
  if (!signals.language) return "needs-language"
  return "ready"
}

async function hasContent(file: string): Promise<boolean> {
  const stat = await fs.stat(file).catch(() => null)
  return stat?.isFile() === true && stat.size > 0
}

/** read language.md, profile.md, and preferences.md from the data directory */
export async function inspectSetup(dir: string): Promise<SetupSignals> {
  const [language, profile, preferences] = await Promise.all([
    hasContent(path.join(dir, "language.md")),
    hasContent(path.join(dir, "profile.md")),
    hasContent(path.join(dir, "preferences.md")),
  ])
  return { language, profile, preferences }
}
