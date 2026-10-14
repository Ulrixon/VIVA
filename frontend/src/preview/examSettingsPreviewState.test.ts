import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createPreviewScenario,
  PREVIEW_GRADERS,
  previewGraderConfiguration,
  previewHasChanges,
  resolveMockSave,
} from './examSettingsPreviewState'

beforeEach(() => vi.stubEnv('TZ', 'UTC'))
afterEach(() => vi.unstubAllEnvs())

describe('preview-only in-memory settings fixtures', () => {
  it('creates independent Draft, Published, and new-unsaved scenarios', () => {
    const draft = createPreviewScenario('draft')
    const published = createPreviewScenario('published')
    const fresh = createPreviewScenario('new')
    expect(draft.saved?.isPublished).toBe(false)
    expect(published.saved?.isPublished).toBe(true)
    expect(fresh.saved).toBeNull()
    expect(fresh.value).toEqual({ dueAtLocal: '', isPublished: false, graderIds: [] })
    expect(draft.value.graderIds).not.toBe(draft.saved?.graderIds)
    expect(draft.saved?.graderIds).not.toBe(published.saved?.graderIds)
    expect(createPreviewScenario('draft')).toEqual(draft)
  })

  it('tracks edits without treating assignment order as a change', () => {
    const state = createPreviewScenario('draft')
    expect(previewHasChanges(state)).toBe(false)
    expect(previewHasChanges({ ...state, value: { ...state.value, isPublished: true } })).toBe(true)
    expect(previewHasChanges({ ...state, value: { ...state.value, dueAtLocal: '' } })).toBe(true)
    expect(previewHasChanges(createPreviewScenario('new'))).toBe(true)
    const ids = [PREVIEW_GRADERS[0].id, PREVIEW_GRADERS[1].id]
    expect(previewHasChanges({
      saved: { ...state.saved!, graderIds: ids },
      value: { ...state.value, graderIds: [...ids].reverse() },
    })).toBe(false)
  })

  it('distinguishes loaded-empty, loading, failed, and unavailable roster states', () => {
    expect(previewGraderConfiguration('empty')).toEqual({ status: 'ready', options: [] })
    expect(previewGraderConfiguration('loading').status).toBe('loading')
    expect(previewGraderConfiguration('error').status).toBe('error')
    const unavailable = previewGraderConfiguration('unavailable')
    expect(unavailable.status).toBe('ready')
    expect(unavailable.options).not.toContainEqual(PREVIEW_GRADERS[0])
    expect(unavailable.options).toEqual(PREVIEW_GRADERS.slice(1))
  })

  it('replaces only the mock saved snapshot after a successful save', () => {
    const original = createPreviewScenario('draft')
    const current = { ...original, value: { ...original.value, isPublished: true } }
    const revision = '2026-10-12T12:01:00.000Z'
    const result = resolveMockSave(current, PREVIEW_GRADERS, false, revision)
    expect(result.ok).toBe(true)
    expect(result.state.saved?.isPublished).toBe(true)
    expect(result.state.saved?.updatedAt).toBe(revision)
    expect(result.payload).toMatchObject({
      due_at: original.saved?.dueAt,
      is_published: true,
      expected_updated_at: original.saved?.updatedAt,
    })
    expect(previewHasChanges(result.state)).toBe(false)
    expect(original.saved?.isPublished).toBe(false)
    expect(current.value.isPublished).toBe(true)
  })

  it('retains the exact edited values and saved badge on simulated failure', () => {
    const original = createPreviewScenario('draft')
    const current = { ...original, value: { ...original.value, isPublished: true, dueAtLocal: '' } }
    const result = resolveMockSave(current, PREVIEW_GRADERS, true, '2026-10-12T12:01:00.000Z')
    expect(result.ok).toBe(false)
    expect(result.state).toBe(current)
    expect(result.payload).toBeNull()
    expect(result.error).toContain('Simulated save failure')
    expect(result.state.value.isPublished).toBe(true)
    expect(result.state.saved?.isPublished).toBe(false)
    expect(result.state.value.dueAtLocal).toBe('')
    expect(previewHasChanges(result.state)).toBe(true)
  })

  it('does not silently remove an unavailable assignment to make a mock save succeed', () => {
    const state = createPreviewScenario('draft')
    expect(() => resolveMockSave(state, previewGraderConfiguration('unavailable').options, false, '2026-10-12T12:01:00.000Z')).toThrow(/no longer available/)
    expect(state.value.graderIds).toEqual([PREVIEW_GRADERS[0].id])
    expect(state.saved?.graderIds).toEqual([PREVIEW_GRADERS[0].id])
  })

  it('supports blank deadline/graders in the UI-only new scenario without implying API creation', () => {
    const result = resolveMockSave(createPreviewScenario('new'), [], false, '2026-10-12T12:01:00.000Z')
    expect(result.ok).toBe(true)
    expect(result.payload).toEqual({ due_at: null, is_published: false, grader_ids: [] })
    expect(result.state.saved).toMatchObject({ dueAt: null, isPublished: false, graderIds: [] })
  })

  it('uses no network or persistence to resolve either mock outcome', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    try {
      const state = createPreviewScenario('draft')
      resolveMockSave(state, PREVIEW_GRADERS, false, '2026-10-12T12:01:00.000Z')
      resolveMockSave(state, PREVIEW_GRADERS, true, '2026-10-12T12:01:00.000Z')
      expect(fetchMock).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
