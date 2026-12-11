import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { Guide } from './components/Guide.tsx'

// The floating app-password helper is the same bundle, opened in its own window with ?guide=1.
const isGuide = new URLSearchParams(window.location.search).has('guide')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isGuide ? <Guide /> : <App />}
  </StrictMode>,
)
