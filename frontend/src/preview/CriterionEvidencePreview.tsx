import { useEffect, useMemo, useRef, useState } from 'react'
import { MemoryRouter } from 'react-router'
import AppShell from '../components/AppShell'
import GradingWorkspace from '../components/GradingWorkspace'
import { useGradingWorkspace } from '../hooks/useGradingWorkspace'
import type { CriterionEvidenceApi } from '../lib/criterionEvidence'
import type { SubmissionTranscriptApi } from '../lib/submissionTranscriptApi'
import type { SubmissionWorkspaceApi } from '../lib/submissionWorkspaceApi'
import type { SubmissionWorkApi } from '../lib/submissionWorkApi'
import fixtureA from '../assets/submission-review/demo-response-a.mp4'
import fixtureB from '../assets/submission-review/demo-response-b.mp4'
import { evidencePreviewCompletedAt, evidencePreviewRubric, evidencePreviewSnapshot, evidencePreviewTranscript } from './criterionEvidenceFixtures'
import './CriterionEvidencePreview.css'

function FixtureActions({ onChange }: { onChange: () => void }) {
  const workspace = useGradingWorkspace()
  return <div className="criterion-evidence-preview__fixture-actions" aria-label="Development citation controls">
    <button type="button" onClick={() => workspace.refreshCriterionEvidence()}>Refresh evidence</button>
    <button type="button" onClick={() => { onChange(); workspace.refreshCriterionEvidence() }}>Change citation fixture and refresh</button>
    <p>Refreshing updates highlights without jumping. Activate a criterion again to navigate to its current first citation.</p>
  </div>
}

/** Only the opt-in review entry imports this fixture-backed workspace. */
export default function CriterionEvidencePreview() {
  const [submissionId, setSubmissionId] = useState('21')
  const [changed, setChanged] = useState(false)
  const revision = useRef(false)
  const urls = useRef(new Set<string>())
  const blobs = useRef(new Map<string, Promise<Blob>>())
  useEffect(() => () => {
    for (const url of urls.current) URL.revokeObjectURL(url)
    urls.current.clear(); blobs.current.clear()
  }, [])
  const workspaceApi = useMemo<SubmissionWorkspaceApi>(() => ({ async load(id, signal) {
    signal?.throwIfAborted()
    return { submissionId: id, examId: '7', examTitle: 'Synthetic evidence review', status: 'ready_for_grading',
      rubric: evidencePreviewRubric, totalPoints: '20.00', myScores: [], aiSuggestions: [] }
  } }), [])
  const transcript = useMemo<SubmissionTranscriptApi>(() => ({ async load(id, signal) {
    signal?.throwIfAborted(); return evidencePreviewTranscript(id)
  }, async swap(id, swapped, signal) {
    signal?.throwIfAborted()
    return { submissionId: id, speakersSwapped: swapped, speakers: evidencePreviewTranscript(id).speakers.map((speaker) => ({
      ...speaker, speaker: swapped ? speaker.speaker === 'student' ? 'examiner' : 'student' : speaker.speaker,
    })) }
  } }), [])
  const reviewApi = useMemo<SubmissionWorkApi & { transcript: SubmissionTranscriptApi }>(() => ({ transcript, async loadWork(id, signal) {
    signal?.throwIfAborted()
    const asset = id === '21' ? fixtureA : fixtureB
    let loading = blobs.current.get(asset)
    if (!loading) {
      loading = fetch(asset).then((response) => { if (!response.ok) throw new Error('Synthetic local media is unavailable'); return response.blob() })
      blobs.current.set(asset, loading)
    }
    const blob = await loading
    signal?.throwIfAborted()
    const url = URL.createObjectURL(blob); urls.current.add(url)
    return { playback: { submissionId: id, examId: '7', studentName: id === '21' ? 'Synthetic Student A' : 'Synthetic Student B',
      status: 'ready_for_grading', durationMs: null,
      video: { url, expiresAt: new Date(Date.now() + 900000).toISOString(), mimeType: 'video/mp4' } },
    report: null, uploadedAt: evidencePreviewCompletedAt }
  } }), [transcript])
  const evidenceApi = useMemo<CriterionEvidenceApi>(() => ({ kind: 'development-fixture', async load(id, signal) {
    signal?.throwIfAborted(); return evidencePreviewSnapshot(id, revision.current)
  } }), [])
  const changeFixture = () => { revision.current = !revision.current; setChanged(revision.current) }
  const nextSubmission = () => { revision.current = false; setChanged(false); setSubmissionId((id) => id === '21' ? '22' : '21') }
  return <MemoryRouter><AppShell navigation={<ul className="flex flex-col gap-2 text-sm"><li>Exams</li><li className="rounded-md bg-sky-100 px-1 py-3 text-sky-800 md:px-3">Evidence review</li></ul>}
    account={<span className="text-xs text-slate-500">Synthetic grader · development demo</span>}>
    <div className="criterion-evidence-preview">
      <p className="criterion-evidence-preview__eyebrow">Task 11.7 · Jump to Evidence</p>
      <h1>Criterion evidence navigation</h1>
      <p className="criterion-evidence-preview__notice">Development citation fixtures — production citation API is not connected. Video playback and workspace controls are real; rubric, transcript, citations and viewing links are local samples. No student records or grading writes.</p>
      <div className="criterion-evidence-preview__instructions">
        <p>Select <strong>criterion 1</strong> to highlight both citations and jump to 0:04. Select <strong>criterion 2</strong> for a no-evidence message without moving the video.</p>
        <button type="button" onClick={nextSubmission}>Next submission</button>
        <span role="status">{submissionId === '21' ? 'Synthetic Student A' : 'Synthetic Student B'} · {changed ? 'changed citation fixture' : 'original citation fixture'}</span>
      </div>
      <GradingWorkspace submissionId={submissionId} workspaceApi={workspaceApi} reviewApi={reviewApi} evidenceApi={evidenceApi}>
        <FixtureActions onChange={changeFixture} />
      </GradingWorkspace>
    </div>
  </AppShell></MemoryRouter>
}
