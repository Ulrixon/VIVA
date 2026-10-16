import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import StudentListUploadPreview from './StudentListUploadPreview'
import '../index.css'

const element = document.getElementById('root')
if (!element) throw new Error('The student list preview root was not found.')
createRoot(element).render(<StrictMode><StudentListUploadPreview /></StrictMode>)
