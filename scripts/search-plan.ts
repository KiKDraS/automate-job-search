#!/usr/bin/env node
/**
 * search-plan — print the deterministic family plan for a search round.
 *
 * Usage:
 *   npx tsx scripts/search-plan.ts
 *
 * Reads <data dir>/preferences.md. The job and feed skills use the same plan:
 * every enabled target family, with aliases and both budgets. The plan is
 * capped at 12 families; the omitted list tells the Coach what to prioritize.
 */
import { promises as fs } from "node:fs"
import path from "node:path"
import { resolveDataDir } from "../lib/data-dir.ts"
import { buildSearchPlan } from "../lib/search-plan.ts"
import { fail } from "./args.ts"

const SCRIPT = "search-plan"

const dataDir = resolveDataDir()
let preferences: string
try {
  preferences = await fs.readFile(path.join(dataDir, "preferences.md"), "utf8")
} catch {
  fail(SCRIPT, `preferences.md not found in ${dataDir}`)
}
const profile = await fs.readFile(path.join(dataDir, "profile.md"), "utf8").catch(() => "")

const plan = buildSearchPlan(preferences, profile)
if (plan.families.length === 0) {
  fail(SCRIPT, "no target roles in preferences.md; run job-setup first")
}
if (plan.omitted.length > 0) {
  console.error(
    `search-plan: ${plan.omitted.length} family(ies) omitted over the cap: ${plan.omitted.join("; ")}`,
  )
}
console.log(JSON.stringify(plan, null, 2))
