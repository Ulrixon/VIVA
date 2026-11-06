import { describe, expect, it } from 'vitest'
import { MAX_COMMAND_LENGTH, MAX_COMMENT_LENGTH, parseGradingCommand, toScoreProposal, validateGradingCommand } from './gradingCommandParser'
import type { GradingCommandContext } from './gradingCommandParser'
import { snapshotVoiceCommandProposal } from './voiceCommandConfirmation'

const context: GradingCommandContext = { maxPoints: 5, suggestedPoints: 4 }
const noSuggestion: GradingCommandContext = { maxPoints: 5, suggestedPoints: null }
const parse = (text: string, value = context) => parseGradingCommand(text, value)
const reason = (text: string, value = context) => {
  const result = parse(text, value)
  return result.ok ? 'ok' : result.reason
}

describe('set-score commands', () => {
  it.each([
    ['set score to 4', 4], ['Set Score to 4.', 4], ['  set the score to 4  ', 4], ['set score 4', 4],
    ['give her 4', 4], ['give him a 4', 4], ['give them four', 4], ['give it 3.5', 3.5], ['award 2', 2],
    ['she gets 4', 4], ['he deserves a three', 3], ['they earned 5', 5], ['this is a 4', 4], ["that's a 4", 4],
    ['make it 4', 4], ['make it a 4', 4], ['change it to 2.5', 2.5], ['bump it up to 4', 4], ['lower it to 1', 1],
    ['score 4', 4], ['score is 4', 4], ['grade 3', 3], ['points 2', 2], ['4', 4], ['4 points', 4], ['four points', 4],
    ['4 out of 5', 4], ['four out of five', 4], ['4/5', 4], ['set score to 4 out of 5 points', 4],
    ['set score to three and a half', 3.5], ['set score to three point five', 3.5], ['set score to 3 point 5', 3.5],
    ['set score to two point two five', 2.25], ['set score to four and three quarters', 4.75], ['set score to point five', 0.5],
    ['set score to a half', 0.5], ['set score to zero', 0], ['give her nothing', 0], ['give her no points', 0],
    ['give her full marks', 5], ['full marks', 5], ['give her the max', 5], ['set score to 0', 0], ['set score to 5', 5],
    ['okay so set score to 4', 4], ['um give her 4 please', 4], ['please set score to 4 thanks', 4],
  ])('%s → %s', (text, points) => {
    expect(parse(text)).toEqual({ ok: true, command: { kind: 'set-score', points } })
  })

  it.each([
    ['set score to for', 4], ['give her for', 4], ['give her fore', 4], ['set score to to', 2], ['give her too', 2],
    ['set score to won', 1],
  ])('reads the homophone in "%s" as a score', (text, points) => {
    expect(parse(text)).toEqual({ ok: true, command: { kind: 'set-score', points } })
  })

  it('never reads a lone homophone as a score', () => {
    expect(reason('for')).toBe('unknown-command')
    expect(reason('to')).toBe('unknown-command')
  })

  it.each([
    ['set score to', 'missing-score'], ['set the score', 'missing-score'], ['score', 'missing-score'],
    ['set score to banana', 'invalid-score'], ['set score to three four', 'invalid-score'], ['set score to minus one', 'invalid-score'],
    ['set score to 7', 'score-out-of-range'], ['give her 150', 'score-out-of-range'], ['give her twenty', 'score-out-of-range'],
    ['set score to 3.333', 'too-precise'], ['set score to three point three three three', 'too-precise'],
    ['4 out of 10', 'scale-mismatch'], ['set score to 8 out of 10', 'scale-mismatch'],
  ])('rejects "%s" as %s', (text, expected) => {
    expect(reason(text)).toBe(expected)
  })

  it('uses larger rubric scales', () => {
    const wide = { maxPoints: 100, suggestedPoints: null }
    expect(parse('give her 85', wide)).toEqual({ ok: true, command: { kind: 'set-score', points: 85 } })
    expect(parse('give her eighty five', wide)).toEqual({ ok: true, command: { kind: 'set-score', points: 85 } })
    expect(parse('give her a hundred', wide)).toEqual({ ok: true, command: { kind: 'set-score', points: 100 } })
    expect(parse('full marks', wide)).toEqual({ ok: true, command: { kind: 'set-score', points: 100 } })
  })
})

describe('speech homophones (task 14.4)', () => {
  const ten = { maxPoints: 10, suggestedPoints: 4 }

  it.each([
    ['give her for', 4], ['Give Her FOR', 4], ['Give her for.', 4], ['give him fore', 4], ['give her a for', 4],
    ['she gets a for', 4], ['set the score to for', 4], ['change it to for', 4], ['bump it up to for', 4], ['make it for', 4],
    ['score for', 4], ['score is for', 4], ['give her for points', 4], ['give her for out of five', 4],
    ['give her to', 2], ['give her too', 2], ['set score to won', 1], ['set score to oh', 0],
    ['I think give her for', 4], ['for this one give her for', 4],
  ])('"%s" → %s', (text, points) => {
    expect(parse(text)).toEqual({ ok: true, command: { kind: 'set-score', points } })
  })

  it.each([
    ['set score to three point for', 3.4], ['give her too point five', 2.5], ['set score to won point five', 1.5],
    ['set score to three point oh', 3], ['give her for and a half', 4.5],
  ])('reads homophones inside a spoken decimal: "%s" → %s', (text, points) => {
    expect(parse(text)).toEqual({ ok: true, command: { kind: 'set-score', points } })
  })

  it('reads "ate" as 8 only where 8 points is possible', () => {
    expect(parse('give her ate', ten)).toEqual({ ok: true, command: { kind: 'set-score', points: 8 } })
    expect(reason('give her ate')).toBe('score-out-of-range')
  })

  it.each(['for', 'For.', 'fore', 'to', 'too', 'won', 'ate', 'oh', 'for points', 'a for', 'how about for', 'maybe for'])(
    'never reads a homophone without a score verb: "%s"', (text) => {
      expect(reason(text, ten)).toBe('unknown-command')
    })

  it.each(['give it to her', 'she gets to retry', 'this is too short', 'make it to', 'give her 4 for'])(
    'does not read "to", "too" or "for" as a score when other words follow: "%s"', (text) => {
      expect(parse(text).ok).toBe(false)
    })

  it('reports the bad score when a homophone is followed by other words after a score verb', () => {
    expect(reason('set score to for now')).toBe('invalid-score')
  })

  it('never uses homophones for the scale', () => {
    expect(reason('four out of for')).toBe('unknown-command')
    expect(reason('set score to 4 out of for')).toBe('invalid-score')
  })

  it('keeps homophones and score words in a comment as written', () => {
    expect(parse('add comment give her for')).toEqual({ ok: true, command: { kind: 'add-comment', text: 'give her for' } })
    expect(parse('add comment set score to 4')).toEqual({ ok: true, command: { kind: 'add-comment', text: 'set score to 4' } })
  })

  it('still asks for one command at a time with a homophone', () => {
    expect(reason('give her for and add comment nice')).toBe('multiple-commands')
    expect(reason('give her for then accept')).toBe('multiple-commands')
    expect(reason('accept and give her for')).toBe('multiple-commands')
  })

  it('does not search past a negation for a homophone', () => {
    expect(reason("I don't think give her for")).toBe('unknown-command')
  })

  it.each(['give her tu', 'give her free', 'give her tree', 'give her fife', 'give her sex'])(
    'does not guess at sound-alikes outside the list: "%s"', (text) => {
      expect(reason(text)).toBe('unknown-command')
    })
})

describe('spoken hesitations and recognizer output (task 14.4)', () => {
  it.each([
    ['give her, um, four', 4], ['give her uh four', 4], ['set the score um to uh 3.5', 3.5], ['give her four um', 4],
    ['４', 4], ['give her ４', 4], ['04', 4], ['4.', 4], ['4.0', 4], ['4.50', 4.5],
  ])('"%s" → %s', (text, points) => {
    expect(parse(text)).toEqual({ ok: true, command: { kind: 'set-score', points } })
  })

  it('keeps hesitations in a comment as said', () => {
    expect(parse('add comment um explain the base case')).toEqual({ ok: true, command: { kind: 'add-comment', text: 'um explain the base case' } })
  })

  it('does not treat words that contain a hesitation as one', () => {
    expect(reason('give her umbrella')).toBe('unknown-command')
  })
})

describe('invalid numbers (task 14.4)', () => {
  it.each(['-4', '−4', 'give her -2', 'set score to -1', 'set score to – 3', '+4', 'give her +4'])(
    'never drops a sign: "%s"', (text) => {
      expect(parse(text).ok).toBe(false)
    })

  it.each([
    ['set score to -1', 'invalid-score'], ['give her 1e1', 'unknown-command'], ['give her 0x4', 'unknown-command'],
    ['give her Infinity', 'unknown-command'], ['give her NaN', 'unknown-command'], ['1e1', 'unknown-command'], ['0x4', 'unknown-command'],
    ['set score to 4.5.1', 'invalid-score'], ['set score to 4,5', 'invalid-score'], ['set score to 1000', 'invalid-score'],
  ])('rejects "%s" as %s', (text, expected) => {
    expect(reason(text)).toBe(expected)
  })

  it('rejects numbers above one hundred', () => {
    const wide = { maxPoints: 100, suggestedPoints: null }
    expect(parse('give her twenty-one', wide)).toEqual({ ok: true, command: { kind: 'set-score', points: 21 } })
    expect(parse('give her ninety nine', wide)).toEqual({ ok: true, command: { kind: 'set-score', points: 99 } })
    expect(reason('give her four hundred', wide)).toBe('unknown-command')
    expect(reason('give her 101', wide)).toBe('score-out-of-range')
  })
})

describe('accept commands', () => {
  it.each(['accept', 'Accept.', 'accept suggestion', 'accept the suggestion', "accept the AI's suggestion", 'accept the ai score',
    'accept it', 'I agree', 'agree with the AI', 'keep the AI score', 'go with the suggestion', 'use the suggested score', 'okay accept'])(
    '%s → accept the suggested points', (text) => {
      expect(parse(text)).toEqual({ ok: true, command: { kind: 'accept', points: 4 } })
    })

  it('cannot accept without a supported AI suggestion', () => {
    const result = parse('accept', noSuggestion)
    expect(result).toMatchObject({ ok: false, reason: 'no-suggestion' })
    expect(result.ok || result.message).toContain('Set a score instead')
  })

  it('does not treat vague agreement as acceptance', () => {
    for (const text of ['sounds good', 'ok', 'looks good', 'yes']) expect(reason(text)).toBe('unknown-command')
  })
})

describe('add-comment commands', () => {
  it.each([
    ['add comment Clear explanation of recursion.', 'Clear explanation of recursion.'],
    ['Add a comment: Good use of examples', 'Good use of examples'],
    ['add a comment saying needs more detail on base cases', 'needs more detail on base cases'],
    ['add comment that says "Great job"', 'Great job'],
    ['comment: Missed the edge case', 'Missed the edge case'],
    ['note she explained it well', 'she explained it well'],
    ['write a note give her 4 next time', 'give her 4 next time'],
    ['okay add comment Speaks clearly', 'Speaks clearly'],
  ])('%s', (text, comment) => {
    expect(parse(text)).toEqual({ ok: true, command: { kind: 'add-comment', text: comment } })
  })

  it('keeps the comment wording, casing and inner punctuation', () => {
    expect(parse('add comment Uses O(n log n) — nice!')).toEqual({ ok: true, command: { kind: 'add-comment', text: 'Uses O(n log n) — nice!' } })
  })

  it('does not mistake words that start like a command for one', () => {
    expect(reason('notes are good')).toBe('unknown-command')
    expect(reason('commentary')).toBe('unknown-command')
  })

  it('rejects empty, unsafe-only and overlong comments', () => {
    expect(reason('add comment')).toBe('empty-comment')
    expect(reason('add comment   ')).toBe('empty-comment')
    expect(reason('comment:')).toBe('empty-comment')
    expect(reason(`add comment ${'a'.repeat(MAX_COMMENT_LENGTH + 1)}`)).toBe('comment-too-long')
    expect(parse('add comment good\u0000\u202ework')).toEqual({ ok: true, command: { kind: 'add-comment', text: 'good work' } })
  })
})

describe('unknown and ambiguous input', () => {
  it.each(['', '   ', 'delete everything', 'she nailed it', 'next question', 'give her a hand', 'hmm let me think'])(
    'rejects "%s"', (text) => {
      expect(['empty', 'unknown-command']).toContain(reason(text))
    })

  it('asks for one command at a time instead of picking one', () => {
    expect(reason('give her 4 and add comment good job')).toBe('multiple-commands')
    expect(reason('set score to 4 and add comment good')).toBe('multiple-commands')
    expect(reason('accept and then add comment nice')).toBe('multiple-commands')
    expect(reason('set score to 4 then accept')).toBe('multiple-commands')
  })

  it('rejects overlong input before parsing it', () => {
    expect(reason('4 '.repeat(MAX_COMMAND_LENGTH))).toBe('too-long')
  })

  it('gives a message for every rejection, using the criterion maximum', () => {
    const result = parse('set score to 9')
    expect(result).toEqual({ ok: false, reason: 'score-out-of-range', message: 'The score must be between 0 and 5 points.' })
    expect(parse('banana')).toMatchObject({ message: expect.stringContaining('set score to 4') })
  })

  it('returns frozen results and rejects an invalid context', () => {
    const result = parse('give her 4')
    expect(Object.isFrozen(result)).toBe(true)
    expect(result.ok && Object.isFrozen(result.command)).toBe(true)
    expect(() => parse('4', { maxPoints: 0, suggestedPoints: null })).toThrow(TypeError)
    expect(() => parse('4', { maxPoints: 5, suggestedPoints: 6 })).toThrow(TypeError)
  })
})

describe('commands inside a longer sentence', () => {
  it.each([
    ['how about give her four', { kind: 'set-score', points: 4 }],
    ['How about give her four?', { kind: 'set-score', points: 4 }],
    ['I think we should give her 3.5', { kind: 'set-score', points: 3.5 }],
    ["let's set the score to four", { kind: 'set-score', points: 4 }],
    ['for this one give her for', { kind: 'set-score', points: 4 }],
    ['how about four', { kind: 'set-score', points: 4 }],
    ["I'd say three and a half", { kind: 'set-score', points: 3.5 }],
    ['maybe four points', { kind: 'set-score', points: 4 }],
    ["let's accept the suggestion", { kind: 'accept', points: 4 }],
    ['okay I want to add a comment Strong answer overall', { kind: 'add-comment', text: 'Strong answer overall' }],
  ])('%s', (text, command) => {
    expect(parse(text)).toEqual({ ok: true, command })
  })

  it.each([
    "I don't think we should give her four", 'we should not give her four', 'never give her a four',
    'give her three no give her four', 'I counted four mistakes', 'she said four', 'I counted four',
    'well we talked about it for a long time and then decided to give her four',
  ])('does not read a score from "%s"', (text) => {
    expect(parse(text).ok).toBe(false)
  })

  it('still asks for one command at a time', () => {
    expect(reason('how about give her 4 and add comment good')).toBe('multiple-commands')
    expect(reason('I think give her 4 and add a comment nice work')).toBe('multiple-commands')
  })

  it("does not search after a sentence that is clearly about the score", () => {
    expect(reason('set score to banana give her 4')).toBe('invalid-score')
  })
})

describe('shared validation for AI-interpreted commands', () => {
  it.each([
    [{ kind: 'set-score', points: 4 }, { ok: true, command: { kind: 'set-score', points: 4 } }],
    [{ kind: 'accept' }, { ok: true, command: { kind: 'accept', points: 4 } }],
    [{ kind: 'add-comment', text: '  Good  ' }, { ok: true, command: { kind: 'add-comment', text: 'Good' } }],
  ])('accepts %j', (value, expected) => {
    expect(validateGradingCommand(value, context)).toEqual(expected)
  })

  it.each([
    [null, 'unknown-command'], ['set-score', 'unknown-command'], [{ kind: 'delete' }, 'unknown-command'],
    [{ kind: 'set-score', points: '4' }, 'invalid-score'], [{ kind: 'set-score', points: Number.NaN }, 'invalid-score'],
    [{ kind: 'set-score', points: 6 }, 'score-out-of-range'], [{ kind: 'set-score', points: -1 }, 'score-out-of-range'],
    [{ kind: 'set-score', points: 3.333 }, 'too-precise'], [{ kind: 'accept', points: 2 }, 'unknown-command'],
    [{ kind: 'add-comment', text: 4 }, 'empty-comment'],
  ])('rejects %j as %s', (value, expected) => {
    expect(validateGradingCommand(value, context)).toMatchObject({ ok: false, reason: expected })
  })

  it('drops fields the caller did not ask for', () => {
    const result = validateGradingCommand({ kind: 'set-score', points: 4, criterionId: 'other', save: true }, context)
    expect(result).toEqual({ ok: true, command: { kind: 'set-score', points: 4 } })
  })
})

describe('14.3 confirmation proposal', () => {
  const target = { id: 'command-1', contextKey: 'grader:submission-21:criterion-2:revision-3', criterionId: 'criterion-2',
    criterionLabel: 'Accuracy', fromPoints: 3, maxPoints: 5 }

  it('turns accept and set-score into a valid score-change proposal', () => {
    const proposal = toScoreProposal({ kind: 'set-score', points: 4.5 }, target)
    expect(proposal).toEqual({ ...target, kind: 'change-criterion-score', toPoints: 4.5 })
    expect(snapshotVoiceCommandProposal(proposal, target.contextKey)).toEqual(proposal)
    expect(toScoreProposal({ kind: 'accept', points: 4 }, target)?.toPoints).toBe(4)
  })

  it('has no score proposal for a comment', () => {
    expect(toScoreProposal({ kind: 'add-comment', text: 'Good' }, target)).toBeNull()
  })
})
