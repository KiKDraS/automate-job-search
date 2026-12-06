/**
 * LinkedIn URL construction and normalization.
 *
 * Used by job-scout when building searches and saving postings. Parameter
 * values mirror `.opencode/docs/linkedin-ui-patterns.md`; if LinkedIn changes
 * a filter, update that document and this module together.
 */

export type PostedWithin = "24h" | "48h" | "72h" | "week" | "month"
export type WorkMode = "on-site" | "remote" | "hybrid"
export type ExperienceLevel =
  | "internship"
  | "entry"
  | "associate"
  | "mid-senior"
  | "director"
  | "executive"

export interface JobSearchParams {
  keywords: string
  location?: string
  postedWithin?: PostedWithin
  /** Explicit window in hours; wins over `postedWithin` when both are set. */
  postedHours?: number
  workMode?: WorkMode
  experience?: ExperienceLevel
  easyApplyOnly?: boolean
  sortRecent?: boolean
}

const POSTED_WITHIN_HOURS: Record<PostedWithin, number> = {
  "24h": 24,
  "48h": 48,
  "72h": 72,
  week: 168,
  month: 720,
}

/** Parse a posted window: named values, `72h`, `3d`, `1w`; hours 1–720. */
export function parsePostedWindow(value: string): number | null {
  const trimmed = value.trim().toLowerCase()
  const named = POSTED_WITHIN_HOURS[trimmed as PostedWithin]
  if (named !== undefined) return named
  const match = trimmed.match(/^(\d+)([hdw])$/)
  if (match === null) return null
  const amount = Number(match[1])
  const unit = match[2]
  const hours = unit === "h" ? amount : unit === "d" ? amount * 24 : amount * 168
  return Number.isInteger(hours) && hours >= 1 && hours <= 720 ? hours : null
}

const WORK_MODE: Record<WorkMode, string> = {
  "on-site": "1",
  remote: "2",
  hybrid: "3",
}

const EXPERIENCE: Record<ExperienceLevel, string> = {
  internship: "1",
  entry: "2",
  associate: "3",
  "mid-senior": "4",
  director: "5",
  executive: "6",
}

/** Remove the LinkedIn salary facet from a URL. Null for invalid input. */
export function stripSalaryFilter(input: string): string | null {
  try {
    const url = new URL(input.trim())
    if (url.protocol !== "https:" && url.protocol !== "http:") return null
    url.searchParams.delete("f_SAL")
    return url.toString()
  } catch {
    return null
  }
}

function applySearchParams(url: URL, params: JobSearchParams): void {
  url.searchParams.set("keywords", params.keywords)
  if (params.location) url.searchParams.set("location", params.location)
  if (params.postedHours !== undefined) {
    url.searchParams.set("f_TPR", `r${params.postedHours * 3600}`)
  } else if (params.postedWithin) {
    url.searchParams.set("f_TPR", `r${POSTED_WITHIN_HOURS[params.postedWithin] * 3600}`)
  }
  if (params.workMode) url.searchParams.set("f_WT", WORK_MODE[params.workMode])
  if (params.experience) url.searchParams.set("f_E", EXPERIENCE[params.experience])
  if (params.easyApplyOnly) url.searchParams.set("f_AL", "true")
  if (params.sortRecent) url.searchParams.set("sortBy", "DD")
  // Never add f_SAL: the salary filter narrows the results and is not part of
  // this toolkit's search contract. Remove it if a copied URL carries it.
  url.searchParams.delete("f_SAL")
}

/** Build a LinkedIn Jobs search URL from structured parameters. */
export function buildJobSearchUrl(params: JobSearchParams): string {
  const url = new URL("https://www.linkedin.com/jobs/search/")
  applySearchParams(url, params)
  return url.toString()
}

export interface GuestSearchParams extends JobSearchParams {
  /** Pagination offset: 0, 10, 20… */
  start?: number
}

/** The guest API returns 10 items per page and accepts offsets in steps of 10. */
export const GUEST_PAGE_SIZE = 10

export function isValidGuestStart(start: number): boolean {
  return Number.isInteger(start) && start >= 0 && start % GUEST_PAGE_SIZE === 0
}

/**
 * Guest search API — discovery without a LinkedIn session. It has no salary
 * facet and never redirects to `/jobs/search-results/`.
 */
export function buildGuestSearchUrl(params: GuestSearchParams): string {
  const url = new URL(
    "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search",
  )
  applySearchParams(url, params)
  if (params.start !== undefined && params.start > 0) {
    url.searchParams.set("start", String(params.start))
  }
  url.searchParams.delete("f_SAL")
  return url.toString()
}

const TRACKING_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "refId",
  "trackingId",
  "trk",
  "trkInfo",
  "originalSubdomain",
  "lipi",
]

function isLinkedInHost(hostname: string): boolean {
  const host = hostname.toLowerCase()
  return host === "linkedin.com" || host.endsWith(".linkedin.com")
}

/** Extract the numeric job ID from any LinkedIn job URL form. */
export function jobIdFromUrl(input: string): string | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (!isLinkedInHost(url.hostname)) return null
  const fromPath = url.pathname.match(/\/jobs\/view\/(\d+)/)
  if (fromPath) return fromPath[1] ?? null
  const fromQuery = url.searchParams.get("currentJobId")
  if (fromQuery && /^\d+$/.test(fromQuery)) return fromQuery
  return null
}

/** Canonical form of a LinkedIn job URL, or null when it is not one. */
export function normalizeJobUrl(input: string): string | null {
  const id = jobIdFromUrl(input)
  return id === null ? null : `https://www.linkedin.com/jobs/view/${id}/`
}

/**
 * Normalize a general URL: https only, tracking parameters and fragments
 * removed, remaining query parameters sorted, no trailing slash.
 * Returns null for non-http(s) input.
 */
export function normalizeUrl(input: string): string | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  url.protocol = "https:"
  url.hash = ""
  for (const param of TRACKING_PARAMS) url.searchParams.delete(param)
  url.searchParams.sort()
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.slice(0, -1)
  }
  return url.toString()
}
