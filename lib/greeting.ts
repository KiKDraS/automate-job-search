/**
 * Welcome-session helpers shared by the coach-greeting plugins and tests.
 *
 * The TUI sends the synthetic greeting itself and navigates immediately; the
 * menu description is visible even before the model answers. A reused Welcome
 * session gets a refresh nudge so the selectable menu is available again. The
 * server half remains the fallback for sessions created outside the TUI.
 */
import { appendFileSync, mkdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"

export const GREETING_MENU =
  "Elegí en el menú: configurar mi búsqueda · buscar empleos · ver reporte y pendientes · preparar CV, carta o mensaje · programar la búsqueda diaria. También podés escribir /job."

export const GREETING_NUDGE =
  "Session start — greet the user in the chat language. Run `npx tsx scripts/data-dir.ts --setup` and follow the First contact flow in your agent contract. Present the menu with the `question` tool; the answer is the user's instruction, so execute that flow now. Never answer with only a list of commands."

export const GREETING_REFRESH =
  "Session start — the user returned to the Welcome session. Do not repeat the greeting. Run `npx tsx scripts/data-dir.ts --setup`, follow the First contact flow, and show the menu with the `question` tool. Execute the chosen option."

export interface GreetingPart {
  type?: string
  tool?: string
  state?: { status?: string }
}

export interface GreetingMessage {
  type?: string
  tool?: string
  state?: { status?: string }
  content?: readonly GreetingPart[]
  parts?: readonly GreetingPart[]
}

function partsOf(message: GreetingMessage): readonly GreetingPart[] {
  return message.content ?? message.parts ?? []
}

function isAnsweredQuestion(part: GreetingPart): boolean {
  return (
    part.type === "tool" &&
    part.tool === "question" &&
    part.state?.status === "completed"
  )
}

export function hasGreeting(messages: readonly GreetingMessage[] | undefined): boolean {
  return Array.isArray(messages) && messages.some((message) => message.type === "assistant")
}

export function hasUserMessage(messages: readonly GreetingMessage[] | undefined): boolean {
  return Array.isArray(messages) && messages.some((message) => message.type === "user")
}

/** true when the user already answered a menu question in this session */
export function hasAnsweredQuestion(
  messages: readonly GreetingMessage[] | undefined,
): boolean {
  if (!Array.isArray(messages)) return false
  return messages.some(
    (message) => isAnsweredQuestion(message) || partsOf(message).some(isAnsweredQuestion),
  )
}

export function isReusableWelcome(
  messages: readonly GreetingMessage[] | undefined,
): boolean {
  return hasGreeting(messages) && !hasUserMessage(messages) && !hasAnsweredQuestion(messages)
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
