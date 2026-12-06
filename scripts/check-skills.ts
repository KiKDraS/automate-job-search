#!/usr/bin/env node
/**
 * check-skills — validate skills and cross-references.
 *
 * Failures (exit 1):
 *   - skill directory not lowercase kebab-case
 *   - missing SKILL.md, frontmatter, name, or description
 *   - missing `.opencode/docs/*.md` file referenced from AGENTS.md or .opencode
 *   - missing skill-local `assets/` or `references/` file
 *   - a text-producing skill or agent missing the `writing-style.md` reference
 *   - the welcome/first-run contract missing from SPEC.md, coach.md,
 *     lib/greeting.ts, lib/setup.ts, scripts/data-dir.ts, or the TUI plugin
 *   - the two-phase search contract missing from coach.md, job-scout.md,
 *     the search skills, or SPEC.md
 *
 * Warnings (exit 0):
 *   - description over the token-economy budget (~40 words)
 */
import { promises as fs } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const SKILLS_DIR = path.resolve(ROOT, ".opencode", "skills")
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const DESCRIPTION_WORD_BUDGET = 40
const DOCS_REF_PATTERN = /\.opencode\/docs\/[a-z0-9-]+\.md/g
const LOCAL_REF_PATTERN = /`((?:assets|references)\/[^`]+)`/g
const WRITING_STYLE_REF = ".opencode/docs/writing-style.md"
const TEXT_SKILLS = new Set([
  "application-email",
  "cover-letter",
  "linkedin-comment",
  "linkedin-post",
  "outreach",
  "profile-audit",
  "tailor-resume",
  "writing-style",
])
const TEXT_AGENTS = ["artifact-writer.md", "coach.md", "draft-review.md", "presence-coach.md"]

const WELCOME_CONTRACT = [
  {
    file: "lib/greeting.ts",
    anchors: [
      "GREETING_MENU",
      "GREETING_NUDGE",
      "GREETING_REFRESH",
      "`question`",
      "data-dir.ts --setup",
      "First contact",
    ],
  },
  {
    file: ".opencode/plugins/coach-greeting/tui.ts",
    anchors: ["GREETING_MENU", "GREETING_NUDGE", "GREETING_REFRESH", "isReusableWelcome"],
  },
  {
    file: ".opencode/agents/coach.md",
    anchors: [
      "## First contact",
      "`question`",
      "profile.md",
      "preferences.md",
      "needs-setup",
      "needs-language",
    ],
  },
  {
    file: "SPEC.md",
    anchors: ["## Welcome and first run", "selectable menu", "job-setup", "first run"],
  },
  {
    file: ".opencode/skills/job-setup/SKILL.md",
    anchors: ["data-dir.ts --setup", "setup readiness"],
  },
  {
    file: "scripts/data-dir.ts",
    anchors: ["--setup", "setupReadiness"],
  },
  {
    file: "lib/setup.ts",
    anchors: ["setupReadiness", "inspectSetup"],
  },
]

const SEARCH_CONTRACT = [
  {
    file: ".opencode/agents/coach.md",
    anchors: [
      "two separate rounds",
      "every lane",
      "adjacent always",
      "Never load both skills in one delegation",
      "Run both rounds before auto-apply",
      "8 full",
      "deferred",
    ],
  },
  {
    file: ".opencode/agents/job-scout.md",
    anchors: [
      "one browser phase per delegation",
      "exactly one of `job-search` or `feed-search`",
      "`## Budget`",
      "all lanes",
      "posting-<jobId>",
    ],
  },
  {
    file: ".opencode/skills/job-search/SKILL.md",
    anchors: [
      "## Budget",
      "Search every lane",
      "Adjacent always runs",
      "10 cards per lane",
      "150 cards",
      "8 full postings",
      "deferred",
      "--posted-hours",
      "--start 10",
      "--start 20",
      "matchesFamily",
      "work-mode.ts",
      "posting-<id>",
      "stackUnverified",
    ],
  },
  {
    file: ".opencode/skills/feed-search/SKILL.md",
    anchors: [
      "## Budget",
      "Search every lane",
      "adjacent always",
      "matched",
      "work-mode.ts",
      "posting-<slug>",
      "90 posts",
      "10 leads",
      "2 linked job postings",
    ],
  },
  {
    file: ".opencode/docs/fit-scoring.md",
    anchors: ["## Role shape", "client-facing", "## Work mode", "stackUnverified"],
  },
  {
    file: "lib/linkedin-url.ts",
    anchors: ["GUEST_PAGE_SIZE = 10", "isValidGuestStart", "parsePostedWindow"],
  },
  {
    file: "lib/search-plan.ts",
    anchors: [
      "buildSearchPlan",
      "JOB_BUDGET",
      "FEED_BUDGET",
      "families",
      "matchesFamily",
      "tier",
      "domain",
    ],
  },
  {
    file: "lib/work-mode.ts",
    anchors: ["detectWorkMode", "parseWorkPreference", "workModeMatches"],
  },
  {
    file: "lib/stack-check.ts",
    anchors: ["stackUnverified", "experiencia y conocimientos"],
  },
  {
    file: "lib/jobstore.ts",
    anchors: ["companyTitleKey", "filterCompanyTitleDuplicates"],
  },
  {
    file: "scripts/history.ts",
    anchors: ["filterCompanyTitleDuplicates"],
  },
  {
    file: "scripts/work-mode.ts",
    anchors: ["detectWorkMode"],
  },
  {
    file: "scripts/save-posting.ts",
    anchors: ["extracted posting is short"],
  },
  {
    file: "scripts/search-plan.ts",
    anchors: ["buildSearchPlan"],
  },
  {
    file: "SPEC.md",
    anchors: ["Two-phase search", "Profile-adaptive search", "core/adjacent"],
  },
]

function extractFrontmatter(source: string): string | null {
  if (!source.startsWith("---\n") && !source.startsWith("---\r\n")) {
    return null
  }
  const end = source.indexOf("\n---", 3)
  if (end === -1) {
    return null
  }
  return source.slice(4, end)
}

function fieldValue(frontmatter: string, field: string): string | null {
  const match = frontmatter.match(new RegExp(`^${field}:\\s*(.+)$`, "m"))
  if (!match) return null
  return (match[1] ?? "").trim().replace(/^"|"$/g, "")
}

async function listSkillIds(): Promise<string[]> {
  let entries: string[]
  try {
    entries = await fs.readdir(SKILLS_DIR)
  } catch {
    return []
  }
  const flags = await Promise.all(
    entries.map(async (entry) => {
      const stat = await fs.stat(path.join(SKILLS_DIR, entry)).catch(() => null)
      return stat?.isDirectory() ? entry : null
    }),
  )
  return flags.filter((id): id is string => id !== null)
}

async function walkMarkdown(dir: string, out: string[] = []): Promise<string[]> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walkMarkdown(full, out)
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      out.push(full)
    }
  }
  return out
}

interface AnchorContract {
  file: string
  anchors: readonly string[]
}

async function checkContract(
  label: string,
  contract: readonly AnchorContract[],
  problems: string[],
): Promise<void> {
  for (const entry of contract) {
    let source: string
    try {
      source = await fs.readFile(path.resolve(ROOT, entry.file), "utf8")
    } catch {
      problems.push(`${entry.file}: missing (${label} contract)`)
      continue
    }
    for (const anchor of entry.anchors) {
      if (!source.includes(anchor)) {
        problems.push(`${entry.file}: ${label} contract is missing \`${anchor}\``)
      }
    }
  }
}

async function main(): Promise<void> {
  const problems: string[] = []
  const warnings: string[] = []

  // ---- skills ----
  const ids = await listSkillIds()
  for (const id of ids) {
    if (!ID_PATTERN.test(id)) {
      problems.push(`${id}: directory name is not lowercase kebab-case`)
    }
    const skillFile = path.join(SKILLS_DIR, id, "SKILL.md")
    let source: string
    try {
      source = await fs.readFile(skillFile, "utf8")
    } catch {
      problems.push(`${id}: missing SKILL.md`)
      continue
    }
    const frontmatter = extractFrontmatter(source)
    if (frontmatter === null) {
      problems.push(`${id}: SKILL.md has no frontmatter block`)
      continue
    }
    if (fieldValue(frontmatter, "name") === null) {
      problems.push(`${id}: frontmatter missing \`name\``)
    }
    const description = fieldValue(frontmatter, "description")
    if (description === null) {
      problems.push(`${id}: frontmatter missing \`description\``)
    } else {
      const words = description.split(/\s+/).filter(Boolean).length
      if (words > DESCRIPTION_WORD_BUDGET) {
        warnings.push(
          `${id}: description is ${words} words (budget ~${DESCRIPTION_WORD_BUDGET}) — it is listed on every model step`,
        )
      }
    }
    const body = source.slice(source.indexOf("\n---", 3) + 4)
    for (const match of body.matchAll(LOCAL_REF_PATTERN)) {
      const ref = match[1] ?? ""
      try {
        await fs.access(path.join(SKILLS_DIR, id, ref))
      } catch {
        problems.push(`${id}: \`${ref}\` referenced but missing`)
      }
    }
    if (TEXT_SKILLS.has(id) && !source.includes(WRITING_STYLE_REF)) {
      problems.push(`${id}: missing reference to \`${WRITING_STYLE_REF}\``)
    }
  }

  // ---- text-producing agents ----
  for (const agent of TEXT_AGENTS) {
    const agentFile = path.resolve(ROOT, ".opencode", "agents", agent)
    let source: string
    try {
      source = await fs.readFile(agentFile, "utf8")
    } catch {
      problems.push(`.opencode/agents/${agent}: missing`)
      continue
    }
    if (!source.includes(WRITING_STYLE_REF)) {
      problems.push(`.opencode/agents/${agent}: missing reference to \`${WRITING_STYLE_REF}\``)
    }
  }

  // ---- docs references ----
  const files = [
    path.resolve(ROOT, "AGENTS.md"),
    path.resolve(ROOT, "SPEC.md"),
    ...(await walkMarkdown(path.resolve(ROOT, ".opencode"))),
  ]
  const seenRefs = new Set<string>()
  for (const file of files) {
    let source: string
    try {
      source = await fs.readFile(file, "utf8")
    } catch {
      continue
    }
    for (const match of source.matchAll(DOCS_REF_PATTERN)) {
      const ref = match[0]
      if (seenRefs.has(ref)) continue
      seenRefs.add(ref)
      try {
        await fs.access(path.resolve(ROOT, ref))
      } catch {
        problems.push(`${path.relative(ROOT, file)}: references \`${ref}\` but it is missing`)
      }
    }
  }

  // ---- contracts ----
  await checkContract("welcome", WELCOME_CONTRACT, problems)
  await checkContract("search", SEARCH_CONTRACT, problems)

  // ---- report ----
  if (ids.length === 0 && seenRefs.size === 0) {
    console.log(`No skills to check yet (${SKILLS_DIR} is empty or missing).`)
    return
  }
  for (const warning of warnings) console.log(`! ${warning}`)
  for (const problem of problems) console.log(`✗ ${problem}`)
  console.log(
    `${ids.length} skill(s), ${seenRefs.size} docs reference(s): ${warnings.length} warning(s), ${problems.length} problem(s).`,
  )
  if (problems.length > 0) {
    process.exitCode = 1
  }
}

await main()
