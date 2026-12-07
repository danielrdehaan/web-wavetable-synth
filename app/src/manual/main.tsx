import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ManualApp } from './ManualApp'

createRoot(document.getElementById('root')!).render(<StrictMode><ManualApp /></StrictMode>)
