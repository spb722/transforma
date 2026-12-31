import { useUI } from '../store/useUI.js'

// Back and Forward close what is open first, and the page stays. The browser has already moved when it tells us, so it is
// sent back, and only then does the sheet close: the page cannot scroll until then, and so keeps its place.
// This stands in front of the router, which never hears of it. The router has room for a single blocker, and that one
// belongs to leave-guard.js.
export function closeFirst(makeRouter, win = window) {
  const { history } = win, go = history.go.bind(history)
  let place = 0, byApp = false, returning = false
  history.go = by => { byApp = true; go(by) }          // the app goes back itself, like nav(-1): nothing is held back then
  win.addEventListener('popstate', event => {
    // The router numbers the pages in the history. A page opened from outside, by a tapped message or a typed address,
    // has no number, and going back to it could then not be held back. It gets one here, before the router looks.
    const isNew = !history.state, asked = byApp
    byApp = false
    if (isNew) history.replaceState({ idx: place + 1 }, '')
    const away = place - history.state.idx
    if (away && !isNew && !asked && useUI.getState().sheets.length) { event.stopImmediatePropagation(); returning = true; go(away) }
    // After the browser has put its own scroll place back, which it does behind this event.
    else if (!away && returning) { event.stopImmediatePropagation(); returning = false; setTimeout(useUI.getState().closeTop) }
  }, true)
  const router = makeRouter()
  // Only a page that is really shown counts: the router also reports a Back that it holds back.
  let shown = null
  const follow = ({ location }) => { if (location !== shown) { shown = location; place = history.state?.idx ?? place; returning = false } }
  follow(router.state); router.subscribe(follow)
  return router
}
