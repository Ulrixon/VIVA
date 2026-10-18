import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import StudentExamsPreview from './StudentExamsPreview'
import '../index.css'

const root = document.getElementById('root')
if (!root) throw new Error('Student exams preview root not found.')
createRoot(root).render(<StrictMode><StudentExamsPreview /></StrictMode>)
