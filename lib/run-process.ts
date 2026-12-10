/**
 * Run a child process with a hard timeout and process-tree termination.
 *
 * `spawnSync` only kills the direct child, so an `opencode` run that leaves
 * descendants holding stdout can outlive its timeout by many minutes. This
 * helper starts the child in its own process group on POSIX and kills the
 * whole group on timeout; on Windows it uses `taskkill /T /F`.
 */
import { spawn, type ChildProcess } from "node:child_process"

export interface ProcessResult {
  status: number | null
  stdout: string
  stderr: string
  error?: Error
}

export interface RunProcessOptions {
  cwd: string
  timeoutMs: number
  env?: NodeJS.ProcessEnv
  maxBuffer?: number
  killGraceMs?: number
}

const DEFAULT_MAX_BUFFER = 20 * 1024 * 1024
const DEFAULT_KILL_GRACE_MS = 5_000

function killTree(child: ChildProcess, graceMs: number): void {
  const pid = child.pid
  if (pid === undefined) return
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" })
    return
  }
  try {
    process.kill(-pid, "SIGTERM")
  } catch {
    try {
      child.kill("SIGTERM")
    } catch {
      // already gone
    }
  }
  const killer = setTimeout(() => {
    try {
      process.kill(-pid, "SIGKILL")
    } catch {
      try {
        child.kill("SIGKILL")
      } catch {
        // already gone
      }
    }
  }, graceMs)
  killer.unref()
}

export function runProcess(
  command: string,
  args: string[],
  options: RunProcessOptions,
): Promise<ProcessResult> {
  const maxBuffer = options.maxBuffer ?? DEFAULT_MAX_BUFFER
  const graceMs = options.killGraceMs ?? DEFAULT_KILL_GRACE_MS
  return new Promise((resolve) => {
    let stdout = ""
    let stderr = ""
    let settled = false
    let timedOut = false
    let outputError: Error | undefined
    let child: ChildProcess

    const finish = (status: number | null, error?: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ status, stdout, stderr, error })
    }

    const failAndKill = (error: Error): void => {
      if (timedOut || outputError !== undefined) return
      if (error.message.includes("runtime cap")) timedOut = true
      else outputError = error
      killTree(child, graceMs)
      // If a descendant refuses to die, do not hold the runner forever.
      const fallback = setTimeout(() => finish(null, error), graceMs + 5_000)
      fallback.unref()
    }

    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      })
    } catch (error) {
      resolve({
        status: null,
        stdout,
        stderr,
        error: error instanceof Error ? error : new Error(String(error)),
      })
      return
    }

    const timer = setTimeout(() => {
      const error = new Error(`runtime cap reached after ${options.timeoutMs}ms`)
      failAndKill(error)
    }, options.timeoutMs)
    timer.unref()

    child.stdout?.setEncoding("utf8")
    child.stderr?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk
      if (stdout.length > maxBuffer) {
        failAndKill(new Error("output exceeded maxBuffer"))
      }
    })
    child.stderr?.on("data", (chunk: string) => {
      stderr += chunk
      if (stderr.length > maxBuffer) {
        failAndKill(new Error("output exceeded maxBuffer"))
      }
    })
    child.on("error", (error) => {
      finish(null, error)
    })
    child.on("close", (status) => {
      finish(status, timedOut ? new Error("runtime cap reached") : outputError)
    })
  })
}
