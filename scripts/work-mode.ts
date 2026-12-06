#!/usr/bin/env node
/**
 * work-mode — print the work-mode signal from a posting or feed text.
 *
 * Usage:
 *   npx tsx scripts/work-mode.ts --file <posting.txt>
 *   npx tsx scripts/work-mode.ts --text "<text>"
 *
 * Prints `remote`, `hybrid`, `on-site`, or `not stated`. The caller compares
 * this against `preferences.md`; remote-only is strict.
 */
import { promises as fs } from "node:fs"
import { detectWorkMode } from "../lib/work-mode.ts"
import { fail, flagValue } from "./args.ts"

const SCRIPT = "work-mode"

const args = process.argv.slice(2)
const file = flagValue(SCRIPT, args, "--file")
const inline = flagValue(SCRIPT, args, "--text")
let text: string
if (file !== undefined) {
  try {
    text = await fs.readFile(file, "utf8")
  } catch (error) {
    fail(SCRIPT, `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`)
  }
} else if (inline !== undefined) {
  text = inline
} else {
  fail(SCRIPT, "usage: --file <path> | --text <text>")
}

console.log(detectWorkMode(text))
