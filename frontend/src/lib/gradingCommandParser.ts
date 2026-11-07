import type { VoiceCommandProposal } from './voiceCommandConfirmation'

/** The criterion a command applies to. The parser never chooses a criterion itself. */
export interface GradingCommandContext {
  readonly maxPoints: number
  /** AI-suggested points, or null when there is no supported suggestion to accept. */
  readonly suggestedPoints: number | null
}

/** Mirrors `criterion_scores.decision`: accepted, overridden and annotated. */
export type GradingCommand =
  | { readonly kind: 'accept'; readonly points: number }
  | { readonly kind: 'set-score'; readonly points: number }
  | { readonly kind: 'add-comment'; readonly text: string }

export type GradingCommandRejection =
  | 'empty' | 'too-long' | 'unknown-command' | 'multiple-commands'
  | 'missing-score' | 'invalid-score' | 'score-out-of-range' | 'too-precise' | 'scale-mismatch'
  | 'no-suggestion' | 'empty-comment' | 'comment-too-long'

export type GradingCommandResult =
  | { readonly ok: true; readonly command: GradingCommand }
  | { readonly ok: false; readonly reason: GradingCommandRejection; readonly message: string }

export const MAX_COMMAND_LENGTH = 1200
export const MAX_COMMENT_LENGTH = 1000

const FILLER = '(?:okay|ok|um+|uh+|so|alright|all right|well|please|hey|now)'
const COMMENT = new RegExp(`^(?:${FILLER}[\\s,]+)*(?:(?:add|write|leave|put|make)\\s+(?:a\\s+|the\\s+)?(?:comment|note|remark)|comment|note)` +
  '(?=$|[\\s:,\\-–—])(?:\\s+(?:that\\s+says|saying))?\\s*[:,\\-–—]?\\s*([\\s\\S]*)$', 'iu')
const ACCEPT = [
  /^accept(?: (?:the )?(?:ai(?:'s| is)? |suggested )?(?:suggestion|suggested score|score|grade|it|that|this))?$/,
  /^(?:i )?agree(?: with (?:the )?(?:ai|suggestion|ai suggestion|suggested score|that|it))?$/,
  /^(?:keep|use|take|go with) (?:the )?(?:ai(?:'s| is)?|suggested)(?: (?:score|suggestion|grade))?$/,
  /^(?:go with|use|take) (?:the )?suggestion$/,
]
const SCORE_WORD = /\b(?:score|grade|points?|marks?)\b/
// Each pattern captures what follows the verb. A pattern with an explicit score word
// owns the sentence (its errors are reported); other patterns only match a readable score.
const SCORE = [
  /^(?:set|change|update|make|put|bump|move|raise|lower|drop)(?: (?:it|this|that|her|his|their|the))?(?: (?:score|grade|points|mark|marks))?(?: (?:to|as|at|down to|up to))?(?: (?:a|an))?(?: (.*))?$/,
  /^(?:give|award|grant)(?: (?:her|him|them|it|this|that|this one|the student|this answer))?(?: (?:a|an))?(?: (.*))?$/,
  /^(?:she|he|they|it|this|that|this one|the answer)(?: (?:gets|get|got|deserves|deserve|earns|earn|earned|is|was|should get))(?: (?:a|an))?(?: (.*))?$/,
  /^(?:score|grade|points|mark)(?: (?:is|of|to|equals|should be))?(?: (.*))?$/,
]
const SPLIT = / (?:and then|and also|and|then|also|plus) /
// A command inside a longer sentence ("how about give her four") is found only after a
// short lead-in with no negation, so "I don't think we should give her four" is not a score.
const MAX_LEAD_WORDS = 6
const NEGATION = /\b(?:not|never|no|don't|do not|doesn't|didn't|wouldn't|won't|shouldn't|can't|cannot|isn't)\b/
/** Lead-ins after which a bare score ("how about four") counts. */
const SCORE_LEAD = /^(?:how about|what about|let's say|let us say|i'd say|i would say|maybe|make that|let's go with|go with)$/
const EMBEDDED_COMMENT = /(?:^|\s)((?:add|write|leave|put|make)\s+(?:a\s+|the\s+)?(?:comment|note|remark)(?=$|[\s:,\-–—]))/iu

const UNITS: Readonly<Record<string, number>> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
}
const TENS: Readonly<Record<string, number>> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 }
/** Speech recognition often writes a spoken number as a word that sounds the same. */
const HOMOPHONES: Readonly<Record<string, number>> = { for: 4, fore: 4, to: 2, too: 2, won: 1, ate: 8, oh: 0 }
const FRACTIONS: Readonly<Record<string, string>> = { 'a half': '5', 'one half': '5', 'a quarter': '25', 'one quarter': '25', 'three quarters': '75' }

type Score = { ok: true; value: number } | { ok: false; reason: 'invalid-score' | 'too-precise' | 'scale-mismatch' }

function reject(reason: GradingCommandRejection, context: GradingCommandContext): GradingCommandResult {
  const max = context.maxPoints
  const example = Math.min(4, Math.floor(max))
  const messages: Record<GradingCommandRejection, string> = {
    'empty': 'Say or type a command.',
    'too-long': `Commands can be at most ${MAX_COMMAND_LENGTH} characters.`,
    'unknown-command': 'Couldn’t understand this command. Try “set score to 4”, “accept” or “add comment …”.',
    'multiple-commands': 'Say one command at a time.',
    'missing-score': `Say a score from 0 to ${max}, for example “set score to ${example}”.`,
    'invalid-score': `Couldn’t read the score. Say a number from 0 to ${max}.`,
    'score-out-of-range': `The score must be between 0 and ${max} points.`,
    'too-precise': 'Use at most two decimal places.',
    'scale-mismatch': `This criterion is out of ${max} points.`,
    'no-suggestion': 'There is no AI-suggested score to accept for this criterion. Set a score instead.',
    'empty-comment': 'Say the comment after “add comment”.',
    'comment-too-long': `Comments can be at most ${MAX_COMMENT_LENGTH} characters.`,
  }
  return Object.freeze({ ok: false, reason, message: messages[reason] })
}

function checkContext(context: GradingCommandContext): void {
  const { maxPoints, suggestedPoints } = context
  if (!Number.isFinite(maxPoints) || maxPoints <= 0 || maxPoints > 999.99 ||
      (suggestedPoints !== null && (!Number.isFinite(suggestedPoints) || suggestedPoints < 0 || suggestedPoints > maxPoints))) {
    throw new TypeError('Use a valid grading command context.')
  }
}

const isCents = (value: number) => Math.abs(Math.round(value * 100) - value * 100) < 1e-9
/** Control and bidirectional-override characters, which could disguise a comment. */
const unsafe = (character: string) => {
  const point = character.codePointAt(0)!
  return point < 32 || (point >= 127 && point <= 159) || (point >= 0x202a && point <= 0x202e) || (point >= 0x2066 && point <= 0x2069)
}

/**
 * The one check every command passes, whether the rules or an AI interpreter produced it.
 * Unknown fields are dropped, so the result never carries anything a caller did not ask for.
 */
export function validateGradingCommand(value: unknown, context: GradingCommandContext): GradingCommandResult {
  checkContext(context)
  if (typeof value !== 'object' || value === null) return reject('unknown-command', context)
  const { kind, points, text } = value as Record<string, unknown>
  if (kind === 'accept') {
    if (context.suggestedPoints === null) return reject('no-suggestion', context)
    if (points !== undefined && points !== context.suggestedPoints) return reject('unknown-command', context)
    return Object.freeze({ ok: true, command: Object.freeze({ kind, points: context.suggestedPoints }) })
  }
  if (kind === 'set-score') {
    if (typeof points !== 'number' || !Number.isFinite(points)) return reject('invalid-score', context)
    if (points < 0 || points > context.maxPoints) return reject('score-out-of-range', context)
    if (!isCents(points)) return reject('too-precise', context)
    return Object.freeze({ ok: true, command: Object.freeze({ kind, points: Math.round(points * 100) / 100 }) })
  }
  if (kind === 'add-comment') {
    if (typeof text !== 'string') return reject('empty-comment', context)
    const clean = Array.from(text, (character) => unsafe(character) ? ' ' : character).join('').replace(/\s+/g, ' ').trim()
    if (!clean) return reject('empty-comment', context)
    if (Array.from(clean).length > MAX_COMMENT_LENGTH) return reject('comment-too-long', context)
    return Object.freeze({ ok: true, command: Object.freeze({ kind, text: clean }) })
  }
  return reject('unknown-command', context)
}

function normalize(text: string): string {
  let value = text.normalize('NFKC').toLowerCase().replace(/[‘’`]/g, "'").replace(/[“”]/g, '"')
    .replace(/,/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.!?;:]+$/, '').trim()
    .replace(/\b(she|he|it|that|this)'s\b/g, '$1 is').replace(/\bthey're\b/g, 'they are')
  let previous: string
  do {
    previous = value
    value = value.replace(new RegExp(`^${FILLER} `), '').replace(/ (?:please|thanks|thank you)$/, '')
  } while (value !== previous)
  // Hesitations inside a command ("give her, um, four"). Comments keep the raw text.
  return value.replace(/ (?:um+|uh+|erm)(?= |$)/g, '')
}

function integer(tokens: string[], homophones: boolean): number | null {
  if (tokens.length === 1 && /^\d{1,3}$/.test(tokens[0])) return Number(tokens[0])
  if (tokens.length === 2 && ['a', 'one'].includes(tokens[0]) && tokens[1] === 'hundred') return 100
  if (tokens.length === 1 && tokens[0] === 'hundred') return 100
  if (tokens.length === 1) return UNITS[tokens[0]] ?? TENS[tokens[0]] ?? (homophones ? HOMOPHONES[tokens[0]] ?? null : null)
  if (tokens.length === 2 && tokens[0] in TENS && tokens[1] in UNITS && UNITS[tokens[1]] < 10 && UNITS[tokens[1]] > 0) {
    return TENS[tokens[0]] + UNITS[tokens[1]]
  }
  return null
}

function digit(token: string, homophones: boolean): string | null {
  if (/^\d+$/.test(token)) return token
  const value = UNITS[token] ?? (homophones ? HOMOPHONES[token] : undefined)
  return value !== undefined && value < 10 ? String(value) : null
}

/** "4", "3.5", "four", "three point five", "three and a half", "twenty one", "a half". */
function number(phrase: string, homophones: boolean): Score {
  // A sign is never a score; without this check "-4" would lose its minus as a word hyphen.
  if (/^[-+−–—]/.test(phrase)) return { ok: false, reason: 'invalid-score' }
  const tokens = phrase.replace(/-/g, ' ').split(' ').filter(Boolean)
  if (!tokens.length) return { ok: false, reason: 'invalid-score' }
  const decimal = /^(\d{1,3})\.(\d+)$/.exec(tokens.join(' '))
  if (decimal) return decimal[2].length > 2 ? { ok: false, reason: 'too-precise' } : { ok: true, value: Number(decimal[0]) }
  if (FRACTIONS[tokens.join(' ')] !== undefined || tokens.join(' ') === 'half') return { ok: true, value: 0.5 }
  let whole = tokens, fraction = ''
  const point = tokens.indexOf('point')
  const and = tokens.indexOf('and')
  if (point >= 0) {
    whole = tokens.slice(0, point)
    const digits = tokens.slice(point + 1).map((token) => digit(token, homophones))
    if (!digits.length || digits.includes(null)) return { ok: false, reason: 'invalid-score' }
    fraction = digits.join('')
  } else if (and > 0) {
    whole = tokens.slice(0, and)
    const value = FRACTIONS[tokens.slice(and + 1).join(' ')]
    if (value === undefined) return { ok: false, reason: 'invalid-score' }
    fraction = value
  }
  const base = point === 0 ? 0 : integer(whole, homophones)
  if (base === null) return { ok: false, reason: 'invalid-score' }
  if (fraction.length > 2) return { ok: false, reason: 'too-precise' }
  return { ok: true, value: Number(fraction ? `${base}.${fraction}` : base) }
}

/** A spoken score with an optional unit ("points") and scale ("out of 5"). */
function score(phrase: string, context: GradingCommandContext, homophones: boolean): Score {
  let value = phrase.trim()
  if (/^(?:(?:full|max|maximum|perfect|all the) ?(?:marks|points|score|credit)?|the max(?:imum)?|a perfect score|top marks)$/.test(value)) {
    return { ok: true, value: context.maxPoints }
  }
  if (/^(?:no (?:points|credit|marks)|nothing)$/.test(value)) return { ok: true, value: 0 }
  const scale = /^(.*?) ?(?:out of|over|\/) ?(.+)$/.exec(value)
  if (scale) {
    const total = number(scale[2].replace(/ ?(?:points?|pts?)$/, ''), false)
    if (!total.ok) return { ok: false, reason: 'invalid-score' }
    if (total.value !== context.maxPoints) return { ok: false, reason: 'scale-mismatch' }
    value = scale[1]
  }
  value = value.replace(/ ?(?:points?|pts?|marks?|credits?)$/, '')
  return number(value, homophones)
}

interface RuleOptions {
  /** Check for two commands in one sentence. */
  readonly multiple: boolean
  /** Look for a command after a short lead-in. */
  readonly search: boolean
  /** Accept a score with no verb ("4", "four points"). */
  readonly bare: boolean
}
const TOP: RuleOptions = { multiple: true, search: true, bare: true }
const PART: RuleOptions = { multiple: false, search: false, bare: true }

const commentResult = (text: string, context: GradingCommandContext) =>
  validateGradingCommand({ kind: 'add-comment', text: text.replace(/^["']+|["']+$/g, '') }, context)
const usableLead = (lead: string) => lead.split(' ').filter(Boolean).length <= MAX_LEAD_WORDS && !NEGATION.test(lead)

/** "how about add a comment …": the comment keeps its original casing, so search the raw text. */
function embeddedComment(text: string, context: GradingCommandContext): GradingCommandResult | null {
  const match = EMBEDDED_COMMENT.exec(text)
  if (!match) return null
  const start = match.index + match[0].length - match[1].length
  const lead = normalize(text.slice(0, start))
  if (!usableLead(lead)) return null
  const before = lead.replace(/ ?\b(?:and then|and also|and|then|also|plus)$/, '')
  if (before && rules(before, context, { multiple: false, search: true, bare: false }).ok) return reject('multiple-commands', context)
  const comment = COMMENT.exec(text.slice(start))
  return comment ? commentResult(comment[1], context) : null
}

function embeddedCommand(value: string, context: GradingCommandContext): GradingCommandResult | null {
  const words = value.split(' ')
  for (let index = 1; index < words.length && index <= MAX_LEAD_WORDS; index++) {
    const lead = words.slice(0, index).join(' ')
    if (NEGATION.test(lead)) return null
    const result = rules(words.slice(index).join(' '), context, { ...PART, bare: SCORE_LEAD.test(lead) })
    if (result.ok) return result
  }
  return null
}

function rules(text: string, context: GradingCommandContext, options: RuleOptions): GradingCommandResult {
  const comment = COMMENT.exec(text.trim())
  if (comment) return commentResult(comment[1], context)
  if (options.search) {
    const embedded = embeddedComment(text, context)
    if (embedded) return embedded
  }

  const value = normalize(text)
  if (!value) return reject('empty', context)
  if (ACCEPT.some((pattern) => pattern.test(value))) return validateGradingCommand({ kind: 'accept' }, context)

  // Set when a sentence is clearly about the score but its value cannot be used.
  let failure: GradingCommandRejection | null = null
  for (const pattern of SCORE) {
    const match = pattern.exec(value)
    if (!match) continue
    const owned = SCORE_WORD.test(value.slice(0, value.length - (match[1]?.length ?? 0)))
    if (!match[1]) {
      if (owned) { failure = 'missing-score'; break }
      continue
    }
    const parsed = score(match[1], context, true)
    if (parsed.ok) return validateGradingCommand({ kind: 'set-score', points: parsed.value }, context)
    if (owned) { failure = parsed.reason; break }
  }
  if (failure === null && options.bare) {
    // A bare score ("4", "four points", "full marks"), but never a lone homophone such as "for".
    const bare = score(value, context, false)
    if (bare.ok) return validateGradingCommand({ kind: 'set-score', points: bare.value }, context)
    if (bare.reason !== 'invalid-score') failure = bare.reason
  }
  if (options.multiple && SPLIT.test(value) &&
      value.split(SPLIT).filter((part) => rules(part, context, PART).ok).length >= 2) return reject('multiple-commands', context)
  if (failure === null && options.search) {
    const embedded = embeddedCommand(value, context)
    if (embedded) return embedded
  }
  return reject(failure ?? 'unknown-command', context)
}

/**
 * Turns one typed or recognized sentence into a grading command for the current criterion.
 * Pure and fast, so a grader screen can run it on every keystroke. It never saves anything;
 * a command must still be confirmed (task 14.3) before it changes a grade.
 */
export function parseGradingCommand(text: string, context: GradingCommandContext): GradingCommandResult {
  checkContext(context)
  if (typeof text !== 'string' || !text.trim()) return reject('empty', context)
  if (text.length > MAX_COMMAND_LENGTH) return reject('too-long', context)
  return rules(text, context, TOP)
}

/** Score commands become the 14.3 confirmation proposal; comments are not supported by it yet. */
export function toScoreProposal(command: GradingCommand, target: Omit<VoiceCommandProposal, 'kind' | 'toPoints'>): VoiceCommandProposal | null {
  if (command.kind === 'add-comment') return null
  return Object.freeze({ ...target, kind: 'change-criterion-score', toPoints: command.points })
}
