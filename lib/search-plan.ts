/**
 * Search plan — turn the user's enabled target roles into the lanes searched
 * by the job and feed rounds.
 *
 * Terms come from `preferences.md`. Bilingual variants are aliases; roles in
 * the same domain are grouped into a core lane and an adjacent lane. Adjacent
 * always runs; the family match check keeps the depth ranking honest.
 */
import { GUEST_PAGE_SIZE } from "./linkedin-url.ts"
import { parseTargetRoles } from "./stack-check.ts"
import { parseWorkPreference, type WorkModePreference } from "./work-mode.ts"

export const MAX_SEARCH_FAMILIES = 12

export const JOB_BUDGET = {
  pageSize: GUEST_PAGE_SIZE,
  breadthCardsPerFamily: 10,
  maxCards: 150,
  maxPostings: 8,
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

export type FamilyTier = "core" | "adjacent" | "teaching"
export type FamilyMatch = "match" | "uncertain" | "off"

export interface SearchFamily {
  id: string
  label: string
  /** Primary query; aliases are fallbacks when the primary returns too little. */
  query: string
  aliases: string[]
  /** Whole-phrase terms used to decide whether a card belongs to this lane. */
  matchTerms: string[]
  kind: "role" | "teaching"
  tier: FamilyTier
  domain: string
}

export interface SearchPlan {
  schema: 1
  families: SearchFamily[]
  /** Families beyond MAX_SEARCH_FAMILIES; the Coach must ask what to prioritize. */
  omitted: string[]
  location: string
  workMode: WorkModePreference
  job: typeof JOB_BUDGET
  feed: typeof FEED_BUDGET
}

interface DomainRule {
  id: string
  tokens: readonly string[]
}

const TEACHING_TERM =
  /\b(profesor(?:a)?|docente|instructor|teacher|bootcamp|trainer|tutor|educaci[oó]n|formaci[oó]n|capacitaci[oó]n)\b/i
const WEB_TEACHING_TERM = /\b(desarrollo web|frontend|front-end)\b/i

const DOMAIN_RULES: readonly DomainRule[] = [
  {
    id: "teaching",
    tokens: [
      "profesor",
      "docente",
      "instructor",
      "teacher",
      "bootcamp",
      "trainer",
      "tutor",
      "educación",
      "formación",
      "capacitación",
    ],
  },
  {
    id: "web",
    tokens: [
      "front-end",
      "frontend",
      "web",
      "react",
      "javascript",
      "typescript",
      "next.js",
      "nextjs",
      "vue",
      "angular",
      "full-stack",
      "fullstack",
      "ui engineer",
    ],
  },
  {
    id: "data",
    tokens: [
      "data",
      "analytics",
      "analista de datos",
      "business intelligence",
      "bi",
      "sql",
      "etl",
      "database",
    ],
  },
  {
    id: "qa",
    tokens: ["qa", "quality assurance", "quality", "sdet", "test automation", "automation engineer", "tester"],
  },
  {
    id: "design",
    tokens: ["design", "ux", "ui designer", "product design"],
  },
  {
    id: "product",
    tokens: ["product manager", "product owner", "product"],
  },
  {
    id: "ai",
    tokens: ["ai", "machine learning", "ml engineer", "llm", "data scientist", "genai"],
  },
]

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function containsTerm(text: string, term: string): boolean {
  const needle = normalizeText(term)
  if (needle === "") return false
  return ` ${normalizeText(text)} `.includes(` ${needle} `)
}

function normalizeId(value: string): string {
  return normalizeText(value).replaceAll(" ", "-")
}

function splitVariants(term: string): string[] {
  return term
    .split(/\s+\/\s+/)
    .map((variant) => variant.trim())
    .filter((variant) => variant !== "")
}

function domainFor(term: string): string {
  for (const rule of DOMAIN_RULES) {
    if (rule.tokens.some((token) => containsTerm(term, token))) return rule.id
  }
  return `role:${normalizeId(term)}`
}

function domainTokens(domain: string): readonly string[] {
  return DOMAIN_RULES.find((rule) => rule.id === domain)?.tokens ?? [domain]
}

function pickTeachingPrimary(variants: readonly string[]): string {
  const web = variants.find((variant) => WEB_TEACHING_TERM.test(variant))
  if (web !== undefined) return web
  const programming = variants.find((variant) => /programaci[oó]n/i.test(variant))
  return programming ?? variants[0] ?? "Docente"
}

function evidenceScore(term: string, profile: string): number {
  return splitVariants(term).reduce(
    (score, variant) => score + (containsTerm(profile, variant) ? 1 : 0),
    0,
  )
}

function specificityScore(term: string): number {
  return /\b(react|javascript|typescript|next|vue|angular|sdet|data|analytics|sql|ai|llm)\b/i.test(
    term,
  )
    ? 2
    : 1
}

function pickAdjacent(remaining: readonly string[], profile: string): string {
  const ranked = [...remaining].sort((left, right) => {
    const specificity = specificityScore(right) - specificityScore(left)
    if (specificity !== 0) return specificity
    const evidence = evidenceScore(right, profile) - evidenceScore(left, profile)
    if (evidence !== 0) return evidence
    return 0
  })
  return ranked[0] as string
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value !== ""))]
}

function roleLane(
  query: string,
  aliases: readonly string[],
  matchTerms: readonly string[],
  tier: "core" | "adjacent",
  domain: string,
): SearchFamily {
  return {
    id: normalizeId(query),
    label: query,
    query,
    aliases: unique(aliases),
    matchTerms: unique(matchTerms),
    kind: "role",
    tier,
    domain,
  }
}

/** Build the deterministic lane plan from `preferences.md` and `profile.md`. */
export function buildSearchPlan(preferences: string, profile = ""): SearchPlan {
  const roles = parseTargetRoles(preferences)
  const byDomain = new Map<string, string[]>()

  for (const role of roles) {
    const variants = splitVariants(role)
    if (variants.length === 0) continue
    const domain = domainFor(variants.join(" "))
    const list = byDomain.get(domain) ?? []
    list.push(role)
    byDomain.set(domain, list)
  }

  const families: SearchFamily[] = []
  for (const [domain, domainRoles] of byDomain) {
    const allVariants = unique(domainRoles.flatMap(splitVariants))
    const matchTerms = unique([...domainTokens(domain), ...allVariants])

    if (domain === "teaching") {
      const primary = pickTeachingPrimary(allVariants)
      families.push({
        id: "teaching",
        label: "Teaching",
        query: primary,
        aliases: unique(allVariants.filter((variant) => variant !== primary)),
        matchTerms,
        kind: "teaching",
        tier: "teaching",
        domain,
      })
      continue
    }

    const ranked = [...domainRoles].sort((left, right) => {
      const evidence = evidenceScore(right, profile) - evidenceScore(left, profile)
      return evidence !== 0 ? evidence : 0
    })
    const coreTerm = ranked[0] as string
    const coreVariants = splitVariants(coreTerm)
    const coreQuery = coreVariants[0] as string
    const remaining = domainRoles.filter((role) => role !== coreTerm)
    families.push(
      roleLane(coreQuery, coreVariants.slice(1), matchTerms, "core", domain),
    )

    if (remaining.length > 0) {
      const adjacentTerm = pickAdjacent(remaining, profile)
      const adjacentVariants = splitVariants(adjacentTerm)
      const adjacentQuery = adjacentVariants[0] as string
      const adjacentAliases = unique(
        remaining
          .flatMap(splitVariants)
          .filter((variant) => variant !== adjacentQuery),
      )
      families.push(
        roleLane(adjacentQuery, adjacentAliases, matchTerms, "adjacent", domain),
      )
    }
  }

  const omitted = families.slice(MAX_SEARCH_FAMILIES).map((family) => family.label)
  const { location, workMode } = parseWorkPreference(preferences)
  return {
    schema: 1,
    families: families.slice(0, MAX_SEARCH_FAMILIES),
    omitted,
    location,
    workMode,
    job: JOB_BUDGET,
    feed: FEED_BUDGET,
  }
}

/**
 * Whether a card title belongs to a lane. Teaching is strict; a role lane
 * marks generic engineering titles as uncertain, and off when no term matches.
 */
export function matchesFamily(title: string, family: SearchFamily): FamilyMatch {
  const text = normalizeText(title)
  if (family.matchTerms.some((term) => containsTerm(title, term))) return "match"
  if (family.kind === "teaching") return "off"
  if (/\b(engineer|developer|software|analista|analyst|consultant|architect)\b/.test(text)) {
    return "uncertain"
  }
  return "off"
}
