import { ApiClientError } from './authenticatedApiClient'
import { parseExamStatistics } from './examStatistics'
import type { ExamStatisticsApi } from './examStatistics'
import type { GradeApprovalApi } from './gradeApproval'

/**
 * Task 17.3 demo: class statistics built from the demo backend's final-grade state (synthetic data),
 * in the task 17.1 reply shape and checked by the real parser. Nothing leaves the browser.
 */
const CRITERIA = [{ id: '9001', name: 'Explains the data structure', max: 10 }, { id: '9002', name: 'Gives a fitting example', max: 5 }]
// How each demo total splits over the two criteria.
const SPLIT: Readonly<Record<string, readonly [number, number]>> = { 15: [10, 5], 14: [10, 4], 13: [9, 4], 11.5: [7.5, 4], 9: [5, 4] }
// Main grader's review time per graded submission, in milliseconds.
const REVIEW_MS = [252_000, 318_000, 196_000, 287_000, 230_000]

const text = (value: number) => String(Number(value.toFixed(2)))
function stats(values: number[]) {
  if (!values.length) return { mean: null, median: null, min: null, max: null, std_dev: null }
  const sorted = [...values].sort((a, b) => a - b)
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const middle = sorted.length / 2
  const median = sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2
  const std = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length)
  return { mean: text(mean), median: text(median), min: text(sorted[0]), max: text(sorted.at(-1)!), std_dev: text(std) }
}

export function createDemoExamStatisticsApi(approval: GradeApprovalApi): ExamStatisticsApi {
  return {
    async read(examId, signal) {
      const state = await approval.read(examId, signal)
      if (state.criteriaCount !== 0 && state.criteriaCount !== CRITERIA.length) throw new ApiClientError(503, 'Unexpected demo rubric.')
      const rubric = state.criteriaCount ? CRITERIA : []
      const graded = state.submissions.filter((row) => row.complete && row.score !== null && SPLIT[row.score])
      const totals = graded.map((row) => Number(row.score))
      const possible = rubric.reduce((sum, criterion) => sum + criterion.max, 0)
      const bands = Array.from({ length: 10 }, (_, n) => ({ from_percent: n * 10, to_percent: n * 10 + 10,
        students: totals.filter((total) => Math.min(9, Math.floor((total / possible) * 10)) === n).length }))
      const times = graded.map((_, index) => REVIEW_MS[index % REVIEW_MS.length])
      const timeStats = stats(times)
      // The demo AI suggested a score on the first criterion of every graded submission; graders started from it on all but one.
      const started = Math.max(0, graded.length - 1)
      const students = Array.from({ length: state.rostered }, (_, index) => {
        const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`
        const row = state.submissions.find((item) => item.studentId === id)
        const done = graded.includes(row!)
        return { student_id: id, full_name: `Synthetic Student ${String(index + 1).padStart(2, '0')}`,
          email: `student${String(index + 1).padStart(2, '0')}@example.test`,
          submission_id: row?.submissionId ?? null, status: row?.status ?? null, graded: done, score: done ? row!.score : null }
      })
      return parseExamStatistics({
        exam_id: examId, course_id: '77', title: state.title, points_possible: String(possible),
        summary: { rostered: state.rostered, submitted: state.submissions.length, graded: graded.length,
          approved: state.approval !== null, ...stats(totals) },
        distribution: graded.length ? bands : [],
        criteria: rubric.map((criterion, index) => {
          const points = graded.map((row) => SPLIT[row.score!][index])
          const s = stats(points)
          return { id: criterion.id, position: index + 1, name: criterion.name, max_points: String(criterion.max), graded: points.length,
            mean: s.mean, mean_percent: s.mean === null ? null : String(Number(((Number(s.mean) / criterion.max) * 100).toFixed(1))),
            min: s.min, max: s.max }
        }),
        review_time: { submissions: times.length, total_ms: times.reduce((sum, value) => sum + value, 0),
          mean_ms: timeStats.mean === null ? null : Math.round(Number(timeStats.mean)),
          median_ms: timeStats.median === null ? null : Math.round(Number(timeStats.median)) },
        ai_assist: { scores: graded.length * rubric.length, with_suggestion_available: graded.length, started_from_suggestion: started,
          accepted: Math.ceil(started / 2), overridden: Math.floor(started / 2), annotated: 0,
          mean_abs_difference: started ? '0.75' : null },
        students,
      }, examId)
    },
  }
}
