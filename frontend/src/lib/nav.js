// Lets non-component modules (sheet flows) navigate. App registers the router's navigate.
let _nav = () => {}
export const setNav = fn => { _nav = fn }
export const nav = (to, options) => _nav(to, options)

// The pages of this visit, by their number in the browser's history.
const trail = []
export const visited = path => { trail.length = window.history.state?.idx ?? 0; trail.push(path) }
// The page shown last; for one that is about to appear, the page before it.
export const lastPage = () => trail.at(-1)
let went = -Infinity
// Goes back to a page that is behind this one, over any pages in between. Without one it opens the page. After a reload nobody knows
// what is behind; `opener` says that this page is only ever opened from that one, so it is the one before.
export const backTo = (path, { opener, ...options } = {}) => {
  const at = trail.lastIndexOf(path), here = window.history.state?.idx, now = performance.now()
  // A second tap: the browser is there already, or has not moved yet. Only for a moment, they may be asked and stay.
  if (at === here || now - went < 400) return
  went = now
  nav(at >= 0 ? at - here : opener && here > 0 ? -1 : path, options)
}

// Somebody new looks at the questions and the plans before there is a guest or a profile. For this tab, so that a reload stays there.
let looking = false
const LOOKING = 'transforma_looking'
export const lookAround = (on = true) => { looking = on; try { if (on) sessionStorage.setItem(LOOKING, '1'); else sessionStorage.removeItem(LOOKING) } catch { /* this page remembers it */ } }
export const looksAround = () => { try { return looking || sessionStorage.getItem(LOOKING) !== null } catch { return looking } }
