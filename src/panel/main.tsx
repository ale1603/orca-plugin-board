import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app'
import './base.css'
import './board.css'
import './edit.css'
import './import.css'
// After edit.css: its fields are `.field`s drawn differently.
import './drawer.css'
import './rules.css'
import './states.css'
import './ui/ui.css'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
