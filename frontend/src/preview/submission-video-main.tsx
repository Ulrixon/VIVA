import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import SubmissionVideoPreview from './SubmissionVideoPreview'
import CriterionEvidencePreview from './CriterionEvidencePreview'
import '../index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Submission video preview root not found.')
createRoot(root).render(<StrictMode>{window.location.hash === '#evidence' ? <CriterionEvidencePreview /> : <SubmissionVideoPreview />}</StrictMode>)
