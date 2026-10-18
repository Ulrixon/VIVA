import { createAuthenticatedApiClient } from '../lib/authenticatedApiClient'
import { createStudentExamsApi } from '../lib/studentExamsApi'
import { STUDENT_EXAM_SAMPLE_ACCOUNTS, studentExamsSampleResponse } from './studentExamsSamples'

export type StudentExamsSampleMode = 'ready' | 'slow' | 'retry' | 'unavailable' | 'forbidden' | 'wrong-account' | 'unpublished'

/** Review-only provider; never delegates to global fetch, Auth, or storage. */
export function createStudentExamsSampleApi(studentId: string, mode: StudentExamsSampleMode, onRequest: () => void) {
  let requests = 0
  return createStudentExamsApi(createAuthenticatedApiClient('https://mock.viva.invalid', async () => `synthetic-${studentId}`, async (url, init) => {
    if (String(url) !== 'https://mock.viva.invalid/Exams' || init?.method !== 'GET' ||
        (init.headers as Record<string, string>)?.Authorization !== `Bearer synthetic-${studentId}`) throw new Error('Only the synthetic authenticated GET is permitted.')
    const requestNumber = ++requests
    onRequest()
    await new Promise<void>((resolve, reject) => {
      if (init.signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return }
      const timer = setTimeout(() => { init.signal?.removeEventListener('abort', abort); resolve() }, mode === 'slow' ? 2400 : 500)
      function abort() { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')) }
      init.signal?.addEventListener('abort', abort, { once: true })
    })
    if (mode === 'unavailable' || (mode === 'retry' && requestNumber === 1)) return Response.json({ detail: 'Synthetic service failure' }, { status: 503 })
    if (mode === 'forbidden') return Response.json({ detail: 'Synthetic permission failure' }, { status: 403 })
    if (mode === 'wrong-account') {
      const otherId = STUDENT_EXAM_SAMPLE_ACCOUNTS.find((account) => account.id !== studentId)!.id
      return Response.json(studentExamsSampleResponse(otherId))
    }
    const body = studentExamsSampleResponse(studentId)
    if (mode === 'unpublished') {
      const exam = body.exams[0] ?? studentExamsSampleResponse(STUDENT_EXAM_SAMPLE_ACCOUNTS[0].id).exams[0]
      return Response.json({ ...body, exams: [{ ...exam, is_published: false }] })
    }
    return Response.json(body)
  }))
}
