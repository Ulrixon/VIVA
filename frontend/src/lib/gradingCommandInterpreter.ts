import { parseGradingCommand, validateGradingCommand } from './gradingCommandParser'
import type { GradingCommand, GradingCommandContext, GradingCommandRejection } from './gradingCommandParser'

/**
 * What a backend AI interpreter returns for a sentence the rules could not read.
 * `command` is untrusted: it is validated exactly like a rule-parsed command.
 * The backend maps provider failures (VT ARC off the VT network, timeouts, 5xx) to `unavailable`.
 */
export type CommandInterpretation =
  | { readonly status: 'understood'; readonly command: unknown }
  | { readonly status: 'not-understood' }
  | { readonly status: 'unavailable' }

export type GradingCommandInterpreter = (text: string, context: GradingCommandContext, signal: AbortSignal) => Promise<CommandInterpretation>

export type ResolvedGradingCommand =
  | { readonly status: 'parsed'; readonly source: 'rules' | 'ai'; readonly command: GradingCommand }
  | { readonly status: 'rejected'; readonly reason: GradingCommandRejection; readonly message: string; readonly aiUnavailable: boolean }

export const INTERPRETER_TIMEOUT_MS = 10_000
export const AI_UNAVAILABLE_MESSAGE = 'AI interpretation is unavailable right now, so only standard commands work.'

/** Whether the rules' answer leaves room for an AI interpreter to help. */
export function needsInterpreter(reason: GradingCommandRejection): boolean {
  return reason === 'unknown-command'
}

/**
 * Rules first; only an unknown command is sent to the interpreter, and its answer passes the
 * same validation. Pass `interpreter: null` when AI fallback is switched off. Rejects with an
 * AbortError only when the caller's signal aborts (for example, the grader edited the text).
 */
export async function resolveGradingCommand(text: string, context: GradingCommandContext,
  interpreter: GradingCommandInterpreter | null, signal?: AbortSignal,
  timeoutMs = INTERPRETER_TIMEOUT_MS): Promise<ResolvedGradingCommand> {
  const parsed = parseGradingCommand(text, context)
  if (parsed.ok) return Object.freeze({ status: 'parsed', source: 'rules', command: parsed.command })
  const rejected = (aiUnavailable: boolean) =>
    Object.freeze({ status: 'rejected' as const, reason: parsed.reason, message: parsed.message, aiUnavailable })
  if (!interpreter || !needsInterpreter(parsed.reason)) return rejected(false)

  signal?.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(() => controller.abort(new DOMException('Interpreter timed out', 'TimeoutError')), timeoutMs)
  try {
    // Race the abort so the timeout holds even if an interpreter ignores its signal.
    const stopped = new Promise<never>((_, fail) => controller.signal.addEventListener('abort', () => fail(controller.signal.reason), { once: true }))
    const answer = await Promise.race([interpreter(text, context, controller.signal), stopped])
    if (answer?.status === 'not-understood') return rejected(false)
    // `unavailable`, or a malformed answer from a broken backend.
    if (answer?.status !== 'understood') return rejected(true)
    const checked = validateGradingCommand(answer.command, context)
    // An AI reading that fails validation (say, a score above the maximum) reports why.
    return checked.ok ? Object.freeze({ status: 'parsed', source: 'ai', command: checked.command })
      : Object.freeze({ status: 'rejected', reason: checked.reason, message: checked.message, aiUnavailable: false })
  } catch {
    signal?.throwIfAborted()
    return rejected(true)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}
