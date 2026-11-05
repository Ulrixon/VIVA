import { describe, expect, it } from 'vitest'
import { validateDemoSubmissionReceipt } from './submissionReceiptStore'
const context = { studentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', examId: 'practice', questionIds: ['q1', 'q2'] }
function value() {
  const asset = { questionId: null, submissionId: 'demo-active', status: 'verified', verifiedAt: '2026-10-28T12:00:00Z' }
  return { ...context, demo: true, submissionId: 'demo-submission-1', mode: 'whole-exam', submittedAt: '2026-10-28T12:00:00Z', status: 'submitted',
    uploads: [{ ...asset, assetId: 'whole', uploadId: 'upload-video', kind: 'video', sizeBytes: 123, contentType: 'video/webm' },
      { ...asset, assetId: 'report', uploadId: 'upload-report', kind: 'report', sizeBytes: 20, contentType: 'application/pdf' }] }
}
describe('local demo submission receipt verification', () => {
  it('retains only verified metadata and strips URLs, credentials and arbitrary response fields', () => {
    const receipt = validateDemoSubmissionReceipt({ ...value(), signedUrl: 'never-save', token: 'never-save' }, context)
    expect(receipt.demo).toBe(true)
    expect(receipt.uploads).toHaveLength(2)
    expect(Object.isFrozen(receipt.uploads)).toBe(true)
    expect(receipt).not.toHaveProperty('signedUrl')
    expect(receipt).not.toHaveProperty('token')
  })
  it.each([
    { demo: false }, { studentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' }, { examId: '42' },
    { status: 'uploaded' }, { submittedAt: 'invalid' }, { uploads: [value().uploads[0]] },
  ])('refuses unconfirmed, incomplete or other-context metadata: %j', (change) => {
    expect(() => validateDemoSubmissionReceipt({ ...value(), ...change }, context)).toThrow()
  })
  it('requires a separate verified video for each question', () => {
    const original = value()
    const perQuestion = { ...original, mode: 'per-question', uploads: [
      { ...original.uploads[0], assetId: 'q1', uploadId: 'upload-1', questionId: 'q1' },
      { ...original.uploads[0], assetId: 'q2', uploadId: 'upload-2', questionId: 'q2' }, original.uploads[1],
    ] }
    expect(validateDemoSubmissionReceipt(perQuestion, context).uploads).toHaveLength(3)
    expect(() => validateDemoSubmissionReceipt({ ...perQuestion, uploads: [perQuestion.uploads[0], perQuestion.uploads[0], original.uploads[1]] }, context)).toThrow()
  })
})
