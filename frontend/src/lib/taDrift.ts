import { ApiClientError } from './authenticatedApiClient'
import type { AuthenticatedApiClient } from './authenticatedApiClient'

/** Task 20.6: GET /TaDrift (docs/api/ta-drift-contract.md). */
export type DriftStatus = 'alert' | 'ok' | 'not_enough_scores'
export interface DriftCriterion {
  readonly id: string
  readonly name: string
  readonly maxPoints: string
  /** Points: a gap larger than this is an alert. */
  readonly threshold: string
  readonly instructors: { readonly scores: number; readonly mean: string | null }
}
export interface DriftRow {
  readonly criterionId: string
  readonly scores: number
  readonly mean: string | null
  /** TA average minus the instructors' average; negative when the TA scores lower. */
  readonly gap: string | null
  readonly status: DriftStatus
}
export interface DriftTa {
  readonly id: string
  readonly fullName: string | null
  readonly email: string
  readonly alerts: number
  readonly criteria: readonly DriftRow[]
}
export interface TaDrift {
  readonly examId: string
  /** 'ta': the list holds only the signed-in TA. */
  readonly viewerRole: 'instructor' | 'ta'
  /** Share of a criterion's maximum, such as "0.1". */
  readonly thresholdRatio: string
  readonly minScores: number
  readonly criteria: readonly DriftCriterion[]
  readonly tas: readonly DriftTa[]
}
export interface TaDriftApi {
  read(examId: string, signal?: AbortSignal): Promise<TaDrift>
}

const ID = /^[1-9][0-9]{0,18}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const POINTS = /^(0|[1-9][0-9]{0,5})(\.[0-9]*[1-9])?$/
const SIGNED = /^-?(0|[1-9][0-9]{0,5})(\.[0-9]*[1-9])?$/
const STATUSES: readonly unknown[] = ['alert', 'ok', 'not_enough_scores']
const MAX_ITEMS = 500

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max
const points = (value: unknown): value is string => typeof value === 'string' && POINTS.test(value)
const optional = (value: unknown, pattern: RegExp) => value === null || (typeof value === 'string' && pattern.test(value))
const list = (value: unknown): value is unknown[] => Array.isArray(value) && value.length <= MAX_ITEMS

function invalid(): never {
  throw new ApiClientError(503, 'The TA drift check could not be verified. Reload to check it again.')
}

/** Strict reading of the reply: anything unexpected is an error, never an alert shown or hidden by mistake. */
export function parseTaDrift(value: unknown, examId: string): TaDrift {
  if (!record(value) || value.exam_id !== examId || (value.viewer_role !== 'instructor' && value.viewer_role !== 'ta') ||
      !points(value.threshold_ratio) || !count(value.min_scores) || !list(value.criteria) || !list(value.tas)) return invalid()
  const criteria = value.criteria.map((item: unknown): DriftCriterion => {
    if (!record(item) || typeof item.id !== 'string' || !ID.test(item.id) || !text(item.name, 255) || !points(item.max_points) ||
        !points(item.threshold) || !record(item.instructors) || !count(item.instructors.scores) ||
        !optional(item.instructors.mean, POINTS) || (item.instructors.scores === 0) !== (item.instructors.mean === null)) return invalid()
    return { id: item.id, name: item.name, maxPoints: item.max_points, threshold: item.threshold,
      instructors: { scores: item.instructors.scores, mean: item.instructors.mean as string | null } }
  })
  const order = criteria.map((criterion) => criterion.id)
  if (new Set(order).size !== order.length) return invalid()
  const seen = new Set<string>()
  const tas = value.tas.map((item: unknown): DriftTa => {
    if (!record(item) || typeof item.id !== 'string' || !UUID.test(item.id) || seen.has(item.id) ||
        !(item.full_name === null || text(item.full_name, 255)) || !text(item.email, 320) || !count(item.alerts) ||
        !Array.isArray(item.criteria) || item.criteria.length !== criteria.length) return invalid()
    seen.add(item.id)
    const rows = item.criteria.map((row: unknown, index): DriftRow => {
      if (!record(row) || row.criterion_id !== order[index] || !count(row.scores) || !optional(row.mean, POINTS) ||
          !optional(row.gap, SIGNED) || !STATUSES.includes(row.status) || (row.scores === 0) !== (row.mean === null) ||
          (row.status !== 'not_enough_scores' && row.gap === null)) return invalid()
      return { criterionId: row.criterion_id, scores: row.scores, mean: row.mean as string | null,
        gap: row.gap as string | null, status: row.status as DriftStatus }
    })
    if (rows.filter((row) => row.status === 'alert').length !== item.alerts) return invalid()
    return { id: item.id, fullName: item.full_name as string | null, email: item.email as string, alerts: item.alerts, criteria: rows }
  })
  if (value.viewer_role === 'ta' && tas.length !== 1) return invalid()
  return { examId, viewerRole: value.viewer_role, thresholdRatio: value.threshold_ratio, minScores: value.min_scores, criteria, tas }
}

export function createTaDriftApi(client: Pick<AuthenticatedApiClient, 'get'>): TaDriftApi {
  return {
    async read(examId, signal) {
      if (!ID.test(examId)) return invalid()
      return parseTaDrift(await client.get('/TaDrift', signal, { exam_id: examId }), examId)
    },
  }
}

export function driftErrorMessage(error: unknown): string {
  const status = error instanceof ApiClientError ? error.status : null
  if (status === 401) return 'Your session has expired. Sign in again to see the TA drift check.'
  if (status === 403) return 'Only the course\'s instructors and TAs can see the TA drift check.'
  if (status === 404) return 'This exam no longer exists. Choose another exam.'
  return 'The TA drift check could not be loaded. Try again.'
}

/** "8.3333" -> "8.33", "6.6667" -> "6.67", "7.5" -> "7.5"; the server sends up to 4 decimals. */
export function shortPoints(value: string): string {
  return String(Number(Number(value).toFixed(2)))
}

/** "+2", "−1.01", "0": the TA's average against the instructors'. */
export function signedGap(gap: string): string {
  const short = shortPoints(gap.replace(/^-/, ''))
  if (short === '0') return '0'
  return gap.startsWith('-') ? `−${short}` : `+${short}`
}

export function percent(ratio: string): string {
  return `${Number((Number(ratio) * 100).toFixed(2))}%`
}
