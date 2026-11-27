import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'
import { STUDENT_SUBMISSION_STATES } from './studentExamsTypes'
import type { StudentSubmissionState } from './studentExamsTypes'

/**
 * Task 17.3: the class dashboard's numbers (docs/api/exam-statistics-contract.md, task 17.1).
 * The endpoint is task 17.2; until it exists, STATISTICS_PATH is the proposed name and the reply
 * is assumed to be the SQL reply unchanged.
 */
export const STATISTICS_PATH = '/ExamStatistics'

export interface StatisticsSummary {
  readonly rostered: number
  readonly submitted: number
  readonly graded: number
  readonly approved: boolean
  /** Graded totals; null when nothing is graded. */
  readonly mean: string | null
  readonly median: string | null
  readonly min: string | null
  readonly max: string | null
  readonly stdDev: string | null
}
export interface DistributionBand { readonly fromPercent: number; readonly toPercent: number; readonly students: number }
export interface CriterionStatistics {
  readonly id: string
  readonly position: number
  readonly name: string
  readonly maxPoints: string
  readonly graded: number
  readonly mean: string | null
  readonly meanPercent: string | null
  readonly min: string | null
  readonly max: string | null
}
export interface ReviewTime { readonly submissions: number; readonly totalMs: number; readonly meanMs: number | null; readonly medianMs: number | null }
export interface AiAssist {
  readonly scores: number
  readonly withSuggestionAvailable: number
  readonly startedFromSuggestion: number
  readonly accepted: number
  readonly overridden: number
  readonly annotated: number
  readonly meanAbsDifference: string | null
}
export interface StudentResult {
  readonly studentId: string
  readonly fullName: string | null
  readonly email: string
  readonly submissionId: string | null
  readonly status: StudentSubmissionState | null
  readonly graded: boolean
  readonly score: string | null
}
export interface ExamStatistics {
  readonly examId: string
  readonly courseId: string
  readonly title: string
  readonly pointsPossible: string
  readonly summary: StatisticsSummary
  /** Ten bands of 10 percent, or empty when nothing is graded. */
  readonly distribution: readonly DistributionBand[]
  readonly criteria: readonly CriterionStatistics[]
  readonly reviewTime: ReviewTime
  readonly aiAssist: AiAssist
  readonly students: readonly StudentResult[]
}
export interface ExamStatisticsApi {
  read(examId: string, signal?: AbortSignal): Promise<ExamStatistics>
}

const ID = /^[1-9][0-9]{0,18}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DECIMAL = /^(0|[1-9][0-9]{0,7})(\.[0-9]*[1-9])?$/
const MAX_STUDENTS = 2000
const MAX_CRITERIA = 100

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const decimal = (value: unknown): value is string => typeof value === 'string' && DECIMAL.test(value)
const maybe = (value: unknown): value is string | null => value === null || decimal(value)
const maybeCount = (value: unknown): value is number | null => value === null || count(value)

function invalid(): never {
  throw new ApiClientError(503, 'The class statistics could not be verified. Reload to check them again.')
}

/** Strict reading: anything unexpected is an error, never a wrong number on the dashboard. */
export function parseExamStatistics(value: unknown, examId: string): ExamStatistics {
  if (!record(value) || value.exam_id !== examId || typeof value.course_id !== 'string' || !ID.test(value.course_id) ||
      !text(value.title, 255) || !decimal(value.points_possible)) return invalid()
  const s = value.summary
  if (!record(s) || !count(s.rostered) || !count(s.submitted) || !count(s.graded) || typeof s.approved !== 'boolean' ||
      !maybe(s.mean) || !maybe(s.median) || !maybe(s.min) || !maybe(s.max) || !maybe(s.std_dev) ||
      s.submitted > s.rostered || s.graded > s.submitted || (s.graded === 0) !== (s.mean === null)) return invalid()
  const summary: StatisticsSummary = { rostered: s.rostered, submitted: s.submitted, graded: s.graded, approved: s.approved,
    mean: s.mean, median: s.median as string | null, min: s.min as string | null, max: s.max as string | null, stdDev: s.std_dev as string | null }

  if (!Array.isArray(value.distribution) || ![0, 10].includes(value.distribution.length)) return invalid()
  const distribution = value.distribution.map((band: unknown, index): DistributionBand => {
    if (!record(band) || band.from_percent !== index * 10 || band.to_percent !== index * 10 + 10 || !count(band.students)) return invalid()
    return { fromPercent: band.from_percent, toPercent: band.to_percent, students: band.students }
  })
  if (distribution.length && distribution.reduce((sum, band) => sum + band.students, 0) !== summary.graded) return invalid()

  if (!Array.isArray(value.criteria) || value.criteria.length > MAX_CRITERIA) return invalid()
  const ids = new Set<string>()
  const criteria = value.criteria.map((item: unknown): CriterionStatistics => {
    if (!record(item) || typeof item.id !== 'string' || !ID.test(item.id) || ids.has(item.id) || !count(item.position) ||
        !text(item.name, 255) || !decimal(item.max_points) || !count(item.graded) || item.graded > summary.graded ||
        !maybe(item.mean) || !maybe(item.mean_percent) || !maybe(item.min) || !maybe(item.max) ||
        (item.graded === 0) !== (item.mean === null)) return invalid()
    ids.add(item.id)
    return { id: item.id, position: item.position, name: item.name, maxPoints: item.max_points, graded: item.graded,
      mean: item.mean, meanPercent: item.mean_percent as string | null, min: item.min as string | null, max: item.max as string | null }
  })

  const t = value.review_time
  if (!record(t) || !count(t.submissions) || !count(t.total_ms) || !maybeCount(t.mean_ms) || !maybeCount(t.median_ms) ||
      t.submissions > summary.graded || (t.submissions === 0) !== (t.mean_ms === null)) return invalid()
  const reviewTime: ReviewTime = { submissions: t.submissions, totalMs: t.total_ms, meanMs: t.mean_ms, medianMs: t.median_ms as number | null }

  const a = value.ai_assist
  if (!record(a) || !count(a.scores) || !count(a.with_suggestion_available) || !count(a.started_from_suggestion) ||
      !count(a.accepted) || !count(a.overridden) || !count(a.annotated) || !maybe(a.mean_abs_difference) ||
      a.with_suggestion_available > a.scores || a.started_from_suggestion > a.scores ||
      a.accepted + a.overridden + a.annotated !== a.started_from_suggestion) return invalid()
  const aiAssist: AiAssist = { scores: a.scores, withSuggestionAvailable: a.with_suggestion_available,
    startedFromSuggestion: a.started_from_suggestion, accepted: a.accepted, overridden: a.overridden, annotated: a.annotated,
    meanAbsDifference: a.mean_abs_difference }

  if (!Array.isArray(value.students) || value.students.length > MAX_STUDENTS || value.students.length !== summary.rostered) return invalid()
  const seen = new Set<string>()
  const students = value.students.map((item: unknown): StudentResult => {
    if (!record(item) || typeof item.student_id !== 'string' || !UUID.test(item.student_id) || seen.has(item.student_id) ||
        !(item.full_name === null || text(item.full_name, 255)) || !text(item.email, 320) ||
        !(item.submission_id === null || (typeof item.submission_id === 'string' && ID.test(item.submission_id))) ||
        !(item.status === null || (STUDENT_SUBMISSION_STATES as readonly unknown[]).includes(item.status)) ||
        (item.submission_id === null) !== (item.status === null) || typeof item.graded !== 'boolean' || !maybe(item.score) ||
        item.graded !== (item.score !== null) || (item.graded && item.submission_id === null)) return invalid()
    seen.add(item.student_id)
    return { studentId: item.student_id, fullName: item.full_name as string | null, email: item.email as string,
      submissionId: item.submission_id as string | null, status: item.status as StudentSubmissionState | null,
      graded: item.graded, score: item.score }
  })
  if (students.filter((student) => student.submissionId).length !== summary.submitted ||
      students.filter((student) => student.graded).length !== summary.graded) return invalid()

  return { examId, courseId: value.course_id, title: value.title, pointsPossible: value.points_possible,
    summary, distribution, criteria, reviewTime, aiAssist, students }
}

export function createExamStatisticsApi(client: Pick<AuthenticatedApiClient, 'get'>): ExamStatisticsApi {
  return {
    async read(examId, signal) {
      if (!ID.test(examId)) return invalid()
      return parseExamStatistics(await client.get(STATISTICS_PATH, signal, { exam_id: examId }), examId)
    },
  }
}

export function statisticsErrorMessage(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to see the class dashboard.'
  if (status === 403) return 'Only an instructor of this course can see its class dashboard.'
  if (status === 404) return 'The class dashboard is not available for this exam yet, or the exam no longer exists.'
  if (error instanceof ApiClientError && error.status === 503 && error.message.includes('verified')) return error.message
  return 'The class dashboard could not be loaded. Try again.'
}

/** "13.5" of "15" -> "90"; null when there are no points. */
export function percentOf(points: string | null, possible: string): string | null {
  if (points === null || Number(possible) <= 0) return null
  return String(Number(((Number(points) / Number(possible)) * 100).toFixed(1)))
}

/** 55000 -> "55 s", 125000 -> "2 min 5 s". */
export function duration(ms: number | null): string {
  if (ms === null) return '—'
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.floor(seconds / 60), rest = seconds % 60
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`
}
