import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createTaDriftApi, driftErrorMessage, parseTaDrift, percent, shortPoints, signedGap } from './taDrift'

const EXAM = '9007199254740993'
const TA = '00000000-0000-4000-8000-000000000003'
const CRITERIA = [
  { id: '7', name: 'Content', max_points: '10', threshold: '1', instructors: { scores: 3, mean: '6.3333' } },
  { id: '8', name: 'Delivery', max_points: '5', threshold: '0.5', instructors: { scores: 0, mean: null } },
]
const TARA = { id: TA, full_name: 'Tara Synthetic', email: 'tara@vt.edu', alerts: 1, criteria: [
  { criterion_id: '7', scores: 3, mean: '8.3333', gap: '2', status: 'alert' },
  { criterion_id: '8', scores: 3, mean: '4.5', gap: null, status: 'not_enough_scores' },
] }
const REPLY = { exam_id: EXAM, viewer_role: 'instructor', threshold_ratio: '0.1', min_scores: 3, criteria: CRITERIA, tas: [TARA] }

describe('TA drift reply', () => {
  it('reads the reply', () => {
    const drift = parseTaDrift(REPLY, EXAM)
    expect(drift).toMatchObject({ examId: EXAM, viewerRole: 'instructor', thresholdRatio: '0.1', minScores: 3 })
    expect(drift.criteria[0]).toEqual({ id: '7', name: 'Content', maxPoints: '10', threshold: '1', instructors: { scores: 3, mean: '6.3333' } })
    expect(drift.tas[0]).toEqual({ id: TA, fullName: 'Tara Synthetic', email: 'tara@vt.edu', alerts: 1, criteria: [
      { criterionId: '7', scores: 3, mean: '8.3333', gap: '2', status: 'alert' },
      { criterionId: '8', scores: 3, mean: '4.5', gap: null, status: 'not_enough_scores' },
    ] })
  })

  it('reads a negative gap and a TA view', () => {
    const lower = { ...TARA, criteria: [{ ...TARA.criteria[0], mean: '4.3333', gap: '-2' }, TARA.criteria[1]] }
    expect(parseTaDrift({ ...REPLY, viewer_role: 'ta', tas: [lower] }, EXAM).tas[0].criteria[0].gap).toBe('-2')
  })

  it.each([
    ['another exam', { ...REPLY, exam_id: '42' }],
    ['an unknown viewer', { ...REPLY, viewer_role: 'student' }],
    ['a TA view with two TAs', { ...REPLY, viewer_role: 'ta', tas: [TARA, { ...TARA, id: '00000000-0000-4000-8000-000000000004' }] }],
    ['a duplicate TA', { ...REPLY, tas: [TARA, TARA] }],
    ['a duplicate criterion', { ...REPLY, criteria: [CRITERIA[0], CRITERIA[0]] }],
    ['criteria out of order', { ...REPLY, tas: [{ ...TARA, criteria: [...TARA.criteria].reverse() }] }],
    ['a missing criterion', { ...REPLY, tas: [{ ...TARA, criteria: [TARA.criteria[0]] }] }],
    ['an alert count that does not add up', { ...REPLY, tas: [{ ...TARA, alerts: 0 }] }],
    ['an unknown status', { ...REPLY, tas: [{ ...TARA, criteria: [{ ...TARA.criteria[0], status: 'drift' }, TARA.criteria[1]] }] }],
    ['an alert without a gap', { ...REPLY, tas: [{ ...TARA, criteria: [{ ...TARA.criteria[0], gap: null }, TARA.criteria[1]] }] }],
    ['a mean without scores', { ...REPLY, tas: [{ ...TARA, criteria: [{ ...TARA.criteria[0], scores: 0 }, TARA.criteria[1]] }] }],
    ['a padded mean', { ...REPLY, criteria: [{ ...CRITERIA[0], instructors: { scores: 3, mean: '6.30' } }, CRITERIA[1]] }],
    ['a number for a mean', { ...REPLY, criteria: [{ ...CRITERIA[0], instructors: { scores: 3, mean: 6.3 } }, CRITERIA[1]] }],
    ['a list', [REPLY]],
  ])('refuses %s', (_, reply) => {
    expect(() => parseTaDrift(reply, EXAM)).toThrow(ApiClientError)
  })
})

describe('TA drift API and wording', () => {
  it('reads GET /TaDrift and never sends a bad exam ID', async () => {
    const client = { get: vi.fn().mockResolvedValue(REPLY) }
    const signal = new AbortController().signal
    expect((await createTaDriftApi(client).read(EXAM, signal)).tas).toHaveLength(1)
    expect(client.get).toHaveBeenCalledWith('/TaDrift', signal, { exam_id: EXAM })
    await expect(createTaDriftApi(client).read('0')).rejects.toMatchObject({ status: 503 })
    expect(client.get).toHaveBeenCalledTimes(1)
  })

  it('formats points, gaps and the threshold', () => {
    expect([shortPoints('8.3333'), shortPoints('6.6667'), shortPoints('7.5'), shortPoints('10')]).toEqual(['8.33', '6.67', '7.5', '10'])
    expect([signedGap('2'), signedGap('-1.01'), signedGap('0'), signedGap('-0.001')]).toEqual(['+2', '−1.01', '0', '0'])
    expect([percent('0.1'), percent('0.125')]).toEqual(['10%', '12.5%'])
  })

  it('explains failures', () => {
    expect(driftErrorMessage(new ApiClientError(403, 'x'))).toContain('instructors and TAs')
    expect(driftErrorMessage(new ApiClientError(404, 'x'))).toContain('no longer exists')
    expect(driftErrorMessage(new TypeError('offline'))).toContain('could not be loaded')
  })
})
