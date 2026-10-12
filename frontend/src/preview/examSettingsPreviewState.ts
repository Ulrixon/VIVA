import { examSettingsFromSnapshot, examSettingsToPayload } from '../lib/examSettings'
import type { ExamSettingsPayload, ExamSettingsSnapshot, ExamSettingsValue, GraderOption } from '../lib/examSettings'

export type PreviewScenario = 'draft' | 'published' | 'new'
export type PreviewGraderMode = 'ready' | 'loading' | 'error' | 'empty' | 'unavailable'

export interface PreviewExamState {
  value: ExamSettingsValue
  saved: ExamSettingsSnapshot | null
}

/** Synthetic, preview-only identities. These are never created in Supabase. */
export const PREVIEW_GRADERS: readonly GraderOption[] = [
  { id: '11111111-1111-4111-8111-111111111111', label: 'Preview Instructor', courseRole: 'instructor' },
  { id: '22222222-2222-4222-8222-222222222222', label: 'Preview TA One', courseRole: 'ta' },
  { id: '33333333-3333-4333-8333-333333333333', label: 'Preview TA Two', courseRole: 'ta' },
]

export function createPreviewScenario(scenario: PreviewScenario): PreviewExamState {
  if (scenario === 'new') {
    return { value: { dueAtLocal: '', isPublished: false, graderIds: [] }, saved: null }
  }
  const saved: ExamSettingsSnapshot = {
    dueAt: '2026-10-20T23:59:00Z',
    isPublished: scenario === 'published',
    graderIds: [PREVIEW_GRADERS[0].id],
    updatedAt: '2026-10-12T12:00:00.123456Z',
  }
  return { saved, value: examSettingsFromSnapshot(saved) }
}

function sameAssignments(first: readonly string[], second: readonly string[]): boolean {
  const canonical = (ids: readonly string[]) => [...ids].map((id) => id.toLowerCase()).sort()
  return JSON.stringify(canonical(first)) === JSON.stringify(canonical(second))
}

export function previewHasChanges(state: PreviewExamState): boolean {
  if (state.saved === null) return true
  const savedValue = examSettingsFromSnapshot(state.saved)
  return state.value.dueAtLocal !== savedValue.dueAtLocal ||
    state.value.isPublished !== savedValue.isPublished ||
    !sameAssignments(state.value.graderIds, savedValue.graderIds)
}

export function previewGraderConfiguration(mode: PreviewGraderMode): {
  status: 'loading' | 'ready' | 'error'
  options: readonly GraderOption[]
} {
  if (mode === 'empty') return { status: 'ready', options: [] }
  if (mode === 'unavailable') return { status: 'ready', options: PREVIEW_GRADERS.slice(1) }
  return { status: mode === 'ready' ? 'ready' : mode, options: PREVIEW_GRADERS }
}

export type MockSaveResult = {
  ok: true
  state: PreviewExamState
  payload: ExamSettingsPayload
  error: null
} | {
  ok: false
  state: PreviewExamState
  payload: null
  error: string
}

/** No IO or persistence: success replaces only the preview's in-memory snapshot. */
export function resolveMockSave(
  current: PreviewExamState,
  options: readonly GraderOption[],
  fail: boolean,
  revision: string,
): MockSaveResult {
  const payload = examSettingsToPayload(current.value, options, current.saved)
  if (fail) {
    return {
      ok: false,
      state: current,
      payload: null,
      error: 'Simulated save failure. Your edits and the mock saved status have not changed.',
    }
  }
  const saved: ExamSettingsSnapshot = {
    dueAt: payload.due_at,
    isPublished: payload.is_published,
    graderIds: [...payload.grader_ids],
    updatedAt: revision,
  }
  return { ok: true, state: { saved, value: examSettingsFromSnapshot(saved) }, payload, error: null }
}
