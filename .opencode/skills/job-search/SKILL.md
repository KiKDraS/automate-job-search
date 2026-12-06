---
name: Job Search
description: "Search LinkedIn for new jobs matching preferences, published in the last 48 hours, score fit, dedupe against history, and save postings. Use for daily or ad-hoc searches. Not for first-time setup (use job-setup)."
---

# Job Search

Runs a search end-to-end and returns a compact shortlist to Coach. Follow the
steps in order; use the exact commands.

## Prerequisites

- `profile.md` and `preferences.md` exist in the data directory. If not, stop
  and tell Coach to run `job-setup` first.
- Browser: the first run opens a window where the user logs into LinkedIn
  manually (`browser-setup.md`). Guest discovery works without a session; the
  login is only for opening a job and applying. If a login wall appears while
  applying, stop and report "login required" — never attempt credentials or
  bypasses.

## Token discipline

- ONE `execute` call per browser step: navigate + extract together, return
  only compact JSON. Never let page snapshots enter the conversation.
- Posting bodies go to files via the `filename` parameter, never into context.
- Never read `job-history.md`; use `scripts/history.ts`.

## Budget

- Run `npx tsx scripts/search-plan.ts` once. It returns the lanes
  (core, adjacent, teaching), their `matchTerms`, location, work mode, and the
  budgets below.
- Search every lane. **Adjacent always runs**; do not cap at four terms and do
  not drop a lane without telling Coach. `omitted` means the pool is over the
  12-lane cap and the user must prioritize.
- Window: use `--posted-hours <window>` from Coach/`automation.md` (or
  `--posted 72h`, `3d`, `1w`). `f_TPR` is the window. Never drop a card by
  comparing its calendar date: if the relative label is clearly older than the
  window plus one day, mark it `windowUncertain` and report it.
- Breadth first: page 1 of every lane, max 10 cards per lane.
- Depth second: page the two lanes with the most **matched** new cards or
  Medium/High fits round-robin at offsets 10, 20, 30… until each is exhausted or
  the 150-card total is used.
- Family match: tag every card with `matchesFamily`. A lane with 0 matches is
  empty and gets no depth. Off-family Low cards do not count for that lane;
  off-family Medium/High cards are still saved and reported.
- Max 150 cards, 8 full postings. If more than 8 postings qualify, save the
  first 8 and mark the rest `deferred`.
- Aliases: if a lane has fewer than 5 matched cards, try its first alias once;
  report the alias used. A lane with 0 matches after aliases is empty.
- A budget cap is a hard stop. Stop at the first of: all lanes covered, 150
  cards, 8 postings, both depth lanes exhausted, or a 429/999/login wall.
  Report per-lane counts and the `candidates.json` path; never restart.

## Steps

### 1. Resolve paths and load context

- Data directory: `npx tsx scripts/data-dir.ts` (once per run).
- Run `npx tsx scripts/search-plan.ts` once. It prints the families, location,
  work mode, and both budgets. Use those families; do not re-derive a smaller
  set.
- Read `preferences.md` and `profile.md` once (they are small).
- Read `Excluded companies` in `preferences.md` and run
  `npx tsx scripts/company.ts excluded`; drop those companies before scoring,
  saving, or applying. The JSON overlay is the report's per-company setting.

### 2. Build guest search URLs

Discovery uses the **guest search API**, not the authenticated
`/jobs/search/` page. The guest API has no session, no salary facet, and does
not redirect to `/jobs/search-results/`.

For each lane in the plan, within the budget:

    npx tsx scripts/linkedin.ts guest-search-url --keywords "<lane.query>" \
      --location "<plan.location>" --posted-hours "<window>" --mode "<plan.workMode>" --recent --start 0

`<window>` is the run's search window in hours (from `automation.md`, or the
manual search plan); `--posted 72h`/`3d`/`1w` also work. `--posted-hours` wins
when both are present.

Pass `--mode` only when the plan's work mode is `remote`, `hybrid`, or
`on-site`; omit it when it is `not stated`. The facet is advisory: verify the
card and the posting body.

If a lane has fewer than 5 **matched** cards, run the same URL once with its
first alias. A lane with 0 matches after aliases is empty.

Do not drop a card because `postedAt` is a day older. The window is already in
`f_TPR`; a card that looks slightly older is `windowUncertain`, not discarded.

Paginate with `--start 10`, `--start 20`, `--start 30`… for the two depth
lanes, round-robin, after the breadth pass. Stop when a lane returns an empty
page, at the total 150-card cap, at 8 postings, or on HTTP 429/999. Do not use
`search-url` for discovery; the authenticated search UI is only for opening a
job and applying.

Never add `f_SAL`: the builder deletes it and the guest endpoint does not have
a salary facet. If a copied URL carries it, run `linkedin.ts clean-url`; if it
returns after one retry, stop and report instead of using the authenticated
search page.

### 3. Extract candidates from the guest API

Navigate to the guest URL. The API returns list items with a job ID, title,
company, location, posted time, and a `/jobs/view/<id>` link. One `execute`
call per page:

```js
const searchUrl = URL
await tools.playwright.browser_navigate({ url: searchUrl })
const result = await tools.playwright.browser_evaluate({
  function: `() => {
    const items = Array.from(document.querySelectorAll('li')).filter((li) =>
      li.querySelector('.base-search-card__title')
    )
    const cards = items.slice(0, 10).map((el) => {
      const link = el.querySelector("a.base-card__full-link, a[href*='/jobs/view/']")
      const urn = el.querySelector('[data-entity-urn]')?.getAttribute('data-entity-urn') || ''
      const href = link?.href || ''
      const id = (href.match(/\\/jobs\\/view\\/(\\d+)/) || urn.match(/(\\d+)$/) || [])[1] || null
      const text = (selector) => (el.querySelector(selector)?.innerText || '').trim()
      return {
        id,
        url: id ? 'https://www.linkedin.com/jobs/view/' + id + '/' : href,
        title: text('.base-search-card__title'),
        company: text('.base-search-card__subtitle'),
        location: text('.job-search-card__location'),
        posted: text('time'),
        postedAt: el.querySelector('time')?.getAttribute('datetime') || '',
        href
      }
    }).filter((card) => card.title)
    return { cards, total: items.length }
  }`
})
return result
```

Every guest page returns 10 cards; keep all of them.

If the API returns 0 cards, report "guest search empty" and stop. If it returns
429/999 or a login/challenge page, report "guest search blocked" and stop; do
not retry more than once. Keep cards without an ID in `unresolved` with title,
company, and href. Do not click cards; the guest cards expose the ID or a
`/jobs/view/<id>` link.

Do not drop a listing because `postedAt` has only a date. The guest query already
applied `f_TPR`; if the relative label is clearly older than the window plus a
day, mark it `windowUncertain` and report it. Never use a calendar-day cut.

### 4. Dedupe and count

The guest extraction returns `{ cards, total }` per page:

- `seen`: total cards read across pages, before dedupe.
- `resolved`: cards with a numeric job ID, canonicalized to
  `https://www.linkedin.com/jobs/view/<id>/`.
- `unresolved`: cards with no ID; keep title, company, `href`, and the reason.

Merge pages, dedupe by job ID, then write only the `resolved` array to
`<data dir>/.tmp/candidates.json` (JSON array). Each record must include
`title`, `company`, `location`, and the canonical `url`
(`https://www.linkedin.com/jobs/view/<id>/`); `history.ts filter` reads those
fields, then:

    npx tsx scripts/history.ts filter --file <data dir>/.tmp/candidates.json

The output is a JSON array with only new candidates. `filter` drops jobs
already in `job-history.md` and any job already present in `applications.md`
(by URL or company+role), even when it has no `applied.md`. For remote-only,
it also collapses city variants with the same company+title; for hybrid or
on-site, location stays part of the identity. Compute:

- `new` = length of the filtered array.
- `duplicates` = `resolved.length - new` (includes city variants and applied).
- `unresolved` = the extraction's unresolved list.

If `resolved` is empty: report "no resolvable jobs" with `seen` and
`unresolved`, and stop. If the filtered array is empty: report "no new jobs"
with `seen`, `new: 0`, `duplicates`, and `unresolved`, and stop.

### 5. Score fit

Score each new candidate per `.opencode/docs/fit-scoring.md` using
preferences and profile: High / Medium / Low plus a one-line why. Score from
listing data first; do not open postings yet.

Tag each card against its lane. A card is `match` when its title contains one
of the lane's `matchTerms`; `off` when none match and it has no generic role
word; `uncertain` when the only signal is `engineer`, `developer`, `software`,
`analyst`, or `consultant` (this is the `matchesFamily` rule). A lane with 0
matches is empty and gets no depth.
Off-family Low cards do not count for that lane; off-family Medium/High cards
are still saved and reported.

If the plan's work mode is `remote` and the card text says hybrid or on-site,
mark it `offMode` and skip it. If the location is only a city, keep it for the
posting-body check in step 6; do not assume remote.

### 6. Save postings as you go (High and Medium fits)

Open at most 8 postings. If more High/Medium fits qualify, save the first 8
and list the rest as `deferred` with title, company, location, URL, fit, and
why. Do not open or append deferred fits.

One posting at a time: never extract or save two postings in parallel. A unique
temp file per job avoids the shared `posting.txt` race. The page function must
return the full `innerText`; never slice, preview, or summarize it.

```js
const nav = await tools.playwright.browser_navigate({
  url: `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${JOB_ID}`
})
const r = await tools.playwright.browser_evaluate({
  function: "() => document.querySelector('.show-more-less-html__markup, .jobs-description__content, .jobs-box__html-content, article')?.innerText ?? ''",
  filename: `.playwright-mcp/posting-${JOB_ID}.txt`
})
return "saved"
```

If the guest body is empty, open the canonical `/jobs/view/<id>/` URL in the
authenticated browser and try the same extraction with the same unique file.
If it shows a login wall or is gone, note it and continue. Save each one as soon
as it is confirmed — do not wait for the whole list.

Before moving it into the folder, check work mode:

    npx tsx scripts/work-mode.ts --file .playwright-mcp/posting-<id>.txt

If the plan is remote-only and the output is `hybrid` or `on-site`, mark the
card `offMode`, do not save it, and continue. `not stated` is not a match:
review the body or ask Coach.

Then move it into the job folder (never read the file yourself):

    npx tsx scripts/save-posting.ts --file .playwright-mcp/posting-<id>.txt --company "<company>" --role "<role>" --url "https://www.linkedin.com/jobs/view/<id>/"

If the script warns that the body is short, re-extract the full text before
scoring. Use the canonical `/jobs/view/<id>/` URL, not the guest API endpoint,
so dedupe and applications.md keep one identity per job.

Then run the adaptive stack check before calling the fit High:

    npx tsx scripts/stack-check.ts --posting <job folder>/posting.md --profile <data dir>/profile.md --preferences <data dir>/preferences.md

If it exits with "no ## Stack section", stop and tell Coach to confirm the
user's stack with `job-setup`. Never guess a stack.

If the output has `stackUnverified: true`, read the posting and list the
required technologies manually. High is allowed only after that manual
verification; otherwise cap at Medium and report `stackUnverified`.

The script merges the optional local catalog at
`<data dir>/tech-catalog.json`. `candidates` are terms the catalog does not
know: report them so Coach can ask the user, but do not treat them as gaps.

If `requiredNotInStack` includes the posting's primary stack, note the gap;
do not claim it in the resume. A Medium fit is still eligible for automatic
application. The check is advisory; the fit scorer decides.

If a posting shows a login wall or is gone, note it and continue.

### 7. Append history (saved and deferred)

Use the records from step 4's `filter` output — not the raw candidate list.
Exclude only `deferred` High/Medium fits: leaving them out of `job-history.md`
lets the next search open them; `history.ts filter` would otherwise drop them
before they get a folder. Append the saved/opened candidates and the
Low/unresolved ones.

Write `<data dir>/.tmp/section.json`:

```json
{ "terms": "<search terms>", "records": [
  { "title": "...", "company": "...", "location": "...", "salary": "not stated", "fit": "High", "notes": "<one-line why>" }
] }
```

Then:

    npx tsx scripts/history.ts append --file <data dir>/.tmp/section.json

`append` also drops duplicates already in history or repeated in the section,
and reports how many it skipped. If it skips rows, that is expected — do not
retry them or re-add them by hand.

### 8. Report (compact)

Return to Coach:

- Lanes used (core/adjacent/teaching), aliases tried, and guest API URLs
  (`start` pages).
- Per lane: cards, matched, off-family, new, saved, depth pages, and whether it
  was exhausted, empty, or stopped by a cap.
- Counts: `seen`, `resolved`, `new`, `duplicates`, `unresolved`, `offMode`,
  `windowUncertain`, and High/Medium/Low.
- Unresolved IDs: title — company — `href` or card selector — reason. If none,
  say "none".
- Shortlist rows for High and Medium fits: role — company — location — job
  URL — why — folder path. Canonicalize each URL first with
  `npx tsx scripts/linkedin.ts normalize-job "<url>"`, and include the
  employer URL when one was resolved. Both fits are eligible for automatic
  application.
- Anything skipped or failed (login walls, missing postings, off-mode cards).
- Stack check for each saved fit: `requiredNotInStack`, `optionalNotInStack`,
  `mentionedNotInStack`, `stackUnverified`, and `candidates`; a missing primary
  stack belongs in the why. `mentionedNotInStack` is context, not automatically
  required.
- Deferred High/Medium: title — company — location — URL — fit — why. Do not
  save a folder or append them to history; Coach adds them to
  `pending-search.json` with `stage: "deferred"`.
- If you hit the budget or step limit, report the partial result: what is
  saved, what is deferred or missing, and the `candidates.json` path. Do not
  restart the search.
- Verify saved folders with `read`/`glob`. Never re-run `save-posting` just
  to check a folder.

No raw page text. No posting bodies.
