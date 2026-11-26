import { createContext, useContext } from 'react'
import type { SavedCriterion } from '../lib/examBuilder'
import type { SubmissionWorkspaceDetail } from '../lib/submissionWorkspaceApi'
import type { TranscriptSegment } from '../lib/submissionTranscriptApi'

/** Shared read/selection/player boundary for 11.6, 11.7 and teammate controls. No grading writes. */
export interface GradingWorkspaceContextValue {
  readonly submissionId: string
  readonly data: SubmissionWorkspaceDetail
  readonly selectedCriterionId: string | null
  readonly selectedCriterion: SavedCriterion | null
  selectCriterion(id: string): void
  getCurrentTime(): number
  seekTo(seconds: number): void
  /** API-validated segments retain backend IDs, mapped roles and millisecond timestamps. */
  readonly transcriptSegments: readonly TranscriptSegment[]
  readonly activeTranscriptSegmentId: string | null
  /** Evidence is independent of the segment currently playing. No persistence is implied. */
  readonly citedTranscriptSegmentIds: readonly string[]
  /** Narrow the accepted current criterion set; unvalidated IDs cannot be added. */
  setCitedTranscriptSegmentIds(ids: readonly string[]): void
  /** Returns false for unknown IDs; uses the existing readiness-aware player. */
  seekToTranscriptSegment(id: string): boolean
  /** Refresh accepted citations without automatically seeking or starting media. */
  refreshCriterionEvidence(): void
}
export const GradingWorkspaceContext = createContext<GradingWorkspaceContextValue | null>(null)
export function useGradingWorkspace(): GradingWorkspaceContextValue {
  const value = useContext(GradingWorkspaceContext)
  if (!value) throw new Error('Grading controls must be inside GradingWorkspace.')
  return value
}
