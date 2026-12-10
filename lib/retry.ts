/**
 * Retry policy for scheduled runs.
 *
 * A model/provider connection reset can kill a run after minutes of work. One
 * retry is safe when the failed attempt did not submit an application and
 * enough of the runtime budget remains.
 */
import { promises as fs } from "node:fs"
import path from "node:path"
import { parseAppliedMarkdown } from "./apply.ts"

const TRANSPORT_MARKERS = [
  "econnreset",
  "socket connection was closed unexpectedly",
  "etimedout",
  "econnrefused",
  "eai_again",
  "enotfound",
  "fetch failed",
  "network error",
]

/** True when the failure looks like a dropped model/provider connection. */
export function isTransportFailure(stderr: string, error?: Error): boolean {
  const text = `${stderr}\n${error?.message ?? ""}`.toLowerCase()
  return TRANSPORT_MARKERS.some((marker) => text.includes(marker))
}

/** How the runner should classify a failed attempt for logs and reports. */
export type RunFailure = "timeout" | "transport" | "exit"

export function classifyRunFailure(
  status: number | null,
  stderr: string,
  error?: Error,
): RunFailure | null {
  if (status === 0) return null
  const message = `${stderr}\n${error?.message ?? ""}`.toLowerCase()
  if (message.includes("runtime cap")) return "timeout"
  if (message.includes("spawnsync") && message.includes("etimedout")) return "timeout"
  if (isTransportFailure(stderr, error)) return "transport"
  return "exit"
}

export interface RetryDecision {
  status: number | null
  elapsedMs: number
  maxRuntimeMinutes: number
  applicationsWritten: boolean
}

/**
 * A retry needs a failed attempt, no automatic submission, and enough budget
 * left. The reserve is 20 minutes, capped at half the configured runtime so a
 * short cap still retries.
 */
export function canRetryRun(decision: RetryDecision): boolean {
  if (decision.status === 0) return false
  if (decision.applicationsWritten) return false
  const budgetMs = decision.maxRuntimeMinutes * 60_000
  const remainingMs = budgetMs - decision.elapsedMs
  const reserveMs = Math.min(20 * 60_000, budgetMs / 2)
  return remainingMs >= reserveMs
}

/**
 * True when an automatic application was written after `since`. Manual
 * records (`Source: user` or `Status: submitted (manual)`) never block a
 * retry. Every apply flow also writes `jobs/<folder>/applied.md`; the
 * consolidated `applications.md` index alone is not a submission signal.
 */
export async function applicationsWrittenSince(
  dataDir: string,
  since: number,
): Promise<boolean> {
  const jobsDir = path.join(dataDir, "jobs")
  const entries = await fs.readdir(jobsDir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const file = path.join(jobsDir, entry.name, "applied.md")
    const stat = await fs.stat(file).catch(() => null)
    if (stat === null || stat.mtimeMs < since) continue
    const source = await fs.readFile(file, "utf8").catch(() => "")
    const applied = parseAppliedMarkdown(source)
    if (applied === null) return true
    if (applied.source?.trim().toLowerCase() === "user") continue
    if (applied.status.toLowerCase().includes("(manual)")) continue
    return true
  }
  return false
}
