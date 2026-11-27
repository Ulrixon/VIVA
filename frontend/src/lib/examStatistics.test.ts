import { describe, expect, it, vi } from 'vitest'
import { ApiClientError } from './authenticatedApiClient'
import { createExamStatisticsApi, duration, parseExamStatistics, percentOf, statisticsErrorMessage, STATISTICS_PATH } from './examStatistics'
import { EXAM, NOTHING_GRADED, REPLY, uid } from './examStatistics.fixtures'

describe('exam statistics reply (task 17.3)', () => {
  it('reads the contract example', () => {
    const stats = parseExamStatistics(REPLY, EXAM)
    expect(stats.summary).toEqual({ rostered: 5, submitted: 4, graded: 2, approved: false, mean: '13.5', median: '13.5', min: '12', max: '15', stdDev: '1.5' })
    expect(stats.distribution.map((b) => b.students)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 1])
    expect(stats.criteria[0]).toEqual({ id: '41', position: 1, name: 'Content', maxPoints: '10', graded: 2, mean: '9', meanPercent: '90', min: '8', max: '10' })
    expect(stats.reviewTime).toEqual({ submissions: 2, totalMs: 110000, meanMs: 55000, medianMs: 55000 })
    expect(stats.aiAssist).toMatchObject({ startedFromSuggestion: 2, accepted: 1, meanAbsDifference: '0.5' })
    expect(stats.students[4]).toEqual({ studentId: uid(5), fullName: 'Eve Synthetic', email: 'eve@vt.edu', submissionId: null, status: null, graded: false, score: null })
  })

  it('reads an exam with nothing graded', () => {
    const stats = parseExamStatistics(NOTHING_GRADED, EXAM)
    expect([stats.summary.mean, stats.distribution, stats.criteria[0].mean, stats.reviewTime.meanMs]).toEqual([null, [], null, null])
  })

  it.each([
    ['another exam', { ...REPLY, exam_id: '18' }],
    ['more graded than submitted', { ...REPLY, summary: { ...REPLY.summary, graded: 5 } }],
    ['a graded exam without a mean', { ...REPLY, summary: { ...REPLY.summary, mean: null } }],
    ['bands that do not add up', { ...REPLY, distribution: REPLY.distribution.map((b, i) => i === 0 ? { ...b, students: 3 } : b) }],
    ['nine bands', { ...REPLY, distribution: REPLY.distribution.slice(1) }],
    ['bands out of order', { ...REPLY, distribution: [...REPLY.distribution].reverse() }],
    ['a duplicate criterion', { ...REPLY, criteria: [REPLY.criteria[0], REPLY.criteria[0]] }],
    ['a padded mean', { ...REPLY, criteria: [{ ...REPLY.criteria[0], mean: '9.00' }, REPLY.criteria[1]] }],
    ['decisions that do not add up', { ...REPLY, ai_assist: { ...REPLY.ai_assist, accepted: 2 } }],
    ['a missing student', { ...REPLY, students: REPLY.students.slice(0, 4) }],
    ['a graded student without a score', { ...REPLY, students: [{ ...REPLY.students[0], score: null }, ...REPLY.students.slice(1)] }],
    ['a submission without a status', { ...REPLY, students: [{ ...REPLY.students[0], status: null }, ...REPLY.students.slice(1)] }],
    ['an unknown status', { ...REPLY, students: [{ ...REPLY.students[0], status: 'done' }, ...REPLY.students.slice(1)] }],
    ['a number for a score', { ...REPLY, students: [{ ...REPLY.students[0], score: 12 }, ...REPLY.students.slice(1)] }],
    ['review time without a mean', { ...REPLY, review_time: { ...REPLY.review_time, mean_ms: null } }],
    ['a list', [REPLY]],
  ])('refuses %s', (_, reply) => {
    expect(() => parseExamStatistics(reply, EXAM)).toThrow(ApiClientError)
  })
})

describe('exam statistics API and helpers', () => {
  it('reads the proposed endpoint and never sends a bad exam ID', async () => {
    const client = { get: vi.fn().mockResolvedValue(REPLY) }
    const signal = new AbortController().signal
    expect((await createExamStatisticsApi(client).read(EXAM, signal)).title).toBe('Oral exam 1')
    expect(client.get).toHaveBeenCalledWith(STATISTICS_PATH, signal, { exam_id: EXAM })
    expect(STATISTICS_PATH).toBe('/ExamStatistics')
    await expect(createExamStatisticsApi(client).read('x')).rejects.toMatchObject({ status: 503 })
    expect(client.get).toHaveBeenCalledTimes(1)
  })

  it('formats percents and durations', () => {
    expect([percentOf('13.5', '15'), percentOf('1', '3'), percentOf(null, '15'), percentOf('1', '0')]).toEqual(['90', '33.3', null, null])
    expect([duration(55000), duration(125000), duration(120000), duration(null)]).toEqual(['55 s', '2 min 5 s', '2 min', '—'])
  })

  it('explains failures', () => {
    expect(statisticsErrorMessage(new ApiClientError(403, 'x'))).toContain('Only an instructor')
    expect(statisticsErrorMessage(new ApiClientError(404, 'x'))).toContain('not available')
    expect(statisticsErrorMessage(new TypeError('offline'))).toContain('could not be loaded')
  })
})
