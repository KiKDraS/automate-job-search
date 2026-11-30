import { Plugin } from "@opencode/plugin"
import {
  GREETING_MENU,
  GREETING_NUDGE,
  logWelcome,
} from "../../../lib/greeting.ts"

/**
 * coach-greeting (server half) — nudge fresh Coach sessions to greet.
 *
 * Reacts to `session.created` events: top-level Coach sessions in this
 * location, still empty, not greeted before. The TUI half sends its own nudge
 * and marks the session, so this half is the fallback for sessions created
 * outside the TUI.
 */

const GREETED_PREFIX = "coach-greeting/greeted/"

interface SessionCreatedEvent {
  type?: string
  location?: { directory?: string }
  data?: {
    sessionID?: string
    agent?: string
    parentID?: string
    title?: string
    metadata?: { coachGreeting?: string }
  }
  durable?: { aggregateID?: string }
}

interface SessionLike {
  agent?: string
  parentID?: string
  title?: string
  metadata?: { coachGreeting?: string }
  location?: { directory?: string }
}

interface ContextMessage {
  role?: string
  type?: string
}

function matchesLocation(
  directory: string | undefined,
  roots: string[],
): boolean {
  if (directory === undefined || directory === "") return true
  return roots.some(
    (root) => directory === root || directory.startsWith(`${root}/`),
  )
}

function hasConversation(messages: readonly ContextMessage[]): boolean {
  return messages.some(
    (message) =>
      message.role === "user" ||
      message.role === "assistant" ||
      message.type === "user" ||
      message.type === "assistant",
  )
}

export default Plugin.define({
  id: "coach-greeting",
  async setup(ctx) {
    const controller = new AbortController()
    const roots = [ctx.location.directory, ctx.location.project?.canonical].filter(
      (root): root is string => typeof root === "string" && root !== "",
    )
    logWelcome("server-start", { roots })
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          const parsed: SessionCreatedEvent = typeof event === "string" ? JSON.parse(event) : event
          if (parsed.type !== "session.created") continue
          const sessionID = parsed.data?.sessionID ?? parsed.durable?.aggregateID
          if (typeof sessionID !== "string") continue

          const key = GREETED_PREFIX + sessionID
          if (await ctx.storage.get(key)) {
            logWelcome("skip-storage", { sessionID })
            continue
          }

          const session = (await ctx.session.get({ sessionID })) as SessionLike
          const parentID = parsed.data?.parentID ?? session.parentID
          if (parentID) {
            logWelcome("skip-child", { sessionID })
            continue
          }

          const metadata = session.metadata ?? parsed.data?.metadata
          if (metadata?.coachGreeting === "tui") {
            logWelcome("skip-tui", { sessionID })
            continue
          }
          const title = session.title ?? parsed.data?.title
          if (title === "Welcome") {
            logWelcome("skip-welcome-title", { sessionID })
            continue
          }

          const agent = parsed.data?.agent ?? session.agent
          if (agent !== undefined && agent !== "coach") {
            logWelcome("skip-agent", { sessionID, agent })
            continue
          }
          if (
            !matchesLocation(parsed.location?.directory, roots) &&
            !matchesLocation(session.location?.directory, roots)
          ) {
            logWelcome("skip-location", {
              sessionID,
              event: parsed.location?.directory,
              session: session.location?.directory,
              roots,
            })
            continue
          }

          const messages = (await ctx.session.context({ sessionID })) as ContextMessage[]
          logWelcome("context", {
            sessionID,
            count: messages.length,
            roles: messages.map((message) => message.role ?? message.type ?? "unknown"),
            hasConversation: hasConversation(messages),
          })
          if (hasConversation(messages)) {
            logWelcome("skip-conversation", { sessionID })
            continue
          }

          await ctx.storage.set(key, true)
          try {
            await ctx.session.synthetic({
              sessionID,
              text: GREETING_NUDGE,
              description: GREETING_MENU,
            })
            logWelcome("server-synthetic", { sessionID })
          } catch (error) {
            logWelcome("server-synthetic-failed", {
              sessionID,
              error: String(error),
            })
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          logWelcome("server-error", { error: String(error) })
          console.error("[coach-greeting]", error)
        }
      }
    })()
    return () => controller.abort()
  },
})
