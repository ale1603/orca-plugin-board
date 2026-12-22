import { resolveLang, setLang } from '../shared/i18n'
import { frameLocale } from './orca-bridge'

// Picks the panel's language once, from Orca's: there is no event for a change, so a switch
// shows when the panel is next opened.
export function startLanguage(): void {
  const lang = resolveLang(frameLocale())
  setLang(lang)
  document.documentElement.lang = lang
}
