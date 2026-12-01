import { Plugin } from "@opencode/plugin/tui"
import {
  GREETING_MENU,
  GREETING_NUDGE,
  GREETING_REFRESH,
  hasGreeting,
  isReusableWelcome,
  logWelcome,
  type GreetingMessage,
} from "../../../lib/greeting.ts"

/**
 * coach-greeting (TUI half) — land the user in a greeted Coach session.
 *
 * On TUI start: reuse a greeted Welcome session, or create one, send the
 * synthetic nudge from the TUI itself, and navigate immediately. A reused
 * session gets a refresh nudge unless a question form is still open, so the
 * selectable menu is always available. The notice description shows the Coach
 * menu even if the model is slow. The server half remains a fallback for
 * sessions created outside the TUI.
 *
 * Runs once per TUI process. Failures are caught and logged; the TUI must
 * never break because of this plugin.
 */

const WELCOME_TITLE = "Welcome"
const LIST_LIMIT = 10
const SLOW_GREETING_MS = 15_000
const STARTED_KEY = "__coachGreetingTuiStarted"

interface SessionLike {
  id?: string
  title?: string
  agent?: string
  parentID?: string
  metadata?: { coachGreeting?: string }
  location?: { directory?: string }
  time?: { updated?: number }
}

interface RouterLike {
  sessionID?: string
  type?: string
}

export default Plugin.define({
  id: "coach-greeting.tui",
  async setup(context) {
    try {
      const state = globalThis as unknown as Record<string, unknown>
      if (state[STARTED_KEY] === true || state[STARTED_KEY] === "done") return
      state[STARTED_KEY] = "done"

      const location = context.location ?? context.data.location.default()
      if (!location) {
        logWelcome("no-location")
        return
      }
      const directory = typeof location.directory === "string" ? location.directory : ""

      // Never yank the user out of a session they are resuming.
      const current = context.ui.router.current() as RouterLike | undefined
      if (current && typeof current.sessionID === "string" && current.sessionID !== "") {
        logWelcome("resume", { sessionID: current.sessionID })
        return
      }

      const messagesFor = async (
        id: string,
      ): Promise<GreetingMessage[] | undefined> => {
        try {
          await context.data.session.message.sync(id)
        } catch {
          return undefined
        }
        return context.data.session.message.list(id) as GreetingMessage[] | undefined
      }

      let sessionID = ""
      try {
        const params: Record<string, unknown> = {
          search: WELCOME_TITLE,
          order: "desc",
          limit: LIST_LIMIT,
        }
        if (directory !== "") params.directory = directory
        const result = (await context.client.session.list(params)) as
          | SessionLike[]
          | { data?: SessionLike[] }
          | undefined
        const candidates = (Array.isArray(result) ? result : result?.data ?? [])
          .filter((session) => typeof session?.id === "string")
          .filter((session) => session.title === WELCOME_TITLE && !session.parentID)
          .filter((session) => session.agent === undefined || session.agent === "coach")
          .filter(
            (session) =>
              !directory ||
              !session.location?.directory ||
              session.location.directory === directory,
          )
          .sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))
        logWelcome("candidates", { count: candidates.length, directory })
        for (const candidate of candidates) {
          const messages = await messagesFor(candidate.id as string)
          if (isReusableWelcome(messages)) {
            sessionID = candidate.id as string
            break
          }
        }
      } catch (error) {
        logWelcome("list-failed", { error: String(error) })
      }

      let created = false
      if (sessionID === "") {
        const result = (await context.client.session.create({
          agent: "coach",
          title: WELCOME_TITLE,
          location,
          metadata: { coachGreeting: "tui" },
        })) as { id?: string; data?: { id?: string } } | undefined
        const newID = result?.id ?? result?.data?.id
        if (typeof newID !== "string" || newID === "") {
          logWelcome("create-empty")
          throw new Error("welcome session create returned no id")
        }
        sessionID = newID
        created = true
        logWelcome("created", { sessionID })
        try {
          await context.data.session.sync(sessionID)
        } catch {
          // navigate still works in practice
        }
      }

      if (created) {
        try {
          await context.client.session.synthetic({
            sessionID,
            text: GREETING_NUDGE,
            description: GREETING_MENU,
          })
          logWelcome("tui-synthetic", { sessionID })
        } catch (error) {
          logWelcome("tui-synthetic-failed", { sessionID, error: String(error) })
          context.ui.toast.show({
            message: "No pude iniciar el saludo. Probá con Nueva sesión.",
            variant: "warning",
            duration: 8000,
          })
          context.ui.router.navigate({ type: "home" })
          return
        }
        setTimeout(() => {
          void (async () => {
            const messages = await messagesFor(sessionID)
            if (!hasGreeting(messages)) {
              logWelcome("greeting-slow", { sessionID })
              context.ui.toast.show({
                message: "Coach está preparando el saludo. Si no aparece, escribí Hola.",
                variant: "warning",
                duration: 6000,
              })
            }
          })()
        }, SLOW_GREETING_MS)
      } else {
        let pendingForm = false
        try {
          await context.data.session.form.sync(sessionID, location)
          const forms = context.data.session.form.list(sessionID, location)
          pendingForm = Array.isArray(forms) && forms.length > 0
        } catch {
          // older client without forms: refresh the menu
        }
        if (pendingForm) {
          logWelcome("tui-form-pending", { sessionID })
        } else {
          try {
            await context.client.session.synthetic({
              sessionID,
              text: GREETING_REFRESH,
              description: GREETING_MENU,
            })
            logWelcome("tui-refresh", { sessionID })
          } catch (error) {
            logWelcome("tui-refresh-failed", { sessionID, error: String(error) })
          }
        }
      }

      logWelcome("navigate", { sessionID, created })
      context.ui.router.navigate({ type: "session", sessionID })
    } catch (error) {
      logWelcome("error", { error: String(error) })
      console.error("[coach-greeting.tui]", error)
      try {
        context.ui.router.navigate({ type: "home" })
      } catch {
        // home unavailable
      }
      try {
        context.ui.toast.show({
          message: "Welcome unavailable; open a new session",
          variant: "warning",
          duration: 5000,
        })
      } catch {
        // toast unavailable
      }
    }
  },
})
