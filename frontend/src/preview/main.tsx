import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import ExamSettingsPreview from './ExamSettingsPreview'
import '../index.css'

const element = document.getElementById('root')
if (!element) throw new Error('The exam settings preview root was not found.')
createRoot(element).render(<StrictMode><ExamSettingsPreview /></StrictMode>)
