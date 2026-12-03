import { useId } from 'react'
import type { ReactNode } from 'react'
import type { SubmissionWorkspaceDetail } from '../lib/submissionWorkspaceApi'
import { displayPoints } from '../lib/gradingScores'
import type { SavedCriterion } from '../lib/examBuilder'
import { isCardClick } from '../lib/cardClick'

interface GradingRubricPanelProps {
  suggestions?: Pick<SubmissionWorkspaceDetail, 'aiSuggestions' | 'suggestionVerdicts'>
  rubric: readonly SavedCriterion[]
  selectedCriterionId: string | null
  onSelect: (criterionId: string) => void
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  /** Task 12.3: score totals and shortcut help under the heading. */
  summary?: ReactNode
  /** Task 12.3: score controls (selected criterion) or the saved score (others), after the levels. */
  renderScore?: (criterion: SavedCriterion, selected: boolean) => ReactNode
  /** Task 11.7: cited-evidence status for the selected criterion. */
  evidence?: ReactNode
}

function points(value: string): string { return value.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1') }

/** Saved rubric definitions stay visible while selection is shared by the workspace. */
export default function GradingRubricPanel({ rubric, selectedCriterionId, onSelect, loading = false,
  error = null, onRetry, summary, renderScore, evidence, suggestions }: GradingRubricPanelProps) {
  const id = useId()
  return <section className="grading-workspace__rubric-panel" aria-labelledby={`${id}-rubric-heading`}>
    <header className="grading-workspace__panel-heading"><div><h2 id={`${id}-rubric-heading`}>{renderScore ? 'Rubric & scoring' : 'Rubric'}</h2>
      <p className="grading-workspace__panel-count">{rubric.length} {rubric.length === 1 ? 'criterion' : 'criteria'}</p></div>
      {onRetry && <button type="button" className="grading-workspace__reload" disabled={loading} onClick={onRetry}>Refresh rubric</button>}
    </header>
    {summary}
    {evidence}
    <div className="grading-workspace__rubric-scroll" role="region" aria-label="Rubric definitions" tabIndex={0} aria-busy={loading || undefined}>
      {loading && <p className="grading-workspace__panel-status" role="status">Loading rubric definitions…</p>}
      {error && <p className="grading-workspace__panel-error" role="alert">{error}</p>}
      {!loading && !error && rubric.length === 0 && <p className="grading-workspace__panel-status">No rubric definitions are available for this exam.</p>}
      {rubric.map((criterion) => {
        const selected = criterion.criterion_id === selectedCriterionId
        const offered = suggestions?.aiSuggestions.find(item => item.criterionId === criterion.criterion_id)
        const verdict = suggestions?.suggestionVerdicts?.find(item => item.criterionId === criterion.criterion_id)
        const levels = <dl className="grading-workspace__levels">
          {criterion.levels.map((level) => <div key={level.level_id} className="grading-workspace__level">
            <dt className="grading-workspace__level-heading"><span>{level.label}</span>
              <span className="grading-workspace__level-points">{points(level.points)} points</span></dt>
            <dd className="grading-workspace__level-definition">{level.description ?? 'No level description provided.'}</dd>
          </div>)}
        </dl>
        return <article key={criterion.criterion_id} className={`grading-workspace__criterion${selected ? ' grading-workspace__criterion--selected' : ''}`}
          aria-labelledby={`${id}-criterion-${criterion.criterion_id}`}
          // A pointer shortcut: the heading button stays the keyboard and screen reader control.
          onClick={(event) => { if (!selected && !loading && isCardClick(event)) onSelect(criterion.criterion_id) }}>
          <h3 className="grading-workspace__criterion-heading"><button type="button" className="grading-workspace__criterion-select"
            id={`${id}-criterion-${criterion.criterion_id}`} aria-pressed={selected} disabled={loading}
            onClick={() => onSelect(criterion.criterion_id)}>
            <span className="sr-only">Select criterion </span>
            <span className="grading-workspace__criterion-number">{criterion.position}</span>
            <span className="grading-workspace__criterion-name">{criterion.name}</span>
            <span className="grading-workspace__criterion-points">{points(criterion.max_points)} points</span>
          </button></h3>
          <p className="grading-workspace__criterion-definition">{criterion.description ?? 'No criterion description provided.'}</p>
          {suggestions && <div className="grading-workspace__suggestion" aria-label="AI suggestion">
            {offered ? <><p>AI suggests <strong>{displayPoints(offered.suggestedPoints)} / {points(criterion.max_points)}</strong></p>
              {offered.rationale && <p>{offered.rationale}</p>}</>
              : verdict ? <><strong className="grading-workspace__verdict">{verdict.status === 'unsupported' ? 'Unsupported' : 'Generation failed'}</strong>
                <p>Suggested score <span aria-label="No suggested score">—</span></p></>
              : <p>No AI suggestion for this criterion yet.</p>}
          </div>}
          {renderScore && criterion.levels.length > 0
            ? <details className="grading-workspace__level-guide"><summary>Rubric level descriptions</summary>{levels}</details>
            : levels}
          {renderScore?.(criterion, selected)}
        </article>
      })}
    </div>
  </section>
}
