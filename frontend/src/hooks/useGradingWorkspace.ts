import { createContext, useContext } from 'react'
import type { SavedCriterion } from '../lib/examBuilder'
import type { SubmissionWorkspaceDetail } from '../lib/submissionWorkspaceApi'

/** Shared read/selection/player boundary for 11.6, 11.7 and teammate controls. No grading writes. */
export interface GradingWorkspaceContextValue {
  readonly submissionId: string
  readonly data: SubmissionWorkspaceDetail
  readonly selectedCriterionId: string | null
  readonly selectedCriterion: SavedCriterion | null
  selectCriterion(id: string): void
  getCurrentTime(): number
  seekTo(seconds: number): void
}
export const GradingWorkspaceContext = createContext<GradingWorkspaceContextValue | null>(null)
export function useGradingWorkspace(): GradingWorkspaceContextValue {
  const value = useContext(GradingWorkspaceContext)
  if (!value) throw new Error('Grading controls must be inside GradingWorkspace.')
  return value
}
