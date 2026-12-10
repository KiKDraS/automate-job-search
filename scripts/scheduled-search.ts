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
import {
  automationReady,
  buildScheduledPrompt,
  parseAutomationConfig,
  parsePendingState,
  validateAutomationConfig,
  AUTOMATION_FILE,
  DEFAULT_AUTOMATION,
  PENDING_FILE,
  SEARCH_LOCK_FILE,
  type AutomationConfig,
  type PendingState,
} from "../lib/automation.ts"
import { buildNotificationCommand, formatNotificationFallback } from "../lib/notify.ts"
import { resolveOpencodePath } from "../lib/opencode-bin.ts"
import { cleanupExpiredData } from "../lib/cleanup.ts"
import { openReportInteractive } from "../lib/report-server.ts"
import { buildReportHtml, formatPendingSummary } from "../lib/report-html.ts"
import { collectReportCards } from "../lib/report-data.ts"
import { readCompanyPreferences } from "../lib/company-preferences.ts"
import { readActions } from "../lib/report-actions.ts"
import { applicationsWrittenSince, canRetryRun, classifyRunFailure, isTransportFailure } from "../lib/retry.ts"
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

function runOpenCode(
  prompt: string,
  config: AutomationConfig,
  timeoutMs = config.maxRuntimeMinutes * 60_000,
): RunResult {
  const args = ["run", "--auto", "--agent", "coach"]
  if (config.model.trim() !== "") args.push("--model", config.model.trim())
  args.push(prompt)
  const options = {
    cwd: runtimePath,
    encoding: "utf8" as const,
    timeout: timeoutMs,
    maxBuffer: 20 * 1024 * 1024,
  }
  if (process.platform !== "win32") {
    const result = spawnSync(opencodeBin, args, options)
    return {
      status: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      error: result.error,
    }
  }
  const command = [process.env["ComSpec"] ?? "cmd.exe"]
  const line = [opencodeBin, ...args.map(quoteWindowsArg)].join(" ")
  const result = spawnSync(command[0] ?? "cmd.exe", ["/d", "/s", "/c", line], options)
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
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
  const startedAt = Date.now()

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

    const prompt = buildScheduledPrompt(dataDir, config)
    const attempts: Attempt[] = []
    let result = runOpenCode(prompt, config)
    let elapsed = Date.now() - startedAt
    attempts.push({ index: 1, result, elapsedMs: elapsed })

    if (isTransportFailure(result.stderr, result.error)) {
      const applicationsWritten = await applicationsWrittenSince(dataDir, startedAt)
      const retry = canRetryRun({
        status: result.status,
        elapsedMs: elapsed,
        maxRuntimeMinutes: config.maxRuntimeMinutes,
        applicationsWritten,
      })
      if (retry) {
        console.log("Transport error; retrying once in 60 seconds.")
        await sleep(RETRY_DELAY_MS)
        const remainingMs = Math.max(
          5 * 60_000,
          config.maxRuntimeMinutes * 60_000 - (Date.now() - startedAt),
        )
        result = runOpenCode(buildScheduledPrompt(dataDir, config, { retry: true }), config, remainingMs)
        elapsed = Date.now() - startedAt
        attempts.push({ index: 2, result, elapsedMs: elapsed })
      } else {
        console.log(
          "Transport error; not retrying because an application was written or the runtime budget is spent.",
        )
      }
    }

    const log = [
      `# Scheduled search ${new Date().toISOString()}`,
      `Runtime: ${runtimePath}`,
      `Model: ${config.model === "" ? "OpenCode default" : config.model}`,
      `Cleanup: ${cleanupCount} deleted`,
      `Attempts: ${attempts.length}`,
      ...attempts.flatMap((attempt) => [
        "",
        `# Attempt ${attempt.index} — exit ${attempt.result.status ?? "null"} (${Math.round(
          attempt.elapsedMs / 1000,
        )}s)`,
        attempt.result.error ? `Error: ${attempt.result.error.message}` : "",
        attempt.result.stdout,
        attempt.result.stderr,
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

Attempts: ${attempts.length}
Exit code: ${result.status ?? "null"}
${result.error ? `Error: ${result.error.message}` : ""}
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
        companyPreferences,
        actions: actionsState.actions,
        pendingEmpty: pendingState !== null && pendingState.items.length === 0,
        status: result.status === 0 ? "completed" : "error",
        model: config.model === "" ? "OpenCode default" : config.model,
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
    const failure = classifyRunFailure(result.status, result.stderr, result.error)

    await fs.writeFile(
      path.join(stateDir, "last-run.json"),
      `${JSON.stringify(
        {
          finishedAt: new Date().toISOString(),
          exitCode: result.status,
          durationMs: elapsed,
          attempts: attempts.length,
          retried: attempts.length > 1,
          failure,
          cleaned: cleanupCount,
          pending,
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

    if (result.status === 0) {
      const retried = attempts.length > 1 ? " tras reintento" : ""
      const title =
        pending > 0
          ? `Búsqueda diaria — ${pending} pendiente(s)`
          : "Búsqueda diaria terminada"
      const lines = [
        `Run${retried} terminado${
          pending > 0 ? ` con ${pending} pendiente(s)` : " sin pendientes"
        }.`,
      ]
      if (pending > 0) {
        const summary = formatPendingSummary(pendingState, {
          maxItems: 2,
          maxChars: 80,
        })
        if (summary !== "") lines.push(summary)
      }
      lines.push(
        opened ? "Reporte abierto." : `Reporte: ${htmlWritten ? htmlPath : reportPath}`,
      )
      await notify(title, lines.join("\n"), config.notify)
    } else {
      const cause =
        failure === "timeout"
          ? "se agotó el tiempo máximo"
          : failure === "transport"
            ? "falla de conexión con el modelo"
            : "salida con error"
      const attemptsLabel =
        attempts.length > 1 ? `${attempts.length} intentos` : "1 intento"
      const report = opened ? "Reporte abierto." : `Reporte: ${htmlWritten ? htmlPath : reportPath}`
      await notify(
        "Búsqueda diaria con error",
        `Causa: ${cause}. ${attemptsLabel}.\nLog: ${logPath}\n${report}`,
        config.notify,
      )
      process.exitCode = result.status ?? 1
    }
  } finally {
    await fs.rm(lockPath, { force: true })
  }
}

await main()
