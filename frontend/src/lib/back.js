import { useUI } from '../store/useUI.js'

// Back and Forward close what is open first, and the page stays. The browser has already moved when it tells us, so it is
// sent back, and only then does the sheet close: the page cannot scroll until then, and so keeps its place.
// This stands in front of the router, which never hears of it. The router has room for a single blocker, and that one
// belongs to leave-guard.js.
export function closeFirst(makeRouter, win = window) {
  const { history } = win, page = win.document.documentElement, go = history.go.bind(history)
  let place = 0, byApp = false, returning = false, timer
  // The page that is only passed over keeps its place as well. The browser puts that place back, and writes it down again on
  // leaving. With something open the page behind is too short for that, so it is long enough until the browser has returned.
  const pass = on => { clearTimeout(timer); returning = on; page.style.minHeight = on ? '1000000px' : '' }
  // Chromium puts the place back when the page is next measured after the event, so that comes first.
  const goBack = () => { page.getBoundingClientRect(); const away = place - history.state.idx; if (away) { go(away); timer = setTimeout(giveUp, 1000) } }
  // A page that opened in the very moment of the Back can leave nothing to return to. The shown page then takes this place.
  const giveUp = () => { router.navigate(shown, { replace: true, state: shown.state }); useUI.getState().closeTop() }
  history.go = by => { byApp = true; go(by) }          // the app goes back itself, like nav(-1): nothing is held back then
  win.addEventListener('popstate', event => {
    // The router numbers the pages in the history. A page opened from outside, by a tapped message or a typed address,
    // has no number, and going back to it could then not be held back. It gets one here, before the router looks.
    const isNew = !history.state, asked = byApp
    byApp = false
    if (isNew) history.replaceState({ idx: place + 1 }, '')
    const away = place - history.state.idx
    if (away && !isNew && !asked && useUI.getState().sheets.length) { event.stopImmediatePropagation(); pass(true); timer = setTimeout(goBack) }
    // After the browser has put its own scroll place back, which it does behind this event.
    else if (!away && returning) { event.stopImmediatePropagation(); pass(false); setTimeout(useUI.getState().closeTop) }
  }, true)
  const router = makeRouter()
  // Only a page that is really shown counts: the router also reports a Back that it holds back.
  let shown = null
  const follow = ({ location }) => { if (location !== shown) { shown = location; place = history.state?.idx ?? place; pass(false) } }
  follow(router.state); router.subscribe(follow)
  return router
}
