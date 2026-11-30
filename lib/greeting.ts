/**
 * Welcome-session helpers shared by the coach-greeting plugins and tests.
 *
 * The TUI sends the synthetic greeting itself and navigates immediately; the
 * menu description is visible even before the model answers. The server half
 * remains the fallback for sessions created outside the TUI.
 */
import { appendFileSync, mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"

export const GREETING_MENU =
  "Coach puede: /job/setup configurar · /job/search buscar ahora · /job/report reporte y pendientes · /job/tailor, /job/cover-letter o /job/outreach para CV, carta o MP · /job/schedule búsqueda diaria · ayuda."

export const GREETING_NUDGE =
  "Session start — greet the user in the chat language. Include one warm line, then this menu with the exact commands, then ask what they want to do: /job/setup configurar la búsqueda; /job/search buscar ahora; /job/report ver reporte y pendientes; /job/tailor, /job/cover-letter o /job/outreach para CV, carta o MP; /job/schedule programar la búsqueda diaria; ayuda. If <data dir>/language.md is missing, ask for the chat language first. If <data dir>/state/pending-search.json has items, add one line: “Quedaron N pendientes del run del <date>. ¿Los reintento?” If <data dir>/state/user-actions.json has pending actions, add one line: “Hay N acciones nuevas del reporte.” Do not start a retry or process actions without an answer."

export interface GreetingMessage {
  type?: string
}

export function hasGreeting(messages: readonly GreetingMessage[] | undefined): boolean {
  return Array.isArray(messages) && messages.some((message) => message.type === "assistant")
}

export function hasUserMessage(messages: readonly GreetingMessage[] | undefined): boolean {
  return Array.isArray(messages) && messages.some((message) => message.type === "user")
}

export function isReusableWelcome(
  messages: readonly GreetingMessage[] | undefined,
): boolean {
  return hasGreeting(messages) && !hasUserMessage(messages)
}

/** Append a diagnostic line to <data dir>/logs/welcome.log. Never throws. */
export function logWelcome(event: string, data?: Record<string, unknown>): void {
  try {
    const dataDir =
      process.env["JOBSEARCH_HOME"]?.trim() || path.join(os.homedir(), ".jobsearch")
    const dir = path.join(dataDir, "logs")
    mkdirSync(dir, { recursive: true })
    appendFileSync(
      path.join(dir, "welcome.log"),
      `${new Date().toISOString()} ${event}${data === undefined ? "" : ` ${JSON.stringify(data)}`}\n`,
    )
  } catch {
    // diagnostics must never break the UI
  }
}

/** Poll until an assistant message appears or the timeout expires. */
export async function waitForGreeting(
  read: () => Promise<readonly GreetingMessage[] | undefined>,
  timeoutMs: number,
  intervalMs = 500,
): Promise<boolean> {
  const deadline = Date.now() + Math.max(0, timeoutMs)
  while (Date.now() < deadline) {
    if (hasGreeting(await read())) return true
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMs, remaining)))
  }
  return false
}
