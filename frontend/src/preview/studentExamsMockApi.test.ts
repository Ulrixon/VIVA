import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStudentExamsSampleApi } from './studentExamsMockApi'
import { STUDENT_EXAM_SAMPLE_ACCOUNTS } from './studentExamsSamples'

const studentId = STUDENT_EXAM_SAMPLE_ACCOUNTS[0].id
afterEach(() => vi.useRealTimers())
describe('intercepted sample GET provider', () => {
  it('returns eligible samples through the same authenticated response adapter', async () => {
    vi.useFakeTimers()
    const called = vi.fn()
    const request = createStudentExamsSampleApi(studentId, 'ready', called).list(studentId)
    await vi.runAllTimersAsync()
    expect((await request).map((exam) => exam.exam_id)).toEqual(['9007199254740993', '2', '3', '4'])
    expect(called).toHaveBeenCalledTimes(1)
  })
  it('fails exactly once then permits an explicit retry', async () => {
    vi.useFakeTimers()
    const called = vi.fn()
    const api = createStudentExamsSampleApi(studentId, 'retry', called)
    const rejected = expect(api.list(studentId)).rejects.toMatchObject({ status: 503 })
    await vi.runAllTimersAsync()
    await rejected
    const retried = api.list(studentId)
    await vi.runAllTimersAsync()
    expect(await retried).toHaveLength(4)
    expect(called).toHaveBeenCalledTimes(2)
  })
  it.each(['unavailable', 'forbidden', 'wrong-account', 'unpublished'] as const)('does not turn %s into an empty list', async (mode) => {
    vi.useFakeTimers()
    const rejected = expect(createStudentExamsSampleApi(studentId, mode, vi.fn()).list(studentId)).rejects.toMatchObject({ status: mode === 'forbidden' ? 403 : 503 })
    await vi.runAllTimersAsync()
    await rejected
  })
  it('models an unpublished-response error even for the successful-empty account', async () => {
    vi.useFakeTimers()
    const emptyId = STUDENT_EXAM_SAMPLE_ACCOUNTS[2].id
    const rejected = expect(createStudentExamsSampleApi(emptyId, 'unpublished', vi.fn()).list(emptyId)).rejects.toMatchObject({ status: 503 })
    await vi.runAllTimersAsync()
    await rejected
  })
  it('aborts a slow request without returning another account snapshot', async () => {
    vi.useFakeTimers()
    const controller = new AbortController()
    const called = vi.fn()
    const rejected = expect(createStudentExamsSampleApi(studentId, 'slow', called).list(studentId, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    await vi.runAllTimersAsync()
    await rejected
    expect(called).toHaveBeenCalledTimes(1)
  })
})
