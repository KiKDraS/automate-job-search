/**
 * Ordered model chain for scheduled phases.
 *
 * The primary model is `automation.md`'s `model`, or OpenCode's active model
 * when that field is empty. Up to two fallback models follow in order. The
 * runner tries the primary first, retries it once on a recoverable failure,
 * then moves down the chain.
 */
import type { AutomationConfig } from "./automation.ts"
import { isModelRecoverable, type RunFailure } from "./retry.ts"

export const MAX_FALLBACK_MODELS = 2

export function formatModelName(model: string): string {
  return model.trim() === "" ? "OpenCode default" : model.trim()
}

/** Primary first, then fallbacks, without duplicates. Empty string = active model. */
export function modelChain(
  config: Pick<AutomationConfig, "model" | "fallbackModels">,
): string[] {
  const chain: string[] = [config.model.trim()]
  for (const model of config.fallbackModels) {
    const trimmed = model.trim()
    if (trimmed === "" || chain.includes(trimmed)) continue
    chain.push(trimmed)
  }
  return chain
}

export type ModelStep = "retry-same" | "next-model" | "stop"

/**
 * Decide what to do after a failed attempt. A timeout or a non-provider exit
 * stops the phase; a recoverable provider failure retries the same model once
 * and then advances to the next model, as long as the phase budget, the
 * application guard, and the chain allow it.
 */
export function nextModelStep(input: {
  failure: RunFailure | null
  retryUsed: boolean
  hasNextModel: boolean
  applicationsWritten: boolean
  canRetry: boolean
}): ModelStep {
  if (input.failure === null) return "stop"
  if (!isModelRecoverable(input.failure)) return "stop"
  if (input.applicationsWritten) return "stop"
  if (!input.canRetry) return "stop"
  if (!input.retryUsed) return "retry-same"
  return input.hasNextModel ? "next-model" : "stop"
}
