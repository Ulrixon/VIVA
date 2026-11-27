import { useEffect, useId, useRef, useState } from 'react'
import { exportErrorMessage, exportFilename, saveFile } from '../lib/gradeExport'
import type { ExportFormat, GradeExportApi } from '../lib/gradeExport'

const LABELS: Readonly<Record<ExportFormat, string>> = { canvas: 'Export Canvas CSV', comments: 'Export comments CSV' }

/**
 * Task 15.3: download the approved grades (GET /ExportGrades) as CSV files.
 * Shown only for an approved exam; the server still refuses anything else.
 */
export default function GradeExportControls({ examId, api, disabled = false, save = saveFile }: {
  examId: string
  api: GradeExportApi
  disabled?: boolean
  /** Replaced in tests; the default saves through a temporary download link. */
  save?: (file: Blob, filename: string) => void
}) {
  const prefix = useId()
  const [busy, setBusy] = useState<ExportFormat | null>(null)
  const [result, setResult] = useState<{ kind: 'done' | 'error'; text: string } | null>(null)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function download(format: ExportFormat) {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setBusy(format)
    setResult(null)
    try {
      const file = await api.download(examId, format, current.signal)
      if (current.signal.aborted) return
      const filename = exportFilename(examId, format)
      save(file, filename)
      setResult({ kind: 'done', text: `Downloaded ${filename}.` })
    } catch (error) {
      if (!current.signal.aborted) setResult({ kind: 'error', text: exportErrorMessage(error) })
    } finally {
      if (controller.current === current) { controller.current = null; setBusy(null) }
    }
  }

  return <div className="grade-export" role="group" aria-labelledby={`${prefix}-title`}>
    <p id={`${prefix}-title`} className="grade-export__title"><strong>Export to Canvas</strong></p>
    <p className="grade-export__hint">In Canvas, open <strong>Grades → Import</strong> and choose the Canvas CSV. Canvas cannot import
      comments, so final comments are in a separate file.</p>
    <div className="grade-export__actions">
      {(['canvas', 'comments'] as const).map((format) => <button key={format} type="button"
        className={format === 'canvas' ? 'grade-approval__primary' : undefined} disabled={disabled || busy !== null}
        onClick={() => { void download(format) }}>{busy === format ? 'Exporting…' : LABELS[format]}</button>)}
    </div>
    {result && <p className={`grade-approval__${result.kind}`} role={result.kind === 'error' ? 'alert' : 'status'}>{result.text}</p>}
  </div>
}
