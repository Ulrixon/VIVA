import { applySpeakerMapping, flipSpeaker, TranscriptApiError } from './submissionTranscriptApi'
import type { SubmissionTranscript, SubmissionTranscriptApi } from './submissionTranscriptApi'

/** In-memory storage for the two synthetic review screens. Live routes use the authenticated client. */
export function createMockTranscriptApi(
  source: (id: string, signal?: AbortSignal) => SubmissionTranscript | Promise<SubmissionTranscript>,
): SubmissionTranscriptApi & { clear(): void } {
  const edits = new Map<string, SubmissionTranscript>()
  function current(base: SubmissionTranscript, signal?: AbortSignal) {
    signal?.throwIfAborted()
    return { speakerRevision: 0, ...(edits.get(base.submissionId) ?? base), canCorrectSpeakers: base.canCorrectSpeakers ?? true }
  }
  function requireEditable(transcript: SubmissionTranscript) {
    if (!transcript.canCorrectSpeakers) throw new TranscriptApiError(409, 'locked', 'Speaker labels for this transcript are read-only.')
  }
  return {
    async load(id, signal) { return current(await source(id, signal), signal) },
    clear: () => edits.clear(),
    async correct(id, revision, correction, signal) {
      const savedBefore = current(await source(id, signal), signal)
      requireEditable(savedBefore)
      const role = correction.scope === 'all_student' ? 'student' : correction.speaker
      if (correction.scope === 'segment' && !savedBefore.segments.some(s => s.segmentId === correction.segmentId &&
          (role !== 'unknown' || (s.originalSpeaker ?? s.speaker) === 'unknown'))) {
        throw new TranscriptApiError(422, 'invalid', 'Invalid segment or speaker.')
      }
      const segments = savedBefore.segments.map(row => {
        if (row.speaker === role || (correction.scope === 'segment' && correction.segmentId !== row.segmentId)) return row
        const original = row.originalSpeaker ?? row.speaker
        return { ...row, speaker: role, originalSpeaker: original === role ? undefined : original }
      })
      if (segments.every((row, i) => row === savedBefore.segments[i])) return savedBefore
      if (revision !== savedBefore.speakerRevision) throw new TranscriptApiError(412, 'conflict', 'The speaker labels changed. Reload the transcript.')
      const saved = { ...savedBefore, segments, speakerRevision: revision + 1 }
      edits.set(id, saved)
      return saved
    },
    async swap(id, speakersSwapped, signal) {
      const savedBefore = current(await source(id, signal), signal)
      requireEditable(savedBefore)
      const changed = savedBefore.speakersSwapped !== speakersSwapped
      const speakers = changed ? savedBefore.speakers.map(s => ({ ...s, speaker: flipSpeaker(s.speaker) })) : savedBefore.speakers
      const mapping = { submissionId: id, speakersSwapped, speakers }
      if (changed) edits.set(id, { ...applySpeakerMapping(savedBefore, mapping), speakerRevision: savedBefore.speakerRevision + 1 })
      return mapping
    },
  }
}
