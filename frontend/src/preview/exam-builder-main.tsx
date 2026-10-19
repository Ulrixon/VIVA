import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import ExamBuilderPreview from './ExamBuilderPreview'
import '../index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Exam Builder preview root not found.')
createRoot(root).render(<StrictMode><ExamBuilderPreview /></StrictMode>)
