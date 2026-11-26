import { afterEach, describe, expect, it } from 'vitest'
import { createDemoExamStatisticsApi } from './examStatisticsDemo'
import { createMockSubmissionReviewApi } from './submissionReviewApi'

const apis: Array<{ dispose(): void }> = []
afterEach(() => { for (const api of apis.splice(0)) api.dispose() })
function demo() {
  const review = createMockSubmissionReviewApi('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { delayMs: 0 })
  apis.push(review)
  return createDemoExamStatisticsApi(review.approval!)
}

describe('demo class statistics (task 17.3)', () => {
  it('builds exam 504 from the demo final grades (14, 11.5, 9 and 15 of 15)', async () => {
    const stats = await demo().read('504')
    expect(stats.summary).toEqual({ rostered: 5, submitted: 4, graded: 4, approved: false, mean: '12.38', median: '12.75', min: '9', max: '15', stdDev: '2.33' })
    expect(stats.distribution.map((band) => band.students)).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 0, 2])
    expect(stats.criteria.map((c) => [c.mean, c.meanPercent])).toEqual([['8.13', '81.3'], ['4.25', '85']])
    expect(stats.students.filter((s) => s.graded)).toHaveLength(4)
    expect(stats.students[4]).toMatchObject({ submissionId: null, status: null })
  })

  it('counts only fully scored submissions on exam 501, and nothing on the empty exam', async () => {
    const api = demo()
    const stats = await api.read('501')
    expect([stats.summary.rostered, stats.summary.submitted, stats.summary.graded]).toEqual([8, 6, 2])
    const empty = await api.read('503')
    expect([empty.summary.rostered, empty.criteria, empty.distribution, empty.pointsPossible]).toEqual([0, [], [], '0'])
  })
})
