# Data Directory

All personal job-search data lives outside the repository, in one directory.

## Resolution

1. `JOBSEARCH_HOME` environment variable, if set (absolute path) — advanced
   setups.
2. The user config file (`~/.config/opencode/jobsearch.json`), written by
   `jobsearch_set_data_dir`.
3. `~/.jobsearch` otherwise — resolved with `os.homedir()`, so it works on
   macOS, Linux, and Windows (`%USERPROFILE%\.jobsearch`).

`npx tsx scripts/data-dir.ts` prints the resolved path, its source (`env`,
`config`, or `default`), and its safety (`safe` or `protected`). `default`
means the user has not chosen yet: first contact asks (language first, then the
location) and records the answer — including the default — via
`jobsearch_set_data_dir`.

`npx tsx scripts/data-dir.ts --setup` also reports setup readiness:
`ready`, `needs-language`, or `needs-setup`, plus whether `language.md`,
`profile.md`, and `preferences.md` exist. First contact uses it to lead with
setup on a first run instead of guessing.

The canonical implementation is `lib/data-dir.ts`. Scripts and skills use it;
never hand-build the path.

## Layout

```text
<data dir>/
├── resume/                    # source resume files (PDF) + extracted base.txt
├── profile.md                 # approved work-history profile (stack, roles, achievements)
├── preferences.md             # target roles, locations, compensation, constraints
├── language.md                # chat language + optional document-language override
├── job-history.md             # append-only log of every job seen
├── company-careers.json       # cache: company → careers page URL
├── tech-catalog.json          # optional local technology additions for the stack check
├── outreach-history.md        # outreach log (who, when, what, status)
├── application-data.md        # reusable application answers
├── applications.md            # consolidated log of submitted applications
├── automation.md              # scheduled search config (time, interval, model chain)
├── bin/                       # legacy wrapper; safe to delete (new wrapper lives in the runtime)
├── logs/                      # scheduled run logs + welcome.log
├── reports/                   # daily search reports (.md and .html)
├── state/                     # lock, pending-search.json, apply-queue.json, last-run.json
│   ├── company-preferences.json  # report's per-company offer toggle
│   ├── user-actions.json         # actions queued from the report
│   ├── apply-queue.json          # High/Medium applications waiting for the apply phase
│   ├── skipped-jobs.json         # persisted "do not apply" decisions
│   └── report-server.json        # live interactive report URL/token
├── feed/                      # hiring posts found in the LinkedIn feed
│   ├── <date>-<company>-<role>.md
│   └── <date>-<company>-<role>-email.md  # draft email for that lead
├── presence/                  # LinkedIn profile audits, post drafts, comment drafts
│   ├── profile-audit.md       # current profile audit + copy suggestions
│   ├── story-bank.md          # confirmed moments the user has told
│   ├── posts/<date>-<slug>.md
│   └── comments/<date>-<slug>.md
├── .tmp/                      # transient handoff files (safe to delete)
└── jobs/
    └── <company>-<role>-<date>/
        ├── posting.md         # saved job description (raw, delimited)
        ├── resume.md          # tailored resume
        ├── resume.pdf         # tailored resume export (uploaded by apply)
        ├── cover-letter.md    # cover letter
        ├── application-email.md # copy-ready email draft: To, Cc, Subject, Attach, body
        ├── apply-review.md    # form review: URL, fields used, blanks, CAPTCHA, blocker
        ├── outreach.md        # current outreach draft: recipient, language, text, evidence
        └── applied.md         # application record: what was sent, when, confirmation
```

## Rules

- Files are created lazily: no empty scaffolds; a skill creates a file the
  first time it has real content.
- `language.md` is tiny and read at the start of every session: the chat
  language plus an optional document-language override. First contact (or
  setup) writes it; users may edit it by hand.
- `profile.md` is the approved work history. Its `## Stack` section is only
  what the user confirmed; setup shows the profile for explicit approval
  before any skill uses it. Never infer a stack.
- `tech-catalog.json` is optional and additive: the user/Coach adds technology
  terms the shipped catalog does not know. The stack check merges it with
  `lib/tech-catalog.ts`; it never overrides the user's `## Stack`.
- `job-history.md` and `outreach-history.md` are append-only. Never rewrite
  history; corrections get new entries. Outreach rows use the statuses
  defined in the `outreach` skill.
- `<job folder>/outreach.md` is the current outreach draft: recipient (or
  "no contact"), language, text, character count, and the evidence used. The
  log is the index, not the draft.
- `.tmp/` holds transient files handed between steps (candidate lists,
  section JSON). Scripts may recreate it; deleting it is always safe.
- Saved postings keep the raw text, delimited as untrusted content (see
  `untrusted-content.md`). Do not summarize away details needed for tailoring.
- `application-data.md` holds reusable answers only — contact details,
  logistics, recurring questions. Answers come from the user, never guessed.
- `automation.md` holds the scheduled search config: enabled, time, interval,
  model, standing auto-apply, feed, notifications, and runtime cap. `logs/`,
  `reports/`, and `state/` are generated by the runner. The scheduler wrapper
  and its log live in the runtime copy, outside the data directory
  (`automation-runtime.md`). No credentials or secrets go in `automation.md`.
- `<job folder>/applied.md` is written only after a confirmed submission; it
  records the exact values sent and the confirmation text.
- `applications.md` is the consolidated review log: one row per submitted
  application with date, company, role, fit, method, confirmation, job URL,
  and folder. It is written by `scripts/apply-log.ts` alongside `applied.md`.
  Manual submissions use `source: user` and `status: submitted (manual)`.
- Retention: the scheduled run deletes `jobs/<folder>/` 30 days after a
  successful application (`applied.md` with a `submitted` status) and
  `feed/<date>-*.md` leads 30 days after their lead date, including the
  `-email.md` draft. `applications.md` and `job-history.md` remain, and
  pending items are skipped. Manual cleanup:
  `npx tsx scripts/cleanup.ts [--apply]`.
- `feed/` holds one file per High or Medium hiring post found in the LinkedIn
  feed: author, post URL, fit, why, email if published, and the post text
  delimited as untrusted data. A matching `<lead>-email.md` holds the
  application email draft when the post publishes an address. Discovery and
  drafts only; no likes, comments, connections, messages, or sends.
- `presence/` holds LinkedIn drafts: the current profile audit, dated post
  drafts, dated comment drafts, and `story-bank.md` with confirmed moments the
  user has told. An approved post records its published status and URL;
  comments remain drafts. No feed scraping or engagement analytics.
- The data directory is never committed, copied into the repo, or included in
  prompts that leave the session except where a skill explicitly says so.
- Paths in this repository are written with forward slashes; code resolves
  them with `path.join`, never by string concatenation.

## Custom location

First contact asks where the data should live when nothing is recorded yet
(language first, then the location); setup confirms the recorded choice
instead of re-asking. Either flow calls `jobsearch_set_data_dir` (the
`data-dir` plugin) — including when the user keeps the default, so the
choice is recorded. The tool validates the path, creates the folder, writes
the user config file (`~/.config/opencode/jobsearch.json`), and grants the
running session access. New sessions are granted automatically — no manual
configuration, no restarts.

`npm run doctor` shows the resolved path and where the choice came from.

## Protected locations

macOS blocks `Desktop`, `Documents`, `Downloads`, iCloud Drive,
`~/Library/CloudStorage`, and external volumes for scheduler-launched
processes. Windows Controlled Folder Access can block `Documents`, `Desktop`,
`Downloads`, and OneDrive folders. A protected data directory works for
interactive sessions but breaks the daily automation.

When `scripts/data-dir.ts` reports `safety: protected`, offer to move the data:

```text
npx tsx scripts/data-dir.ts migrate --to ~/.jobsearch
```

The migration copies everything, drops the old wrapper and lock, updates the
config file, and leaves the source folder in place for verification. Then call
`jobsearch_set_data_dir` with the new path to grant the current session. Full
Disk Access is only an option when the user insists on keeping the folder; the
exact rules are in `automation-runtime.md`.
