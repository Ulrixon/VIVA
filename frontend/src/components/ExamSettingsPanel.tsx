import { useId } from 'react'
import {
  dueDateError,
  graderSelectionError,
  localTimeZoneLabel,
  toggleGraderSelection,
} from '../lib/examSettings'
import type { ExamSettingsSnapshot, ExamSettingsValue, GraderOption } from '../lib/examSettings'
import './ExamSettingsPanel.css'

export interface ExamSettingsPanelProps {
  value: ExamSettingsValue
  onChange: (next: ExamSettingsValue) => void
  /** Refresh only after the Builder's shared save succeeds. Null means a new, unsaved exam. */
  savedValue: ExamSettingsSnapshot | null
  graderOptions: readonly GraderOption[]
  graderStatus: 'loading' | 'ready' | 'error'
  onSave: () => void
  saving: boolean
  dirty: boolean
  error?: string | null
  disabled?: boolean
}

/** Controlled fields inside the Builder's shared form; this component never saves independently. */
export default function ExamSettingsPanel({
  value,
  onChange,
  savedValue,
  graderOptions,
  graderStatus,
  onSave,
  saving,
  dirty,
  error = null,
  disabled = false,
}: ExamSettingsPanelProps) {
  const id = useId()
  const dateError = dueDateError(value.dueAtLocal, savedValue?.dueAt ?? null)
  const selectedError = graderStatus === 'ready' ? graderSelectionError(value.graderIds, graderOptions) : null
  const locked = disabled || saving
  const optionsById = new Map(graderOptions.map((option) => [option.id.toLowerCase(), option]))
  const unavailable = value.graderIds.filter((graderId) => !optionsById.has(graderId.toLowerCase()))
  const selectedLabels = value.graderIds.map((graderId) => optionsById.get(graderId.toLowerCase())?.label ?? 'Unavailable grader')
  const selectedText = selectedLabels.length ? selectedLabels.join(', ') : 'Select graders'
  const persistedPublished = savedValue?.isPublished ?? false
  const publicationChanged = value.isPublished !== persistedPublished
  const gradersDisabled = locked || graderStatus !== 'ready' || (graderOptions.length === 0 && unavailable.length === 0)
  const saveDisabled = locked || !dirty || graderStatus !== 'ready' || !!dateError || !!selectedError

  return (
    <section className="exam-settings-panel" aria-labelledby={`${id}-heading`} data-node-id="10:149">
      <h2 id={`${id}-heading`} className="exam-settings-panel__heading">Exam Settings &amp; Publish</h2>

      <label className="exam-settings-panel__publish" htmlFor={`${id}-publish`}>
        <span>Publish Exam</span>
        <input
          id={`${id}-publish`}
          className="exam-settings-panel__publish-input"
          type="checkbox"
          checked={value.isPublished}
          disabled={locked}
          aria-describedby={`${id}-publication-status`}
          onChange={(event) => onChange({ ...value, isPublished: event.target.checked })}
        />
      </label>

      <span className={`exam-settings-panel__badge${persistedPublished ? ' exam-settings-panel__badge--published' : ''}`}>
        {savedValue === null ? 'Not saved' : persistedPublished ? 'Published' : 'Draft'}
      </span>
      <div id={`${id}-publication-status`} className="exam-settings-panel__help">
        <p>
          {savedValue === null ? 'This exam has not been saved.' : persistedPublished
            ? 'Rostered students can view and take this exam.' : 'Students cannot view or take this exam.'}
        </p>
        {publicationChanged && (
          <p className="exam-settings-panel__pending">
            {value.isPublished ? 'Publishing' : 'Unpublishing'} will take effect after saving.
          </p>
        )}
      </div>

      <div className="exam-settings-panel__field">
        <label htmlFor={`${id}-due`} className="exam-settings-panel__label">Due Date</label>
        <input
          id={`${id}-due`}
          className="exam-settings-panel__input"
          type="datetime-local"
          step="60"
          value={value.dueAtLocal}
          disabled={locked}
          aria-invalid={!!dateError}
          aria-describedby={`${id}-timezone${dateError ? ` ${id}-due-error` : ''}`}
          onChange={(event) => onChange({ ...value, dueAtLocal: event.target.value })}
        />
        <p id={`${id}-timezone`} className="exam-settings-panel__help">Time zone: {localTimeZoneLabel()}. Leave blank for no deadline.</p>
        {dateError && <p id={`${id}-due-error`} role="alert" className="exam-settings-panel__error">{dateError}</p>}
      </div>

      <div className="exam-settings-panel__field" role="group" aria-labelledby={`${id}-graders-label`}>
        <span id={`${id}-graders-label`} className="exam-settings-panel__label">Assigned Graders</span>
        {gradersDisabled ? (
          <button type="button" className="exam-settings-panel__input exam-settings-panel__grader-trigger" disabled>
            {graderStatus === 'loading' ? 'Loading graders…' : selectedLabels.length ? selectedText : graderStatus === 'error' ? 'Graders unavailable' : 'No eligible graders'}
          </button>
        ) : (
          <details className="exam-settings-panel__grader-picker">
            <summary
              className="exam-settings-panel__input exam-settings-panel__grader-trigger"
              aria-label={`Assigned graders: ${selectedText}`}
              title={selectedText}
            >
              {selectedText}
            </summary>
            <div className="exam-settings-panel__grader-options">
              {graderOptions.map((option) => (
                <label key={option.id} className="exam-settings-panel__grader-option">
                  <input
                    type="checkbox"
                    checked={value.graderIds.some((graderId) => graderId.toLowerCase() === option.id.toLowerCase())}
                    onChange={() => onChange({ ...value, graderIds: toggleGraderSelection(value.graderIds, option.id) })}
                  />
                  <span>{option.label}<small>{option.courseRole === 'instructor' ? 'Instructor' : 'Teaching assistant'}</small></span>
                </label>
              ))}
              {unavailable.map((graderId) => (
                <label key={graderId} className="exam-settings-panel__grader-option">
                  <input
                    type="checkbox"
                    checked
                    onChange={() => onChange({ ...value, graderIds: toggleGraderSelection(value.graderIds, graderId) })}
                  />
                  <span>Unavailable grader<small>{graderId} — uncheck to remove</small></span>
                </label>
              ))}
            </div>
          </details>
        )}
        {graderStatus === 'loading' && <p role="status" className="exam-settings-panel__help">Loading eligible course instructors and teaching assistants. Existing assignments are retained.</p>}
        {graderStatus === 'error' && <p role="alert" className="exam-settings-panel__error">Course graders could not be loaded. Existing assignments are retained; reload before saving.</p>}
        {graderStatus === 'ready' && graderOptions.length === 0 && unavailable.length === 0 && (
          <p className="exam-settings-panel__help">There are no eligible graders in this course.</p>
        )}
        {selectedError && <p role="alert" className="exam-settings-panel__error">{selectedError}</p>}
      </div>

      {error && <p role="alert" className="exam-settings-panel__error">{error}</p>}
      <button type="button" className="exam-settings-panel__save" disabled={saveDisabled} onClick={onSave}>
        {saving ? 'Saving…' : 'Update Exam'}
      </button>
      <p role="status" className="exam-settings-panel__help">
        {saving ? 'Saving the exam…' : dirty ? 'Unsaved changes' : 'No unsaved changes'}
      </p>
    </section>
  )
}
