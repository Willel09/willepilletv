import './polyfills'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './index.css'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installProblemLog, logProblem } from './lib/problems'
import { loadWebapis } from './player/avplay'

installProblemLog()
// Samsung TVs: the TV's own player (see player/avplay.ts) needs the TV runtime's webapis.js
if (typeof (window as { tizen?: unknown }).tizen !== 'undefined')
  void loadWebapis().then((ok) => ok || logProblem("The TV's own player (webapis.js) is not available in this install, so 4K and big files use the built-in player. Installing the latest Lumen.wgt fixes that.", 'tv'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
)
