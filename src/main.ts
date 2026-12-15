import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow-condensed/latin-700-italic.css'
import '@fontsource/barlow-condensed/latin-800-italic.css'
import '@fontsource/barlow-condensed/latin-900-italic.css'
import '@fontsource/archivo-black/latin-400.css'
import './style.css'
import './game.css'
import './phone.css'
import { startIntro } from './startup'

if (location.pathname.replace(/\/$/, '') === '/join') void import('./phone')
else {
  startIntro()
  void import('./host')
}
