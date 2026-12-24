import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initializeOffline } from './services/offline'
import './premium-glass.css'
import './editorial-heading-overrides.css'
import './workspace-ui.css'

void initializeOffline()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
