import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveGradingCommand } from './gradingCommandInterpreter'
import type { CommandInterpretation, GradingCommandInterpreter } from './gradingCommandInterpreter'

const context = { maxPoints: 5, suggestedPoints: 4 }
const answering = (answer: CommandInterpretation) => vi.fn<GradingCommandInterpreter>(async () => answer)
afterEach(() => { vi.useRealTimers() })

describe('rules first, AI interpreter only as a fallback', () => {
  it('never calls the interpreter for a command the rules can read', async () => {
    const interpreter = answering({ status: 'not-understood' })
    expect(await resolveGradingCommand('give her 4', context, interpreter)).toEqual({ status: 'parsed', source: 'rules', command: { kind: 'set-score', points: 4 } })
    expect(interpreter).not.toHaveBeenCalled()
  })

  it('does not ask the interpreter to rescue a score-shaped sentence with a bad value', async () => {
    const interpreter = answering({ status: 'understood', command: { kind: 'set-score', points: 5 } })
    expect(await resolveGradingCommand('set score to 9', context, interpreter)).toMatchObject({ status: 'rejected', reason: 'score-out-of-range' })
    expect(await resolveGradingCommand('give her 4 and add comment good', context, interpreter)).toMatchObject({ status: 'rejected', reason: 'multiple-commands' })
    expect(interpreter).not.toHaveBeenCalled()
  })

  it('works without an interpreter (AI fallback switched off)', async () => {
    expect(await resolveGradingCommand('she nailed it, full marks', context, null))
      .toMatchObject({ status: 'rejected', reason: 'unknown-command', aiUnavailable: false })
  })

  it('labels an AI reading and validates it like a rule-parsed command', async () => {
    const interpreter = answering({ status: 'understood', command: { kind: 'set-score', points: 5, extra: 'dropped' } })
    expect(await resolveGradingCommand('she nailed it, full marks', context, interpreter))
      .toEqual({ status: 'parsed', source: 'ai', command: { kind: 'set-score', points: 5 } })
    expect(interpreter).toHaveBeenCalledWith('she nailed it, full marks', context, expect.any(AbortSignal))
  })

  it('reports why an invalid AI reading was rejected', async () => {
    const interpreter = answering({ status: 'understood', command: { kind: 'set-score', points: 9 } })
    expect(await resolveGradingCommand('she nailed it', context, interpreter))
      .toMatchObject({ status: 'rejected', reason: 'score-out-of-range', aiUnavailable: false })
  })

  it('treats "not understood" as an ordinary unknown command', async () => {
    expect(await resolveGradingCommand('hmm', context, answering({ status: 'not-understood' })))
      .toMatchObject({ status: 'rejected', reason: 'unknown-command', aiUnavailable: false })
  })

  it.each([
    ['an unavailable answer', answering({ status: 'unavailable' })],
    ['a thrown network error', vi.fn<GradingCommandInterpreter>(async () => { throw new TypeError('Failed to fetch') })],
    ['a malformed answer', vi.fn<GradingCommandInterpreter>(async () => ({ status: 'weird' }) as unknown as CommandInterpretation)],
  ])('marks AI as unavailable after %s', async (_, interpreter) => {
    expect(await resolveGradingCommand('she nailed it', context, interpreter))
      .toMatchObject({ status: 'rejected', reason: 'unknown-command', aiUnavailable: true })
  })

  it('stops waiting after the timeout even if the interpreter ignores its signal', async () => {
    vi.useFakeTimers()
    const interpreter = vi.fn<GradingCommandInterpreter>(() => new Promise(() => {}))
    const pending = resolveGradingCommand('she nailed it', context, interpreter, undefined, 1000)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await pending).toMatchObject({ status: 'rejected', reason: 'unknown-command', aiUnavailable: true })
  })

  it('aborts the interpreter and rejects when the caller cancels', async () => {
    const controller = new AbortController()
    let seen: AbortSignal | undefined
    const interpreter = vi.fn<GradingCommandInterpreter>((_, __, signal) => { seen = signal; return new Promise(() => {}) })
    const pending = resolveGradingCommand('she nailed it', context, interpreter, controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow()
    expect(seen?.aborted).toBe(true)
  })
})
