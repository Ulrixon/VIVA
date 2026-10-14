import { useEffect, useRef, useState } from 'react'
import ExamSettingsPanel from '../components/ExamSettingsPanel'
import type { ExamSettingsPayload } from '../lib/examSettings'
import {
  createPreviewScenario,
  previewGraderConfiguration,
  previewHasChanges,
  resolveMockSave,
} from './examSettingsPreviewState'
import type { PreviewGraderMode, PreviewScenario } from './examSettingsPreviewState'
import './ExamSettingsPreview.css'

export default function ExamSettingsPreview() {
  const [scenario, setScenario] = useState<PreviewScenario>('draft')
  const [state, setState] = useState(() => createPreviewScenario('draft'))
  const [graderMode, setGraderMode] = useState<PreviewGraderMode>('ready')
  const [failSave, setFailSave] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [lastPayload, setLastPayload] = useState<ExamSettingsPayload | null>(null)
  const pendingSave = useRef<ReturnType<typeof setTimeout> | null>(null)
  const graders = previewGraderConfiguration(graderMode)

  useEffect(() => () => {
    if (pendingSave.current !== null) clearTimeout(pendingSave.current)
  }, [])

  function selectScenario(next: PreviewScenario) {
    setScenario(next)
    setState(createPreviewScenario(next))
    setError(null)
    setMessage(null)
    setLastPayload(null)
  }

  function resetPreview() {
    selectScenario('draft')
    setGraderMode('ready')
    setFailSave(false)
  }

  function mockSave() {
    if (pendingSave.current !== null || graders.status !== 'ready') return
    setSaving(true)
    setError(null)
    setMessage(null)
    pendingSave.current = setTimeout(() => {
      try {
        const result = resolveMockSave(state, graders.options, failSave, new Date().toISOString())
        if (result.ok) {
          setState(result.state)
          setLastPayload(result.payload)
          setMessage('Mock save succeeded in this tab only. No database or API was contacted.')
        } else {
          setError(result.error)
        }
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : 'The preview settings could not be validated.')
      } finally {
        pendingSave.current = null
        setSaving(false)
      }
    }, 500)
  }

  return (
    <main className="exam-settings-preview">
      <header className="exam-settings-preview__header">
        <p className="exam-settings-preview__banner">Component preview · mock data only</p>
        <h1>Exam settings — task 6.7</h1>
        <p>Try the real reusable panel with synthetic course staff and in-memory save outcomes. This is not the Exam Builder, a student view, or hosted acceptance.</p>
      </header>

      <section className="exam-settings-preview__controls" aria-label="Preview scenarios">
        <label>
          <span>Saved exam scenario</span>
          <select value={scenario} disabled={saving} onChange={(event) => selectScenario(event.target.value as PreviewScenario)}>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="new">New, unsaved</option>
          </select>
        </label>
        <label>
          <span>Grader roster state</span>
          <select value={graderMode} disabled={saving} onChange={(event) => {
            setGraderMode(event.target.value as PreviewGraderMode)
            setError(null)
            setMessage(null)
          }}>
            <option value="ready">Ready — three eligible mock graders</option>
            <option value="loading">Loading</option>
            <option value="error">Load failed</option>
            <option value="empty">No eligible graders — keeps selections</option>
            <option value="unavailable">Preview Instructor unavailable</option>
          </select>
        </label>
        <label className="exam-settings-preview__failure">
          <input type="checkbox" checked={failSave} disabled={saving} onChange={(event) => setFailSave(event.target.checked)} />
          <span>Simulate save failure</span>
        </label>
        <button type="button" disabled={saving} onClick={resetPreview}>Reset preview</button>
      </section>

      <div className="exam-settings-preview__layout">
        <div className="exam-settings-preview__component">
          <ExamSettingsPanel
            key={scenario}
            value={state.value}
            savedValue={state.saved}
            onChange={(value) => {
              setState((current) => ({ ...current, value }))
              setError(null)
              setMessage(null)
            }}
            graderOptions={graders.options}
            graderStatus={graders.status}
            onSave={mockSave}
            saving={saving}
            dirty={previewHasChanges(state)}
            error={error}
          />
          {message && <p role="status" className="exam-settings-preview__success">{message}</p>}
        </div>

        <aside className="exam-settings-preview__notes" aria-label="Preview explanation">
          <section>
            <h2>What to try</h2>
            <ul>
              <li>Change the deadline, publish toggle, or assigned graders, then use Update Exam.</li>
              <li>The saved badge changes only after a successful mock save. A failed save retains your edits.</li>
              <li>Loading, failed, empty, and unavailable roster states do not silently clear assignments.</li>
              <li>Reloading the browser resets everything. There is no login, API call, Supabase/R2 access, or browser-storage persistence.</li>
            </ul>
          </section>

          <section>
            <h2>Figma fidelity</h2>
            <p>Functional adaptation, not pixel-perfect. The panel follows the Figma card width, spacing, colors, and typography specification. Accessible native date/selection controls, the editable publish checkbox, time-zone guidance, and failure states add necessary behavior.</p>
            <p>Inter falls back to the system sans-serif; no font is downloaded. Question count, Additional Settings, and Preview as Student are outside task 6.7 and intentionally omitted.</p>
            <a href="https://www.figma.com/design/VhO818H7Uo0Enp1FOXlbXi?node-id=10-149" target="_blank" rel="noopener noreferrer">Figma settings panel (10:149)</a>
          </section>

          <section>
            <h2>Proposed request payload · last mock success</h2>
            <p>Shown for review only, never sent to the proposed API.</p>
            <p>New, unsaved is a UI-only scenario, not exam creation. The proposed existing-exam update route requires a saved revision.</p>
            <pre>{lastPayload ? JSON.stringify(lastPayload, null, 2) : 'No mock save yet.'}</pre>
            <p>Mock saved revision:</p>
            <code className="exam-settings-preview__revision">{state.saved?.updatedAt ?? 'None — this scenario has not been saved.'}</code>
          </section>
        </aside>
      </div>
    </main>
  )
}
