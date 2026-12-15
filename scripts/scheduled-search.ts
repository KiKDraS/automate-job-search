#!/usr/bin/env node
/**
 * scheduled-search — run one automated search through OpenCode.
 *
 * Called by the OS scheduler wrapper. It checks the user's data, takes a
 * lock, runs `opencode run --auto --agent coach` with the scheduled prompt,
 * writes a log, sends a native notification (with a text fallback), and
 * records the last run. It never sends messages, publishes posts, or changes
 * the repository.
 */
import { promises as fs } from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { resolveDataDir } from "../lib/data-dir.ts"
import { runProcess } from "../lib/run-process.ts"
import {
  automationReady,
  applyTimeoutMs,
  buildScheduledPrompt,
  parseAutomationConfig,
  parsePendingState,
  searchTimeoutMs,
  validateAutomationConfig,
  AUTOMATION_FILE,
  DEFAULT_AUTOMATION,
  PENDING_FILE,
  SEARCH_LOCK_FILE,
  type AutomationConfig,
  type PendingState,
  type ScheduledPhase,
} from "../lib/automation.ts"
import { readApplyQueue, requeueBlocked, summarizeApplyQueue, writeApplyQueue } from "../lib/apply-queue.ts"
import { buildNotificationCommand, formatNotificationFallback } from "../lib/notify.ts"
import { resolveOpencodePath } from "../lib/opencode-bin.ts"
import { cleanupExpiredData } from "../lib/cleanup.ts"
import { openReportInteractive } from "../lib/report-server.ts"
import { buildReportHtml, formatPendingSummary } from "../lib/report-html.ts"
import { collectReportCards } from "../lib/report-data.ts"
import { readCompanyPreferences } from "../lib/company-preferences.ts"
import { readActions } from "../lib/report-actions.ts"
import { applicationsWrittenSince, canRetryRun, classifyRunFailure, type RunFailure } from "../lib/retry.ts"
import { formatModelName, modelChain, nextModelStep } from "../lib/model-chain.ts"
import { todayIso } from "../lib/jobstore.ts"

const runtimePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const dataDir = resolveDataDir()
const reportsDir = path.join(dataDir, "reports")
const logsDir = path.join(dataDir, "logs")
const stateDir = path.join(dataDir, "state")
const lockPath = path.join(dataDir, SEARCH_LOCK_FILE)
const pinnedOpencode = process.env["JOBSEARCH_OPENCODE_BIN"]
const opencodeBin =
  pinnedOpencode !== undefined && resolveOpencodePath({ override: pinnedOpencode }) !== null
    ? pinnedOpencode
    : (resolveOpencodePath({ override: "" }) ?? "opencode")

interface RunResult {
  status: number | null
  stdout: string
  stderr: string
  error?: Error
}

interface Attempt {
  index: number
  model: string
  kind: "first" | "retry" | "fallback"
  result: RunResult
  elapsedMs: number
}

const RETRY_DELAY_MS = 60_000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function quoteWindowsArg(value: string): string {
  if (!/[\s&|<>^]/.test(value)) return value
  return `"${value.replaceAll('"', '""')}"`
}

async function runOpenCode(
  prompt: string,
  model: string,
  timeoutMs: number,
): Promise<RunResult> {
  const args = ["run", "--auto", "--agent", "coach"]
  if (model.trim() !== "") args.push("--model", model.trim())
  args.push(prompt)
  if (process.platform !== "win32") {
    return runProcess(opencodeBin, args, {
      cwd: runtimePath,
      timeoutMs,
      env: process.env,
      maxBuffer: 20 * 1024 * 1024,
    })
  }
  const command = [process.env["ComSpec"] ?? "cmd.exe"]
  const line = [opencodeBin, ...args.map(quoteWindowsArg)].join(" ")
  return runProcess(command[0] ?? "cmd.exe", ["/d", "/s", "/c", line], {
    cwd: runtimePath,
    timeoutMs,
    env: process.env,
    maxBuffer: 20 * 1024 * 1024,
  })
}

interface PhaseOutcome {
  phase: ScheduledPhase
  result: RunResult
  attempts: Attempt[]
  elapsedMs: number
  failure: RunFailure | null
  model: string
  modelsUsed: string[]
  fallbacks: number
}

async function runPhase(
  phase: ScheduledPhase,
  config: AutomationConfig,
  timeoutMs: number,
): Promise<PhaseOutcome> {
  const chain = modelChain(config)
  const attempts: Attempt[] = []
  const modelsUsed: string[] = []
  const phaseStart = Date.now()
  let index = 0
  let retryUsed = false
  let result: RunResult | null = null
  let failure: RunFailure | null = null

  while (true) {
    const model = chain[index] ?? ""
    const kind: Attempt["kind"] = retryUsed ? "retry" : index === 0 ? "first" : "fallback"
    const remainingMs = Math.max(5 * 60_000, timeoutMs - (Date.now() - phaseStart))
    const started = Date.now()
    result = await runOpenCode(
      buildScheduledPrompt(dataDir, config, { phase, retry: kind !== "first" }),
      model,
      remainingMs,
    )
    attempts.push({
      index: attempts.length + 1,
      model,
      kind,
      result,
      elapsedMs: Date.now() - started,
    })
    if (!modelsUsed.includes(model)) modelsUsed.push(model)
    failure = classifyRunFailure(result.status, result.stderr, result.error)
    if (failure === null) break

    const applicationsWritten =
      phase === "apply" ? await applicationsWrittenSince(dataDir, phaseStart) : false
    const canRetry = canRetryRun({
      status: result.status,
      elapsedMs: Date.now() - phaseStart,
      maxRuntimeMinutes: timeoutMs / 60_000,
      applicationsWritten,
    })
    const step = nextModelStep({
      failure,
      retryUsed,
      hasNextModel: index + 1 < chain.length,
      applicationsWritten,
      canRetry,
    })
    if (step === "stop") {
      if (failure === "transport" || failure === "provider") {
        console.log(
          `${phase}: ${failure} on ${formatModelName(model)}; stopping (${
            applicationsWritten ? "an application was written" : "no budget or no next model"
          }).`,
        )
      }
      break
    }
    if (step === "retry-same") {
      retryUsed = true
      console.log(
        `${phase}: ${failure} on ${formatModelName(model)}; retrying the same model once.`,
      )
      await sleep(RETRY_DELAY_MS)
      continue
    }
    index += 1
    retryUsed = false
    console.log(
      `${phase}: ${failure} on ${formatModelName(model)}; switching to ${formatModelName(
        chain[index] ?? "",
      )}.`,
    )
    await sleep(RETRY_DELAY_MS)
  }

  if (result === null) {
    result = { status: 1, stdout: "", stderr: "", error: new Error("no attempt ran") }
    failure = "exit"
  }
  return {
    phase,
    result,
    attempts,
    elapsedMs: Date.now() - phaseStart,
    failure,
    model: attempts[attempts.length - 1]?.model ?? chain[0] ?? "",
    modelsUsed,
    fallbacks: Math.max(0, modelsUsed.length - 1),
  }
}

async function notify(title: string, body: string, enabled: boolean): Promise<void> {
  if (!enabled) return
  const command = buildNotificationCommand(process.platform, title, body)
  const result = spawnSync(command.command, command.args, { encoding: "utf8" })
  if (result.error || result.status !== 0) {
    await fs.mkdir(stateDir, { recursive: true })
    await fs.appendFile(path.join(stateDir, "last-notification.txt"), formatNotificationFallback(title, body))
  }
}

async function readConfig(): Promise<AutomationConfig> {
  try {
    return parseAutomationConfig(await fs.readFile(path.join(dataDir, AUTOMATION_FILE), "utf8"))
  } catch {
    return { ...DEFAULT_AUTOMATION }
  }
}

async function writeSetupReport(missing: string[]): Promise<string> {
  await fs.mkdir(reportsDir, { recursive: true })
  const target = path.join(reportsDir, `${todayIso()}-setup-incomplete.md`)
  const body = `# Search not run — setup incomplete

Missing:

${missing.map((item) => `- ${item}`).join("\n")}

Run \`/job/setup\` to finish the missing data, then retry with \`/job/retry\`.
`
  await fs.writeFile(target, body)
  return target
}

async function main(): Promise<void> {
  try {
    await fs.access(dataDir)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`data directory unavailable: ${dataDir} (${message})`)
    console.error("Move it to a path the scheduler can read, then run /job/schedule --repair.")
    process.exitCode = 3
    return
  }

  const config = await readConfig()
  if (!config.enabled) {
    console.log("Automation is disabled; nothing to do.")
    return
  }

  const errors = validateAutomationConfig(config)
  if (errors.length > 0) {
    await fs.mkdir(reportsDir, { recursive: true })
    const target = path.join(reportsDir, `${todayIso()}-automation-invalid.md`)
    await fs.writeFile(
      target,
      `# Search not run — invalid automation config\n\n${errors.map((error) => `- ${error}`).join(
        "\n",
      )}\n\nFix it with \`/job/schedule\`.\n`,
    )
    await notify("Búsqueda diaria no ejecutada", `Configuración inválida. Reporte: ${target}`, config.notify)
    console.log(`invalid automation config: ${errors.join("; ")}`)
    process.exitCode = 2
    return
  }

  const missing = await automationReady(dataDir)
  if (missing.length > 0) {
    const report = await writeSetupReport(missing)
    await notify("Búsqueda diaria no ejecutada", `Falta configuración: ${missing.join(", ")}. Reporte: ${report}`, config.notify)
    console.log(`setup incomplete: ${missing.join(", ")}`)
    process.exitCode = 2
    return
  }

  await fs.mkdir(reportsDir, { recursive: true })
  await fs.mkdir(logsDir, { recursive: true })
  await fs.mkdir(stateDir, { recursive: true })

  try {
    const lock = JSON.parse(await fs.readFile(lockPath, "utf8")) as { startedAt?: string }
    const started = Date.parse(lock.startedAt ?? "")
    const maxAge = (config.maxRuntimeMinutes + 15) * 60 * 1000
    if (Number.isFinite(started) && Date.now() - started < maxAge) {
      console.log("Another scheduled search is running; exiting.")
      return
    }
    await fs.rm(lockPath, { force: true })
  } catch {
    // no lock
  }

  await fs.writeFile(lockPath, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`)
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const logPath = path.join(logsDir, `search-${todayIso()}-${stamp}.log`)

  try {
    let cleanupCount = 0
    try {
      const cleanup = await cleanupExpiredData(dataDir, { days: 30, apply: true })
      cleanupCount = cleanup.deleted.length
      if (cleanupCount > 0) {
        console.log(`Cleanup: deleted ${cleanupCount} expired item(s).`)
      }
      for (const failure of cleanup.failed) {
        console.error(`Cleanup failed: ${failure.path}: ${failure.reason}`)
      }
    } catch (error) {
      console.error(
        `Cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    const runStartedAt = Date.now()
    const searchTimeout = searchTimeoutMs(config)
    console.log(
      `Search phase: ${Math.round(searchTimeout / 60_000)} min; apply reserve: ${config.applyReserveMinutes} min.`,
    )
    const search = await runPhase("search", config, searchTimeout)
    const searchElapsed = Date.now() - runStartedAt
    const preApplyQueue = await readApplyQueue(dataDir)
    const requeued = requeueBlocked(preApplyQueue)
    if (requeued > 0) {
      await writeApplyQueue(dataDir, preApplyQueue)
      console.log(`Apply queue: ${requeued} blocked item(s) requeued.`)
    }
    const applyTimeout = applyTimeoutMs(config, searchElapsed)
    console.log(`Apply phase: ${Math.round(applyTimeout / 60_000)} min.`)
    const apply = await runPhase("apply", config, applyTimeout)
    const elapsed = Date.now() - runStartedAt
    const phases = [search, apply]
    const attempts = [...search.attempts, ...apply.attempts]
    const failureStatus =
      [search.result.status, apply.result.status].find(
        (status) => status !== 0 && status !== null,
      ) ?? 1
    const overallStatus =
      search.result.status === 0 && apply.result.status === 0 ? 0 : failureStatus
    const failure = search.failure ?? apply.failure
    const chain = modelChain(config)
    const chainSummary = chain.map(formatModelName).join(" → ")

    const log = [
      `# Scheduled search ${new Date().toISOString()}`,
      `Runtime: ${runtimePath}`,
      `Models: ${chainSummary}`,
      `Budgets: search ${Math.round(searchTimeout / 60_000)} min, apply ${Math.round(applyTimeout / 60_000)} min`,
      `Cleanup: ${cleanupCount} deleted`,
      `Attempts: ${attempts.length}`,
      ...phases.flatMap((phase) => [
        "",
        `# Phase ${phase.phase} — ${phase.attempts.length} attempt(s), ${Math.round(
          phase.elapsedMs / 1000,
        )}s, model ${formatModelName(phase.model)}${
          phase.fallbacks > 0 ? ` (${phase.fallbacks} fallback(s))` : ""
        }`,
        ...phase.attempts.flatMap((attempt) => [
          `# Attempt ${attempt.index} [${attempt.kind}] ${formatModelName(
            attempt.model,
          )} — exit ${attempt.result.status ?? "null"} (${Math.round(
            attempt.elapsedMs / 1000,
          )}s)`,
          attempt.result.error ? `Error: ${attempt.result.error.message}` : "",
          attempt.result.stdout,
          attempt.result.stderr,
        ]),
      ]),
    ].join("\n")
    await fs.writeFile(logPath, `${log}\n`)

    const reportPath = path.join(reportsDir, `${todayIso()}.md`)
    try {
      await fs.access(reportPath)
    } catch {
      await fs.writeFile(
        reportPath,
        `# Daily search — ${todayIso()}

The scheduled run did not finish its report. See the log:

- ${logPath}

Search: exit ${search.result.status ?? "null"}${
          search.failure === null ? "" : ` (${search.failure})`
        }
Apply: exit ${apply.result.status ?? "null"}${
          apply.failure === null ? "" : ` (${apply.failure})`
        }
`,
      )
    }

    let pendingState: PendingState | null = null
    try {
      pendingState = parsePendingState(
        await fs.readFile(path.join(dataDir, PENDING_FILE), "utf8"),
      )
    } catch {
      // no pending state
    }
    const pending = pendingState?.items.length ?? 0
    const queue = await readApplyQueue(dataDir)
    const queueSummary = summarizeApplyQueue(queue)
    const appliedThisRun = queue.items.filter(
      (item) => item.status === "applied" && Date.parse(item.updatedAt) >= runStartedAt,
    ).length

    const htmlPath = reportPath.replace(/\.md$/, ".html")
    let htmlWritten = false
    try {
      const markdown = await fs.readFile(reportPath, "utf8")
      const cards = await collectReportCards(dataDir, pendingState, reportsDir)
      const companyPreferences = await readCompanyPreferences(dataDir)
      const actionsState = await readActions(dataDir)
      const html = buildReportHtml({
        date: todayIso(),
        markdown,
        cards,
        queue,
        companyPreferences,
        actions: actionsState.actions,
        pendingEmpty: pendingState !== null && pendingState.items.length === 0,
        status: overallStatus === 0 ? "completed" : "error",
        model: `search ${formatModelName(search.model)} · apply ${formatModelName(apply.model)}`,
        reportPath,
      })
      await fs.writeFile(htmlPath, html)
      htmlWritten = true
    } catch (error) {
      console.error(
        `Report HTML failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
    const openResult =
      htmlWritten && config.openReport
        ? await openReportInteractive(dataDir, todayIso(), htmlPath)
        : false
    const opened = openResult !== false

    await fs.writeFile(
      path.join(stateDir, "last-run.json"),
      `${JSON.stringify(
        {
          finishedAt: new Date().toISOString(),
          exitCode: overallStatus,
          durationMs: elapsed,
          attempts: attempts.length,
          retried: search.attempts.length > 1 || apply.attempts.length > 1,
          failure,
          models: chain,
          phases: Object.fromEntries(
            phases.map((phase) => [
              phase.phase,
              {
                status: phase.result.status,
                durationMs: phase.elapsedMs,
                failure: phase.failure,
                attempts: phase.attempts.length,
                model: phase.model,
                modelsUsed: phase.modelsUsed,
                fallbacks: phase.fallbacks,
              },
            ]),
          ),
          cleaned: cleanupCount,
          pending,
          applied: appliedThisRun,
          queued: queueSummary.queued,
          blocked: queueSummary.blocked,
          log: logPath,
          report: reportPath,
          html: htmlPath,
          opened,
          reportMode: openResult === false ? "none" : openResult,
        },
        null,
        2,
      )}\n`,
    )

    const searchOk = search.result.status === 0
    const applyOk = apply.result.status === 0
    const report = opened ? "Reporte abierto." : `Reporte: ${htmlWritten ? htmlPath : reportPath}`
    if (overallStatus === 0) {
      const retried = search.attempts.length > 1 || apply.attempts.length > 1 ? " tras reintento" : ""
      const open = queueSummary.queued + pending
      const title = open > 0 ? `${open} pendiente(s)` : "terminada"
      const lines = [
        `Búsqueda y aplicaciones${retried}: ${appliedThisRun} aplicada(s), ${queueSummary.queued} en cola, ${queueSummary.blocked} bloqueada(s), ${pending} con acción pendiente.`,
      ]
      if (search.fallbacks + apply.fallbacks > 0) {
        lines.push(`Fallback de modelo: ${search.fallbacks + apply.fallbacks}.`)
      }
      if (pending > 0) {
        const summary = formatPendingSummary(pendingState, {
          maxItems: 2,
          maxChars: 80,
        })
        if (summary !== "") lines.push(summary)
      }
      lines.push(report)
      await notify(`Búsqueda diaria — ${title}`, lines.join("\n"), config.notify)
    } else {
      const cause = (value: RunFailure | null): string =>
        value === "timeout"
          ? "se agotó el tiempo"
          : value === "transport"
            ? "falla de conexión con el modelo"
            : value === "provider"
              ? "error del proveedor/modelo"
              : "salida con error"
      const lines = [
        `Búsqueda: ${searchOk ? "OK" : cause(search.failure)}. Aplicación: ${
          applyOk ? "OK" : cause(apply.failure)
        }.`,
        `${appliedThisRun} aplicada(s), ${queueSummary.queued} en cola, ${queueSummary.blocked} bloqueada(s), ${pending} con acción pendiente.`,
        `Log: ${logPath}`,
        report,
      ]
      await notify("Búsqueda diaria con error", lines.join("\n"), config.notify)
      process.exitCode = overallStatus
    }
  } finally {
    await fs.rm(lockPath, { force: true })
  }
}

await main()
