/**
 * Automation configuration and preflight for the scheduled daily search.
 *
 * The config lives in `<data dir>/automation.md`, outside the repository.
 * It is human-editable; the `/job/schedule` command writes it through
 * `scripts/schedule.ts`.
 */
import { promises as fs } from "node:fs"
import path from "node:path"
import { todayIso } from "./jobstore.ts"
import { MAX_FALLBACK_MODELS } from "./model-chain.ts"

export interface AutomationConfig {
  enabled: boolean
  times: string[]
  interval: string
  model: string
  fallbackModels: string[]
  standingApproval: boolean
  maxApplicationsPerRun: number
  includeBacklog: boolean
  includeJobSearch: boolean
  includeFeedSearch: boolean
  searchWindowHours: number
  notify: boolean
  openReport: boolean
  maxRuntimeMinutes: number
  applyReserveMinutes: number
}

export interface PendingItem {
  jobFolder?: string
  url: string
  company: string
  role: string
  stage: string
  action: string
  /** Optional for deferred/lead cards: High/Medium/Low and the one-line why. */
  fit?: string
  why?: string
}

export interface PendingState {
  generatedAt: string
  items: PendingItem[]
}

export const AUTOMATION_FILE = "automation.md"
export const PENDING_FILE = path.join("state", "pending-search.json")
export const SEARCH_LOCK_FILE = path.join("state", "search.lock")

export const DEFAULT_AUTOMATION: AutomationConfig = {
  enabled: false,
  times: ["09:00"],
  interval: "daily",
  model: "",
  fallbackModels: [],
  standingApproval: false,
  maxApplicationsPerRun: 0,
  includeBacklog: true,
  includeJobSearch: true,
  includeFeedSearch: true,
  searchWindowHours: 48,
  notify: true,
  openReport: true,
  maxRuntimeMinutes: 60,
  applyReserveMinutes: 20,
}

const BOOLEAN_KEYS = new Set([
  "enabled",
  "standingApproval",
  "includeBacklog",
  "includeJobSearch",
  "includeFeedSearch",
  "notify",
  "openReport",
])

const NUMBER_KEYS = new Set([
  "maxApplicationsPerRun",
  "maxRuntimeMinutes",
  "applyReserveMinutes",
  "searchWindowHours",
])

/** Split a comma-separated time list; validation checks each entry. */
export function parseTimes(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "")
}

/** Split a comma-separated model list; validation checks each entry. */
export function parseModels(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "")
}

function parseBoolean(value: string): boolean | null {
  const normalized = value.trim().toLowerCase()
  if (normalized === "true" || normalized === "yes" || normalized === "1") return true
  if (normalized === "false" || normalized === "no" || normalized === "0") return false
  return null
}

/** Parse the Markdown bullets written by `formatAutomationConfig`. */
export function parseAutomationConfig(source: string): AutomationConfig {
  const config: AutomationConfig = { ...DEFAULT_AUTOMATION }
  let sawTimes = false
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*-\s*([a-zA-Z][a-zA-Z0-9]*):\s*(.*?)\s*$/)
    if (!match) continue
    const key = match[1]
    let value = match[2] ?? ""
    value = value.replace(/^"(.*)"$/, "$1")
    if (key === undefined) continue
    if (BOOLEAN_KEYS.has(key)) {
      const parsed = parseBoolean(value)
      if (parsed !== null) (config as unknown as Record<string, unknown>)[key] = parsed
      continue
    }
    if (NUMBER_KEYS.has(key)) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) (config as unknown as Record<string, unknown>)[key] = parsed
      continue
    }
    if (key === "times") {
      const values = parseTimes(value)
      if (values.length > 0) {
        config.times = values
        sawTimes = true
      }
      continue
    }
    if (key === "fallbackModels") {
      config.fallbackModels = parseModels(value)
      continue
    }
    if (key === "time") {
      // Legacy single-time field; a `times` line wins regardless of order.
      if (!sawTimes) config.times = [value]
      continue
    }
    if (key === "interval" || key === "model") {
      (config as unknown as Record<string, unknown>)[key] = value
    }
  }
  return config
}

export function formatAutomationConfig(config: AutomationConfig): string {
  return `# Automation

- enabled: ${config.enabled}
- times: "${config.times.join(",")}"
- interval: ${config.interval}
- model: "${config.model}"
- fallbackModels: "${config.fallbackModels.join(",")}"
- standingApproval: ${config.standingApproval}
- maxApplicationsPerRun: ${config.maxApplicationsPerRun}
- includeBacklog: ${config.includeBacklog}
- includeJobSearch: ${config.includeJobSearch}
- includeFeedSearch: ${config.includeFeedSearch}
- searchWindowHours: ${config.searchWindowHours}
- notify: ${config.notify}
- openReport: ${config.openReport}
- maxRuntimeMinutes: ${config.maxRuntimeMinutes}
- applyReserveMinutes: ${config.applyReserveMinutes}
`
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const INTERVAL_PATTERN = /^every\s+(?:[1-9]|1\d|2[0-4])h$/

export function validateAutomationConfig(config: AutomationConfig): string[] {
  const errors: string[] = []
  if (config.times.length === 0) {
    errors.push("at least one time is required")
  }
  if (config.times.length > 4) {
    errors.push("at most 4 times are supported")
  }
  for (const time of config.times) {
    if (!TIME_PATTERN.test(time)) {
      errors.push(`times must be HH:MM (24h), got ${JSON.stringify(time)}`)
    }
  }
  if (new Set(config.times).size !== config.times.length) {
    errors.push("times must be unique")
  }
  if (config.interval !== "daily" && !INTERVAL_PATTERN.test(config.interval)) {
    errors.push(`interval must be "daily" or "every Nh" (1-24), got ${JSON.stringify(config.interval)}`)
  }
  if (config.interval !== "daily" && config.times.length > 1) {
    errors.push("multiple times require interval daily")
  }
  if (config.model.trim() !== "" && !/^[^\s/]+\/[^\s/]+$/.test(config.model.trim())) {
    errors.push(`model must be provider/model or empty, got ${JSON.stringify(config.model)}`)
  }
  if (config.fallbackModels.length > MAX_FALLBACK_MODELS) {
    errors.push(`at most ${MAX_FALLBACK_MODELS} fallback models are supported`)
  }
  for (const fallback of config.fallbackModels) {
    if (!/^[^\s/]+\/[^\s/]+$/.test(fallback.trim())) {
      errors.push(
        `fallback model must be provider/model, got ${JSON.stringify(fallback)}`,
      )
    }
  }
  if (new Set(config.fallbackModels.map((item) => item.trim())).size !== config.fallbackModels.length) {
    errors.push("fallback models must be unique")
  }
  if (
    config.model.trim() !== "" &&
    config.fallbackModels.some((item) => item.trim() === config.model.trim())
  ) {
    errors.push("fallback models cannot repeat the primary model")
  }
  if (!Number.isInteger(config.maxApplicationsPerRun) || config.maxApplicationsPerRun < 0) {
    errors.push("maxApplicationsPerRun must be an integer >= 0 (0 = no cap)")
  }
  if (
    !Number.isInteger(config.maxRuntimeMinutes) ||
    config.maxRuntimeMinutes < 5 ||
    config.maxRuntimeMinutes > 240
  ) {
    errors.push("maxRuntimeMinutes must be an integer between 5 and 240")
  }
  if (
    !Number.isInteger(config.applyReserveMinutes) ||
    config.applyReserveMinutes < 5 ||
    config.applyReserveMinutes > config.maxRuntimeMinutes - 5
  ) {
    errors.push("applyReserveMinutes must be an integer between 5 and maxRuntimeMinutes - 5")
  }
  if (
    !Number.isInteger(config.searchWindowHours) ||
    config.searchWindowHours < 1 ||
    config.searchWindowHours > 168
  ) {
    errors.push("searchWindowHours must be an integer between 1 and 168")
  }
  return errors
}

function minutesOfDay(time: string): number {
  const [hours = "0", minutes = "0"] = time.split(":")
  return Number(hours) * 60 + Number(minutes)
}

/** Next run in local time. For `every Nh`, lastRun is required to project. */
export function nextRunAt(
  config: AutomationConfig,
  now = new Date(),
  lastRun?: Date,
): Date | null {
  if (!config.enabled) return null
  if (config.interval === "daily") {
    const candidates = config.times
      .map((time) => {
        const [hours = "0", minutes = "0"] = time.split(":")
        const next = new Date(now)
        next.setHours(Number(hours), Number(minutes), 0, 0)
        return next
      })
      .sort((a, b) => a.getTime() - b.getTime())
    const upcoming = candidates.find((candidate) => candidate.getTime() > now.getTime())
    if (upcoming !== undefined) return upcoming
    const first = candidates[0]
    if (first === undefined) return null
    const next = new Date(first)
    next.setDate(next.getDate() + 1)
    return next
  }
  const match = config.interval.match(/^every\s+(\d+)h$/)
  if (!match) return null
  const hours = Number(match[1])
  if (lastRun === undefined) return new Date(now.getTime() + hours * 60 * 60 * 1000)
  const next = new Date(lastRun.getTime() + hours * 60 * 60 * 1000)
  return next
}

export function automationReady(dataDir: string): Promise<string[]> {
  const required = [
    "profile.md",
    "preferences.md",
    path.join("resume", "base.md"),
    "application-data.md",
    "language.md",
  ]
  return (async () => {
    const missing: string[] = []
    for (const file of required) {
      try {
        await fs.access(path.join(dataDir, file))
      } catch {
        missing.push(file)
      }
    }
    return missing
  })()
}

export type ScheduledPhase = "search" | "apply"

export interface ScheduledPromptOptions {
  retry?: boolean
  phase?: ScheduledPhase
}

function scheduledHeader(
  dataDir: string,
  options: ScheduledPromptOptions,
): string[] {
  const retry =
    options.retry === true
      ? "Retry after a transport failure. Read today's report if it exists, job-history.md, applications.md, the job folders, and pending state; skip work already recorded and finish the remaining steps."
      : ""
  return [
    "Scheduled run. Enter scheduled mode and do not ask questions.",
    retry,
    `Read ${path.join(dataDir, AUTOMATION_FILE)} first.`,
    `Read ${path.join(dataDir, "state", "company-preferences.json")} and skip companies with receiveOffers false.`,
    `The runner owns ${path.join(dataDir, SEARCH_LOCK_FILE)} for this run; ignore it and never delete it.`,
    "The working directory is the runtime root. Run commands exactly as written: no cd prefix, no pipes, no redirections. Use read/glob for files, and absolute paths for files in the data directory.",
    "Use only the user's data: profile.md, preferences.md, resume/base.md, application-data.md, language.md.",
    "If any required file is missing, write a setup-incomplete report and stop.",
  ].filter((line) => line !== "")
}

function buildSearchPrompt(
  dataDir: string,
  config: AutomationConfig,
  options: ScheduledPromptOptions,
): string {
  const searches: string[] = []
  if (config.includeJobSearch) searches.push(`Run the ${config.searchWindowHours}-hour job search first.`)
  if (config.includeFeedSearch) searches.push("Then run the feed search.")
  const searchLine =
    searches.length === 0
      ? "Skip the browser searches."
      : `${searches.join(" ")} Run the enabled browser rounds sequentially; never run two browser rounds at once.`
  const backlog = config.includeBacklog
    ? "After both searches, score any backlog posting that still needs a score; do not start with the backlog."
    : "Skip the backlog."
  return [
    ...scheduledHeader(dataDir, options),
    "This is the search phase.",
    "Do not process user-actions.json; the apply phase handles report actions.",
    searchLine,
    backlog,
    "Do not tailor, audit, apply, or draft emails in this phase.",
    "Add every High/Medium posting and every feed lead with an apply URL to the apply queue with npx tsx scripts/apply-queue.ts add --company \"<company>\" --role \"<role>\" --url \"<url>\" --folder <job folder> --fit <High|Medium>; use --kind feed for feed leads.",
    "Import deferred pending items with a job folder using npx tsx scripts/apply-queue.ts import-pending.",
    "Write a checkpoint report and pending state before finishing. Pending is for real search blockers and feed leads that need a user action (email or MP), never for applications that belong in the queue.",
    "The scheduled browser is headless. Close every tab and do not leave a window open.",
    "Do not publish posts, send messages, change the repo, create accounts, or solve CAPTCHAs.",
    `Write ${path.join(dataDir, "reports", todayIso() + ".md")} with Summary, Search results, In queue, and Skipped.`,
    `Write ${path.join(dataDir, PENDING_FILE)} with real search blockers and feed leads that need a user action.`,
  ].join(" ")
}

function buildApplyPrompt(
  dataDir: string,
  config: AutomationConfig,
  options: ScheduledPromptOptions,
): string {
  const apply = config.standingApproval
    ? "Submit every queued High/Medium fit automatically; no second approval."
    : "Do not submit; mark queue items needs_you with the saved folder and list them for the user."
  const max =
    config.maxApplicationsPerRun === 0
      ? "No application cap."
      : `Submit at most ${config.maxApplicationsPerRun} applications this phase; leave the rest queued.`
  return [
    ...scheduledHeader(dataDir, options),
    "This is the apply phase.",
    "Do not run the job search or the feed search. Work only from saved folders and the apply queue.",
    `Read ${path.join(dataDir, "state", "user-actions.json")} and process pending report actions before the queue; mark each with npx tsx scripts/actions.ts done --id <id> --result "<what happened>".`,
    "Read state/apply-queue.json. Run npx tsx scripts/apply-queue.ts import-pending first (it is idempotent).",
    "Process queued items High first, then Medium. Use npx tsx scripts/apply-queue.ts next --json to pick one and update --id <id> --status applying|applied|blocked|needs_you --reason \"...\" after each item.",
    "For each item: verify applied.md first; if it exists, mark it applied and skip. If the job folder is missing, mark it blocked.",
    "Tailor or render resume.pdf, verify the file exists, pass draft-review, write apply-review.md, then submit.",
    "If draft-review rejects the CV, fix it and re-audit within this phase. If it still fails, mark the item blocked with the exact issue.",
    "For a feed lead with an email, draft the application email, pass draft-review, add the mailto to Needs you, and mark it needs_you; never send it.",
    "For a feed lead with an apply URL, open the link and complete the application form; mark it applied or blocked.",
    "If a form is blocked by CAPTCHA, login, account creation, or a missing required answer, mark it blocked or needs_you with the URL and exact action; close every tab.",
    max,
    apply,
    "Update the report with Applied, In queue, and Needs you. Leave unfinished items queued; never mark them deferred for lack of time.",
    "The scheduled browser is headless. Close every tab and do not leave a window open.",
    "Do not publish posts, send messages, change the repo, create accounts, or solve CAPTCHAs.",
    `Update ${path.join(dataDir, "reports", todayIso() + ".md")} with Applied, In queue, and Needs you.`,
    `Write ${path.join(dataDir, PENDING_FILE)} with real blockers and feed leads that need a user action.`,
  ].join(" ")
}

function buildFullScheduledPrompt(
  dataDir: string,
  config: AutomationConfig,
  options: ScheduledPromptOptions,
): string {
  const apply = config.standingApproval
    ? "Auto-apply Medium/High fits without another approval."
    : "Do not apply; save the jobs and list them for the user."
  const feed = config.includeFeedSearch ? "Run the feed search too." : "Skip the feed search."
  const backlog = config.includeBacklog
    ? "Start with the backlog: run npx tsx scripts/history.ts backlog and skip Excluded companies from preferences.md and state/company-preferences.json."
    : "Skip the backlog."
  const max =
    config.maxApplicationsPerRun === 0
      ? "No application cap."
      : `Cap applications at ${config.maxApplicationsPerRun} this run.`
  return [
    ...scheduledHeader(dataDir, options),
    `Read ${path.join(dataDir, "state", "user-actions.json")} and process pending report actions before the search; mark each with npx tsx scripts/actions.ts done --id <id> --result "<what happened>".`,
    `${backlog} Run the ${config.searchWindowHours}-hour job search. ${feed}`,
    "Tailor each Medium/High fit, pass draft-review, then apply.",
    "Do every automatic application before the human-only steps.",
    "Write a checkpoint of the report and pending state after the job search, update it after the automatic applications, and finalize both at the end.",
    "For a feed lead with an email, draft the application email, pass draft-review, and add the mailto to Needs you; do not send it.",
    "The scheduled browser is headless. For CAPTCHA, login, account creation, or a missing required answer, write the URL, resume, and copy-ready data to Needs you; close the tabs and do not leave a window open.",
    apply,
    max,
    "Do not publish posts, send messages, change the repo, create accounts, or solve CAPTCHAs.",
    `Write ${path.join(dataDir, "reports", todayIso() + ".md")} with Summary, Applied, Needs you, Skipped.`,
    `Write ${path.join(dataDir, PENDING_FILE)} with every blocker and unfinished job.`,
  ].join(" ")
}

export function buildScheduledPrompt(
  dataDir: string,
  config: AutomationConfig,
  options: ScheduledPromptOptions = {},
): string {
  if (options.phase === "search") return buildSearchPrompt(dataDir, config, options)
  if (options.phase === "apply") return buildApplyPrompt(dataDir, config, options)
  return buildFullScheduledPrompt(dataDir, config, options)
}

/** Milliseconds reserved for the search phase. */
export function searchTimeoutMs(config: AutomationConfig): number {
  return (config.maxRuntimeMinutes - config.applyReserveMinutes) * 60_000
}

/** Milliseconds left for the apply phase after the search elapsed. */
export function applyTimeoutMs(config: AutomationConfig, elapsedMs: number): number {
  const remaining = config.maxRuntimeMinutes * 60_000 - elapsedMs
  return Math.max(5 * 60_000, remaining)
}

export function parsePendingState(source: string): PendingState | null {
  try {
    const parsed = JSON.parse(source) as { generatedAt?: unknown; items?: unknown }
    if (typeof parsed.generatedAt !== "string" || !Array.isArray(parsed.items)) return null
    const items: PendingItem[] = []
    for (const raw of parsed.items) {
      if (typeof raw !== "object" || raw === null) continue
      const item = raw as Record<string, unknown>
      if (
        typeof item["url"] !== "string" ||
        typeof item["company"] !== "string" ||
        typeof item["role"] !== "string" ||
        typeof item["stage"] !== "string" ||
        typeof item["action"] !== "string"
      ) {
        continue
      }
      items.push({
        url: item["url"],
        company: item["company"],
        role: item["role"],
        stage: item["stage"],
        action: item["action"],
        jobFolder: typeof item["jobFolder"] === "string" ? item["jobFolder"] : undefined,
        fit: typeof item["fit"] === "string" ? item["fit"] : undefined,
        why: typeof item["why"] === "string" ? item["why"] : undefined,
      })
    }
    return { generatedAt: parsed.generatedAt, items }
  } catch {
    return null
  }
}

export function formatPendingState(state: PendingState): string {
  return `${JSON.stringify(state, null, 2)}\n`
}

export function minutesUntilNextRun(config: AutomationConfig, now = new Date()): number | null {
  const next = nextRunAt(config, now)
  if (next === null) return null
  return Math.max(0, Math.round((next.getTime() - now.getTime()) / 60000))
}

export { minutesOfDay }
