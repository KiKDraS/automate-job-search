#!/usr/bin/env node
/**
 * linkedin — deterministic LinkedIn URL helpers (wraps lib/linkedin-url.ts).
 *
 * Usage:
 *   npx tsx scripts/linkedin.ts search-url --keywords "<terms>" [--location "<place>"]
 *     [--posted 24h|48h|72h|3d|1w|week|month] [--posted-hours 1..720]
 *     [--mode on-site|remote|hybrid]
 *     [--level internship|entry|associate|mid-senior|director|executive]
 *     [--easy-apply] [--recent]
 *   npx tsx scripts/linkedin.ts guest-search-url --keywords "<terms>"
 *     [--location "<place>"] [--posted 24h|48h|72h|3d|1w|week|month]
 *     [--posted-hours 1..720] [--mode on-site|remote|hybrid] [--level ...]
 *     [--easy-apply] [--recent] [--start 0|10|20|30…]
 *
 *   npx tsx scripts/linkedin.ts job-id <url>
 *   npx tsx scripts/linkedin.ts normalize-job <url>
 *   npx tsx scripts/linkedin.ts clean-url <url>
 */
import {
  buildGuestSearchUrl,
  buildJobSearchUrl,
  isValidGuestStart,
  jobIdFromUrl,
  normalizeJobUrl,
  parsePostedWindow,
  stripSalaryFilter,
  type ExperienceLevel,
  type GuestSearchParams,
  type JobSearchParams,
  type WorkMode,
} from "../lib/linkedin-url.ts"
import { fail, valueAfter } from "./args.ts"

const SCRIPT = "linkedin"

const MODES: readonly string[] = ["on-site", "remote", "hybrid"]
const LEVELS: readonly string[] = [
  "internship",
  "entry",
  "associate",
  "mid-senior",
  "director",
  "executive",
]

function searchUrl(args: string[], guest: boolean): void {
  const params: GuestSearchParams = { keywords: "" }
  for (let i = 0; i < args.length; i++) {
    const flag = args[i]
    if (flag === undefined) break
    switch (flag) {
      case "--keywords":
        params.keywords = valueAfter(SCRIPT, args, i, flag)
        i++
        break
      case "--location":
        params.location = valueAfter(SCRIPT, args, i, flag)
        i++
        break
      case "--posted": {
        const value = valueAfter(SCRIPT, args, i, flag)
        const hours = parsePostedWindow(value)
        if (hours === null) {
          return fail(
            SCRIPT,
            `invalid --posted: ${value} (24h|48h|72h|3d|1w|week|month)`,
          )
        }
        params.postedHours = hours
        i++
        break
      }
      case "--posted-hours": {
        const value = valueAfter(SCRIPT, args, i, flag)
        const hours = Number(value)
        if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
          return fail(SCRIPT, `invalid --posted-hours: ${value} (1..720)`)
        }
        params.postedHours = hours
        i++
        break
      }
      case "--mode": {
        const value = valueAfter(SCRIPT, args, i, flag)
        if (!MODES.includes(value)) return fail(SCRIPT, `invalid --mode: ${value} (${MODES.join("|")})`)
        params.workMode = value as WorkMode
        i++
        break
      }
      case "--level": {
        const value = valueAfter(SCRIPT, args, i, flag)
        if (!LEVELS.includes(value)) return fail(SCRIPT, `invalid --level: ${value} (${LEVELS.join("|")})`)
        params.experience = value as ExperienceLevel
        i++
        break
      }
      case "--easy-apply":
        params.easyApplyOnly = true
        break
      case "--recent":
        params.sortRecent = true
        break
      case "--start": {
        if (!guest) return fail(SCRIPT, "--start is only valid for guest-search-url")
        const value = valueAfter(SCRIPT, args, i, flag)
        const start = Number(value)
        if (!isValidGuestStart(start)) {
          return fail(SCRIPT, `invalid --start: ${value} (0, 10, 20, 30, …)`)
        }
        params.start = start
        i++
        break
      }
      default:
        return fail(SCRIPT, `unknown flag: ${flag}`)
    }
  }
  if (params.keywords.trim() === "") {
    return fail(SCRIPT, "--keywords is required")
  }
  console.log(guest ? buildGuestSearchUrl(params) : buildJobSearchUrl(params as JobSearchParams))
}

function main(): void {
  const [command, ...args] = process.argv.slice(2)
  if (command === "search-url" || command === "guest-search-url") {
    searchUrl(args, command === "guest-search-url")
    return
  }
  if (command === "job-id" || command === "normalize-job" || command === "clean-url") {
    const url = args[0]
    if (url === undefined) return fail(SCRIPT, `usage: ${command} <url>`)
    if (command === "job-id") {
      const id = jobIdFromUrl(url)
      if (id === null) return fail(SCRIPT, "not a LinkedIn job URL")
      console.log(id)
      return
    }
    if (command === "clean-url") {
      const cleaned = stripSalaryFilter(url)
      if (cleaned === null) return fail(SCRIPT, "not an http(s) URL")
      console.log(cleaned)
      return
    }
    const normalized = normalizeJobUrl(url)
    if (normalized === null) return fail(SCRIPT, "not a LinkedIn job URL")
    console.log(normalized)
    return
  }
  return fail(
    SCRIPT,
    "usage: search-url | guest-search-url | job-id <url> | normalize-job <url> | clean-url <url>",
  )
}

main()
