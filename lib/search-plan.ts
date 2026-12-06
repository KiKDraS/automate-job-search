/**
 * Search plan — turn the user's enabled target roles into the families searched
 * by the job and feed rounds.
 *
 * The pool is `preferences.md`'s "Target roles" list. Bilingual variants are
 * aliases of one family; teaching variants are grouped into one teaching family.
 * The plan is deterministic: agents do not pick a subset of the pool.
 */
import { GUEST_PAGE_SIZE } from "./linkedin-url.ts"
import { parseTargetRoles } from "./stack-check.ts"

export const MAX_SEARCH_FAMILIES = 12

export const JOB_BUDGET = {
  pageSize: GUEST_PAGE_SIZE,
  breadthCardsPerFamily: 10,
  maxCards: 150,
  maxPostings: 5,
  depthTop: 2,
} as const

export const FEED_BUDGET = {
  breadthPostsPerFamily: 10,
  maxScrolls: 10,
  maxPosts: 90,
  maxLeads: 10,
  maxPostings: 2,
  depthTop: 2,
} as const

export type WorkMode = "remote" | "hybrid" | "on-site" | "not stated"

export interface SearchFamily {
  id: string
  label: string
  /** Primary query; aliases are fallbacks when the primary returns too little. */
  query: string
  aliases: string[]
  kind: "role" | "teaching"
}

export interface SearchPlan {
  schema: 1
  families: SearchFamily[]
  /** Families beyond MAX_SEARCH_FAMILIES; the Coach must ask what to prioritize. */
  omitted: string[]
  location: string
  workMode: WorkMode
  job: typeof JOB_BUDGET
  feed: typeof FEED_BUDGET
}

const TEACHING_TERM =
  /\b(profesor(?:a)?|docente|instructor|teacher|bootcamp|educaci[oó]n|educacion)\b/i
const WEB_TEACHING_TERM = /\b(desarrollo web|frontend|front-end)\b/i

function normalizeId(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** Split bilingual variants on a slash with spaces; "Profesor/a" stays whole. */
function splitVariants(term: string): string[] {
  return term
    .split(/\s+\/\s+/)
    .map((variant) => variant.trim())
    .filter((variant) => variant !== "")
}

function isTeaching(variants: readonly string[]): boolean {
  return variants.some((variant) => TEACHING_TERM.test(variant))
}

function pickTeachingPrimary(variants: readonly string[]): string {
  const web = variants.find((variant) => WEB_TEACHING_TERM.test(variant))
  if (web !== undefined) return web
  const programming = variants.find((variant) => /programaci[oó]n/i.test(variant))
  return programming ?? variants[0] ?? "Docente"
}

interface LocationSignals {
  location: string
  workMode: WorkMode
}

function parseLocation(preferences: string): LocationSignals {
  const line =
    preferences
      .match(/^[-*]\s*(?:locations?|ubicaci[oó]n)(?:\s*\/\s*work mode)?\s*:\s*(.+)$/im)?.[1]
      ?.trim() ?? ""

  let workMode: WorkMode = "not stated"
  if (/\b(remote|remoto)\b/i.test(line)) workMode = "remote"
  else if (/\b(hybrid|h[ií]brido)\b/i.test(line)) workMode = "hybrid"
  else if (/\b(on-?site|presencial)\b/i.test(line)) workMode = "on-site"

  const basedIn = line.match(/\bbased in\s+([A-ZÁÉÍÓÚÑ][A-Za-zÀ-ÿ\s]+)/)?.[1]?.trim()
  if (basedIn !== undefined && basedIn !== "") {
    return { location: basedIn, workMode }
  }

  const first = line.split(";")[0]?.trim() ?? ""
  const cleaned = first
    .replace(/\b(remote only|remote|remoto|hybrid|h[ií]brido|on-?site|presencial)\b/gi, "")
    .replace(/[,;].*$/, "")
    .trim()
  return { location: cleaned === "" ? "Remote" : cleaned, workMode }
}

/** Build the deterministic family plan from `preferences.md`. */
export function buildSearchPlan(preferences: string): SearchPlan {
  const roles = parseTargetRoles(preferences)
  const families: SearchFamily[] = []
  const teachingVariants: string[] = []
  const seen = new Set<string>()

  for (const role of roles) {
    const variants = splitVariants(role)
    if (variants.length === 0) continue
    if (isTeaching(variants)) {
      for (const variant of variants) {
        if (!teachingVariants.includes(variant)) teachingVariants.push(variant)
      }
      continue
    }
    const primary = variants[0] as string
    const id = normalizeId(primary)
    const existing = families.find((family) => family.id === id)
    if (existing !== undefined) {
      for (const variant of variants.slice(1)) {
        if (!existing.aliases.includes(variant)) existing.aliases.push(variant)
      }
      continue
    }
    if (seen.has(id)) continue
    seen.add(id)
    families.push({
      id,
      label: primary,
      query: primary,
      aliases: variants.slice(1),
      kind: "role",
    })
  }

  if (teachingVariants.length > 0) {
    const primary = pickTeachingPrimary(teachingVariants)
    families.push({
      id: "teaching",
      label: "Teaching",
      query: primary,
      aliases: teachingVariants.filter((variant) => variant !== primary),
      kind: "teaching",
    })
  }

  const kept = families.slice(0, MAX_SEARCH_FAMILIES)
  const omitted = families.slice(MAX_SEARCH_FAMILIES).map((family) => family.label)
  const { location, workMode } = parseLocation(preferences)
  return {
    schema: 1,
    families: kept,
    omitted,
    location,
    workMode,
    job: JOB_BUDGET,
    feed: FEED_BUDGET,
  }
}
