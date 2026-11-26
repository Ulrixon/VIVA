import type { SubmissionCriterionEvidence } from '../lib/criterionEvidence'
import type { SavedCriterion } from '../lib/examBuilder'
import type { SubmissionTranscript, TranscriptSpeaker } from '../lib/submissionTranscriptApi'

export const evidencePreviewCompletedAt = '2026-11-13T12:00:00Z'
const baseId = (submissionId: string) => submissionId === '21' ? 901 : 1901
const words: readonly { speaker: TranscriptSpeaker; text: string }[] = [
  { speaker: 'examiner', text: 'Explain the main idea and give an example.' },
  { speaker: 'student', text: 'I will describe the idea before applying it.' },
  { speaker: 'student', text: 'The order of the operations matters.' },
  { speaker: 'student', text: 'First I state the relevant condition.' },
  { speaker: 'student', text: 'This is the first cited explanation of the core idea.' },
  { speaker: 'student', text: 'The next step follows from that condition.' },
  { speaker: 'student', text: 'I check that the assumption still holds.' },
  { speaker: 'examiner', text: 'What would change for a different input?' },
  { speaker: 'student', text: 'I would compare the two inputs directly.' },
  { speaker: 'student', text: 'This single example supports criterion three.' },
  { speaker: 'student', text: 'That gives a way to check the result.' },
  { speaker: 'student', text: 'I can also describe the boundary case.' },
  { speaker: 'student', text: 'This is the second cited example for the core idea.' },
  { speaker: 'student', text: 'Both observations support the same conclusion.' },
  { speaker: 'student', text: 'This later passage is used after the fixture mapping refresh.' },
  { speaker: 'examiner', text: 'Summarize why your approach works.' },
  { speaker: 'student', text: 'The order and the condition explain the result.' },
  { speaker: 'student', text: 'The example makes that reasoning concrete.' },
  { speaker: 'student', text: 'I have checked the relevant edge case.' },
  { speaker: 'student', text: 'That completes my explanation.' },
]

/** Development data uses backend-shaped stable IDs and explicitly mapped roles. */
export function evidencePreviewTranscript(submissionId: string): SubmissionTranscript {
  return {
    submissionId, speakersSwapped: false, speechModel: 'synthetic-review-fixture', completedAt: evidencePreviewCompletedAt,
    speakers: [
      { rawSpeaker: 'SPEAKER_00', speaker: 'student', speechMs: 13600 },
      { rawSpeaker: 'SPEAKER_01', speaker: 'examiner', speechMs: 2400 },
    ],
    segments: words.map((row, index) => ({ segmentId: String(baseId(submissionId) + index), segmentNo: index + 1,
      startMs: index * 1000, endMs: index * 1000 + 800, speaker: row.speaker,
      rawSpeaker: row.speaker === 'examiner' ? 'SPEAKER_01' : 'SPEAKER_00', text: row.text })),
  }
}

export const evidencePreviewRubric: readonly SavedCriterion[] = [
  ['101', 'Explain the core idea', 'Connect the stated condition to the conclusion. This development example has citations at 0:04 and 0:12.'],
  ['102', 'Address an additional example', 'Check for a distinct additional example. This criterion deliberately has no cited evidence.'],
  ['103', 'Explain a concrete example', 'Use a specific example to make the reasoning observable. The accepted fixture citation starts at 0:09.'],
  ['104', 'Check unsupported references', 'References without accepted backend validation must not move the video. This fixture is unsupported.'],
].map(([criterion_id, name, description], index) => ({ criterion_id, position: index + 1, name, description,
  max_points: '5.00', levels: [
    { level_id: String(501 + index * 2), label: 'Clear', points: '5.00', description: 'The explanation makes the required reasoning clear.' },
    { level_id: String(502 + index * 2), label: 'Not demonstrated', points: '0.00', description: 'The required reasoning is not demonstrated.' },
  ],
}))

/** Normalized UI contract only: this is not a proposed HTTP response. */
export function evidencePreviewSnapshot(submissionId: string, changed = false): SubmissionCriterionEvidence {
  const base = baseId(submissionId)
  return { submissionId, criteria: [
    { criterionId: '101', suggestionStatus: 'supported', citations: changed
      ? [{ segmentId: String(base + 14), validation: 'accepted' }]
      : [{ segmentId: String(base + 12), validation: 'accepted' }, { segmentId: String(base + 4), validation: 'accepted' },
        { segmentId: String(base + 4), validation: 'accepted' }] },
    { criterionId: '102', suggestionStatus: 'supported', citations: [] },
    { criterionId: '103', suggestionStatus: 'supported', citations: [{ segmentId: String(base + 9), validation: 'accepted' },
      { segmentId: String(base + 18), validation: 'rejected' }] },
    { criterionId: '104', suggestionStatus: 'unsupported', citations: [{ segmentId: String(base + 2), validation: 'accepted' },
      { segmentId: '999999', validation: 'rejected' }] },
  ] }
}
