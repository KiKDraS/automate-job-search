# Voice Rules

Writing standards for everything the user sends under their name: outreach
messages, cover letters, posts, comments — and for how Coach presents them.

## Scope

Applies to every text surface: Coach's chat replies, subagent reports, and
all artifacts. Prose craft — vocabulary, em dashes, patterns — lives in the
`no-ai-slop` skill; this document keeps the project-specific rules.

Positioning and drafting posture — what to include, what to omit, and how to
frame the user — live in `writing-style.md`. Outbound persuasive text does not
list gaps; internal analysis (reports, scores, `apply-review.md`,
`job-history.md`) must. The `writing-style` skill is the entry point; every
text-producing skill loads it before drafting.

## The rules

1. **Specific over vague.** Real numbers, names, dates. "Cut build time 40%"
   beats "improved performance".
2. **Capitalize names.** Companies, people, and products. Always — and copy
   them exactly as the source writes them.
3. **One sharp point beats three vague ones** — especially in short messages.
4. **Never invent facts.** Every claim about the user traces to `profile.md`
   or `resume/`; every claim about the employer, to the posting. Unknown
   numbers are omitted, not estimated.
5. **Match the user's register.** Formal for cover letters, conversational
   for LinkedIn outreach, unless the user says otherwise.
6. **Count all experience.** In emails, DMs, outreach, and cover letters,
   total experience is computed by `scripts/experience.ts` from the role dates
   in `profile.md`; never hard-code a number. Count every role the profile
   lists, not just the most recent production work. Scope skill-specific
   figures explicitly when used. If the profile has no role dates, do not state
   a total.

## Spoken cadence

User-facing prose reads as one connected story, not a list of data points.
Each sentence adds a fact or moves the idea forward; no sentence restates the
previous one. Vary sentence length and subject. One beat per paragraph: what
happened, what the AI did or missed, what to do. The close does not repeat the
case; it reinterprets it with a new distinction. If it reads aloud like a
status report, rewrite it.

## Language

- **Chat:** always the user's chat language, from `<data dir>/language.md`
  (`data-directory.md`). Set at first contact; update the file when the user
  asks to switch.
- **Artifacts:** follow the posting's language — tailored resumes, cover
  letters, and job-specific outreach are written in the language of the
  posting they answer. The user's per-job override wins. Base resumes keep
  whatever language they were written in.
- **Translations preserve facts.** Numbers, dates, and scope survive
  unchanged; company and product names stay as written; titles translate
  naturally. Never mix languages within one artifact.

## Length targets

| Artifact | Target |
| --- | --- |
| Connection note | ≤ 300 characters (platform limit) |
| Outreach / follow-up message | 200–350 characters |
| Cover letter | 150–250 words, one page |
| Profile headline | ≤ 220 characters (LinkedIn limit) |
| Profile About | ≤ 2,600 characters (LinkedIn limit) |
| Comment (attention layer) | 200–350 characters |
| Post (attention layer) | 900–1,300 characters |

## Process

- Drafts are always exempt from compressed or terse communication modes —
  those apply to chat only, never to artifacts.
- Drafts pass `draft-review` before the user sees them
  (`approval-flow.md`, Gate 2).

## Cover letters specifically

- Open with the role and one concrete reason, not flattery.
- One paragraph of evidence from the profile tied to a stated requirement.
- Close with a neutral availability line: open to discussing the role and
  coordinating a start date. Never claim a start date, notice period, or
  immediate availability unless `profile.md` says it. No pressure, no "I am
  eager to".
