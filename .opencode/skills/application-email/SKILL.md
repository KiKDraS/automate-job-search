---
name: Application Email
description: "Draft a short application email for a feed lead that publishes an email address. Draft-only; the user sends."
---

# Application Email

Drafts one email for a feed lead that includes an email address. It never
sends, never opens a mail client, and never handles credentials.

## Inputs

- The feed lead file in `<data dir>/feed/` with `- Email:`.
- `<data dir>/profile.md`, the base resume, and `voice-rules.md`.
- `.opencode/docs/writing-style.md` for positioning and omissions.
- The post text for the role and requirements.
- The job folder's tailored `resume.pdf` when one exists; otherwise the base
  resume is the attachment the user will send.
- The job folder when Coach provides one. The report reads
  `<job folder>/application-email.md` for the copy-ready card.

## Steps

1. Confirm the feed lead has an email address. If it does not, stop and report.
   If the lead is `Low`, say so before drafting and name the gap; the user
   decides whether to send.
2. Draft:
   - **To:** the address from the feed lead.
   - **Cc:** include it only when the post asks to copy someone.
   - **Subject:** clear and human, e.g. `<role> — <Your Name>` in the post's
     language. If the post requests a specific subject, use it exactly. No
     "Application" or "Postulación" prefix unless the post asks for one.
   - **Body:** 120–180 words.
     - Greeting.
     - The role and where it was seen (the LinkedIn post).
     - Two or three proof points from the profile that match the post:
       React.js/TypeScript in production, identity capture at 1,000+
       verifications/day, React.js to Next.js migration with 15% faster loads,
       remote from Argentina, English C1. Use only what the post asks for.
     - Do not list missing tools, gaps, or self-rejections. If a point has no
       evidence, leave it out.
     - Mention the attached resume.
     - Close with availability for a call.
   - No invented facts, no rate unless `preferences.md` states one, no
     "I am passionate" filler.
3. Write `<data dir>/feed/<same-slug>-email.md`:

   ```md
   # Application email — <role> at <company>

   - To: <address>
   - Cc: <address, only when the post asks>
   - Subject: <subject>
   - Status: draft, not sent
   - Source: feed/<lead-file>.md
   - Attach: resume.pdf

   ## Body

   <body>

   ## Evidence

   | Claim | Source |
   | --- | --- |
   | ... | ... |
   ```

   If Coach provided a job folder, write the same content to
   `<job folder>/application-email.md` and use that path in the handoff. The
   report reads it to show To, Cc, Subject, attachment, and the full body with
   copy buttons.

4. Print the `mailto:` handoff (do not open it):

       npx tsx scripts/mailto.ts --file <data dir>/feed/<slug>-email.md

   Report to Coach: file path, the `mailto:` link, one-line summary, and any
   gap. `draft-review` runs before the user sees it.

## Rules

- Draft-only. Never send, never use SMTP/API, never open a mail client.
- Use only the email address present in the feed lead; never guess or build
  one from a name and domain. A Cc is allowed only when the post asks for it.
- If the body states years, compute them with `scripts/experience.ts` from
  `profile.md`; never use a fixed total.
- If the post specifies a subject, use it exactly; do not reformat it.
- Every claim traces to `profile.md`, the resume, the post, or the user's
  brief. For a Low lead, state the gap in the report; do not present the email
  as a strong application.
- No gap list in the body. Gaps and weak matches go in the report and the
  evidence table; the email is strength-first.
- Follow the post's language; the user's per-job override wins.
- No attachments are created here. The user attaches `resume.pdf` when sending.
