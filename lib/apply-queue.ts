/**
 * Persistent queue for automatic applications.
 *
 * The search phase adds every High/Medium fit; the apply phase drains the
 * queue in its own time window. Items survive across runs, so a search can
 * never lose an application because the clock ran out.
 */
import { promises as fs } from "node:fs"
import path from "node:path"
import { createHash } from "node:crypto"
import { normalizeAppliedUrl } from "./applied.ts"
import { companyTitleKey } from "./jobstore.ts"
import type { PendingState } from "./automation.ts"

export const APPLY_QUEUE_FILE = path.join("state", "apply-queue.json")

export type ApplyQueueKind = "job" | "feed"
export type ApplyQueueStatus =
  | "queued"
  | "applying"
  | "applied"
  | "blocked"
  | "needs_you"
  | "skipped"

export interface ApplyQueueItem {
  id: string
  kind: ApplyQueueKind
  company: string
  role: string
  url: string
  jobFolder?: string
  fit: "High" | "Medium"
  status: ApplyQueueStatus
  reason?: string
  attempts: number
  createdAt: string
  updatedAt: string
}

export interface ApplyQueueState {
  generatedAt: string
  items: ApplyQueueItem[]
}

export interface ApplyQueueInput {
  company: string
  role: string
  url: string
  jobFolder?: string
  fit: "High" | "Medium"
  kind?: ApplyQueueKind
}

const STATUSES = new Set<ApplyQueueStatus>([
  "queued",
  "applying",
  "applied",
  "blocked",
  "needs_you",
  "skipped",
])

export function emptyApplyQueue(now = new Date().toISOString()): ApplyQueueState {
  return { generatedAt: now, items: [] }
}

function isQueueItem(value: unknown): value is ApplyQueueItem {
  if (typeof value !== "object" || value === null) return false
  const item = value as Record<string, unknown>
  return (
    typeof item["id"] === "string" &&
    (item["kind"] === "job" || item["kind"] === "feed") &&
    typeof item["company"] === "string" &&
    typeof item["role"] === "string" &&
    typeof item["url"] === "string" &&
    (item["fit"] === "High" || item["fit"] === "Medium") &&
    typeof item["status"] === "string" &&
    STATUSES.has(item["status"] as ApplyQueueStatus)
  )
}

/** Read the queue; a missing or malformed file is an empty queue. */
export async function readApplyQueue(dataDir: string): Promise<ApplyQueueState> {
  try {
    const raw = await fs.readFile(path.join(dataDir, APPLY_QUEUE_FILE), "utf8")
    const parsed = JSON.parse(raw) as { generatedAt?: unknown; items?: unknown }
    if (typeof parsed.generatedAt !== "string" || !Array.isArray(parsed.items)) {
      return emptyApplyQueue()
    }
    const items: ApplyQueueItem[] = []
    for (const rawItem of parsed.items) {
      if (!isQueueItem(rawItem)) continue
      const item = rawItem as ApplyQueueItem
      items.push({
        ...item,
        attempts: typeof item.attempts === "number" ? item.attempts : 0,
        createdAt: typeof item.createdAt === "string" ? item.createdAt : parsed.generatedAt,
        updatedAt:
          typeof item.updatedAt === "string" ? item.updatedAt : parsed.generatedAt,
      })
    }
    return { generatedAt: parsed.generatedAt, items }
  } catch {
    return emptyApplyQueue()
  }
}

export async function writeApplyQueue(
  dataDir: string,
  state: ApplyQueueState,
): Promise<void> {
  const target = path.join(dataDir, APPLY_QUEUE_FILE)
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.writeFile(target, `${JSON.stringify(state, null, 2)}\n`)
}

function queueKey(item: Pick<ApplyQueueInput, "company" | "role" | "url" | "jobFolder">): string {
  const url = normalizeAppliedUrl(item.url)
  if (url !== null) return `url:${url}`
  const folder = item.jobFolder?.replaceAll("\\", "/").trim()
  if (folder !== undefined && folder !== "") return `folder:${folder}`
  return `role:${companyTitleKey({ company: item.company, title: item.role })}`
}

export function applyQueueId(
  item: Pick<ApplyQueueInput, "company" | "role" | "url" | "jobFolder">,
): string {
  return createHash("sha1").update(queueKey(item)).digest("hex").slice(0, 12)
}

/**
 * Add a High/Medium fit, deduplicated by URL, folder, or company + role.
 * Applied/skipped entries stay as they are.
 */
export function addApplyItem(
  state: ApplyQueueState,
  input: ApplyQueueInput,
  now = new Date().toISOString(),
): ApplyQueueState {
  const key = queueKey(input)
  const existing = state.items.find((item) => queueKey(item) === key)
  if (existing !== undefined) {
    if (existing.status === "applied" || existing.status === "skipped") return state
    existing.company = input.company
    existing.role = input.role
    existing.url = input.url
    existing.jobFolder = input.jobFolder ?? existing.jobFolder
    // A later High score wins over an earlier Medium.
    if (input.fit === "High") existing.fit = "High"
    existing.updatedAt = now
    state.generatedAt = now
    return state
  }
  state.items.push({
    id: applyQueueId(input),
    kind: input.kind ?? (input.jobFolder?.startsWith("feed/") === true ? "feed" : "job"),
    company: input.company,
    role: input.role,
    url: input.url,
    jobFolder: input.jobFolder,
    fit: input.fit,
    status: "queued",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  })
  state.generatedAt = now
  return state
}

export interface ApplyQueuePatch {
  status?: ApplyQueueStatus
  reason?: string
  url?: string
  jobFolder?: string
  fit?: "High" | "Medium"
}

export function updateApplyItem(
  state: ApplyQueueState,
  id: string,
  patch: ApplyQueuePatch,
  now = new Date().toISOString(),
): ApplyQueueState {
  const item = state.items.find((entry) => entry.id === id)
  if (item === undefined) return state
  if (patch.status !== undefined) {
    if (patch.status === "applying" && item.status === "queued") item.attempts += 1
    item.status = patch.status
    if (patch.status === "applied" || patch.status === "skipped") item.reason = undefined
  }
  if (patch.reason !== undefined) item.reason = patch.reason
  if (patch.url !== undefined) item.url = patch.url
  if (patch.jobFolder !== undefined) item.jobFolder = patch.jobFolder
  if (patch.fit !== undefined) item.fit = patch.fit
  item.updatedAt = now
  state.generatedAt = now
  return state
}

/** Next queued fit, High before Medium, oldest first. */
export function nextApplyItem(
  state: ApplyQueueState,
  fits: Array<"High" | "Medium"> = ["High", "Medium"],
): ApplyQueueItem | null {
  const candidates = state.items.filter(
    (item) => item.status === "queued" && fits.includes(item.fit),
  )
  candidates.sort((left, right) => {
    if (left.fit !== right.fit) return left.fit === "High" ? -1 : 1
    return left.createdAt.localeCompare(right.createdAt)
  })
  return candidates[0] ?? null
}

/**
 * Import old `pending-search.json` items that already have a job folder.
 * Feed leads are included only when they point at `feed/`.
 */
export function importPendingItems(
  state: ApplyQueueState,
  pending: PendingState,
  now = new Date().toISOString(),
): ApplyQueueState {
  const importable = new Set(["deferred", "queued", "waiting", "lead"])
  for (const item of pending.items) {
    if (item.jobFolder === undefined || item.jobFolder === "") continue
    if (!importable.has(item.stage)) continue
    if (item.stage === "lead" && !item.jobFolder.startsWith("feed/")) continue
    addApplyItem(
      state,
      {
        company: item.company,
        role: item.role,
        url: item.url,
        jobFolder: item.jobFolder,
        fit: item.fit === "High" ? "High" : "Medium",
        kind: item.jobFolder.startsWith("feed/") ? "feed" : "job",
      },
      now,
    )
  }
  return state
}

export interface ApplyQueueSummary {
  total: number
  queued: number
  applying: number
  applied: number
  blocked: number
  needsYou: number
  skipped: number
}

export function summarizeApplyQueue(state: ApplyQueueState): ApplyQueueSummary {
  const summary: ApplyQueueSummary = {
    total: state.items.length,
    queued: 0,
    applying: 0,
    applied: 0,
    blocked: 0,
    needsYou: 0,
    skipped: 0,
  }
  for (const item of state.items) {
    if (item.status === "queued") summary.queued += 1
    else if (item.status === "applying") summary.applying += 1
    else if (item.status === "applied") summary.applied += 1
    else if (item.status === "blocked") summary.blocked += 1
    else if (item.status === "needs_you") summary.needsYou += 1
    else if (item.status === "skipped") summary.skipped += 1
  }
  return summary
}

export function queueStatusLabel(status: ApplyQueueStatus): string {
  switch (status) {
    case "queued":
      return "En cola"
    case "applying":
      return "Postulando"
    case "applied":
      return "Aplicada"
    case "blocked":
      return "Bloqueada"
    case "needs_you":
      return "Necesita tu acción"
    case "skipped":
      return "Descartada"
  }
}

/**
 * Move technical blockers back to the queue for the next apply phase.
 * `needs_you` items wait for the user and are never requeued automatically.
 */
export function requeueBlocked(
  state: ApplyQueueState,
  maxAttempts = 3,
  now = new Date().toISOString(),
): number {
  let count = 0
  for (const item of state.items) {
    if (item.status === "blocked" && item.attempts < maxAttempts) {
      item.status = "queued"
      item.updatedAt = now
      count += 1
    }
  }
  if (count > 0) state.generatedAt = now
  return count
}
