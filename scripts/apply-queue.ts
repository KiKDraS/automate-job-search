#!/usr/bin/env node
/**
 * apply-queue — inspect and update the automatic-application queue.
 *
 * Usage:
 *   npx tsx scripts/apply-queue.ts list [--json]
 *   npx tsx scripts/apply-queue.ts add --company <name> --role <role> \
 *     --url <url> [--folder <job folder>] --fit <High|Medium> [--kind job|feed]
 *   npx tsx scripts/apply-queue.ts next [--json]
 *   npx tsx scripts/apply-queue.ts update --id <id> \
 *     --status <queued|applying|applied|blocked|needs_you|skipped> [--reason <text>]
 *   npx tsx scripts/apply-queue.ts requeue-blocked
 *   npx tsx scripts/apply-queue.ts import-pending
 */
import { promises as fs } from "node:fs"
import path from "node:path"
import { resolveDataDir } from "../lib/data-dir.ts"
import { parsePendingState, PENDING_FILE } from "../lib/automation.ts"
import {
  addApplyItem,
  applyQueueId,
  importPendingItems,
  nextApplyItem,
  queueStatusLabel,
  readApplyQueue,
  requeueBlocked,
  summarizeApplyQueue,
  updateApplyItem,
  writeApplyQueue,
  type ApplyQueueStatus,
} from "../lib/apply-queue.ts"
import { fail, flagValue } from "./args.ts"

const SCRIPT = "apply-queue"
const STATUSES = new Set<ApplyQueueStatus>([
  "queued",
  "applying",
  "applied",
  "blocked",
  "needs_you",
  "skipped",
])

function required(args: string[], flag: string): string {
  const value = flagValue(SCRIPT, args, flag)
  if (value === undefined || value.trim() === "") {
    return fail(SCRIPT, `missing ${flag}`)
  }
  return value.trim()
}

async function main(): Promise<void> {
  const [command = "list", ...args] = process.argv.slice(2)
  const dataDir = resolveDataDir()

  if (command === "list") {
    const state = await readApplyQueue(dataDir)
    if (args.includes("--json")) {
      console.log(JSON.stringify(state, null, 2))
      return
    }
    const summary = summarizeApplyQueue(state)
    console.log(
      `Cola: ${summary.queued} en cola · ${summary.applied} aplicadas · ${summary.blocked} bloqueadas · ${summary.needsYou} con acción pendiente`,
    )
    for (const item of state.items) {
      console.log(
        `- [${item.fit}] ${item.company} — ${item.role} — ${queueStatusLabel(item.status)}${
          item.reason === undefined ? "" : ` (${item.reason})`
        }${item.jobFolder === undefined ? "" : ` — ${item.jobFolder}`}`,
      )
    }
    return
  }

  if (command === "add") {
    const fit = required(args, "--fit")
    if (fit !== "High" && fit !== "Medium") {
      return fail(SCRIPT, "--fit must be High or Medium")
    }
    const kind = flagValue(SCRIPT, args, "--kind")
    if (kind !== undefined && kind !== "job" && kind !== "feed") {
      return fail(SCRIPT, "--kind must be job or feed")
    }
    const state = await readApplyQueue(dataDir)
    addApplyItem(state, {
      company: required(args, "--company"),
      role: required(args, "--role"),
      url: required(args, "--url"),
      jobFolder: flagValue(SCRIPT, args, "--folder"),
      fit,
      kind,
    })
    await writeApplyQueue(dataDir, state)
    console.log(`${fit} queued: ${required(args, "--company")} — ${required(args, "--role")}`)
    return
  }

  if (command === "next") {
    const state = await readApplyQueue(dataDir)
    const item = nextApplyItem(state)
    if (item === null) {
      console.log("Cola vacía.")
      return
    }
    if (args.includes("--json")) {
      console.log(JSON.stringify(item, null, 2))
      return
    }
    console.log(`[${item.fit}] ${item.company} — ${item.role}`)
    console.log(`ID: ${item.id}`)
    console.log(`URL: ${item.url}`)
    if (item.jobFolder !== undefined) console.log(`Folder: ${item.jobFolder}`)
    return
  }

  if (command === "update") {
    const id = required(args, "--id")
    const status = required(args, "--status")
    if (!STATUSES.has(status as ApplyQueueStatus)) {
      return fail(
        SCRIPT,
        "--status must be queued, applying, applied, blocked, needs_you, or skipped",
      )
    }
    const state = await readApplyQueue(dataDir)
    const next = updateApplyItem(state, id, {
      status: status as ApplyQueueStatus,
      reason: flagValue(SCRIPT, args, "--reason"),
    })
    if (next === state && !state.items.some((item) => item.id === id)) {
      return fail(SCRIPT, `queue item not found: ${id}`)
    }
    await writeApplyQueue(dataDir, state)
    console.log(`updated ${id}: ${status}`)
    return
  }

  if (command === "requeue-blocked") {
    const state = await readApplyQueue(dataDir)
    const count = requeueBlocked(state)
    await writeApplyQueue(dataDir, state)
    console.log(`requeued ${count} blocked item(s)`)
    return
  }

  if (command === "import-pending") {
    let pending
    try {
      pending = parsePendingState(
        await fs.readFile(path.join(dataDir, PENDING_FILE), "utf8"),
      )
    } catch {
      return fail(SCRIPT, `cannot read ${path.join(dataDir, PENDING_FILE)}`)
    }
    if (pending === null) return fail(SCRIPT, "pending-search.json is invalid")
    const state = await readApplyQueue(dataDir)
    const before = state.items.length
    importPendingItems(state, pending)
    await writeApplyQueue(dataDir, state)
    const queueIds = new Set(state.items.map((item) => item.id))
    const remaining = pending.items.filter((item) => {
      if (item.jobFolder === undefined || item.jobFolder === "") return true
      return !queueIds.has(
        applyQueueId({
          company: item.company,
          role: item.role,
          url: item.url,
          jobFolder: item.jobFolder,
        }),
      )
    })
    if (remaining.length !== pending.items.length) {
      await fs.writeFile(
        path.join(dataDir, PENDING_FILE),
        `${JSON.stringify({ generatedAt: pending.generatedAt, items: remaining }, null, 2)}\n`,
      )
    }
    console.log(`imported ${state.items.length - before} item(s) into the apply queue`)
    return
  }

  return fail(
    SCRIPT,
    "usage: list | add | next | update | requeue-blocked | import-pending [flags]",
  )
}

await main()
