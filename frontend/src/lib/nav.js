// Lets non-component modules (sheet flows) navigate. App registers the router's navigate.
let _nav = () => {}
export const setNav = fn => { _nav = fn }
export const nav = (to, options) => _nav(to, options)

// The pages of this visit, by their number in the browser's history.
const trail = []
export const visited = path => { trail.length = window.history.state?.idx ?? 0; trail.push(path) }
// The page shown last; for one that is about to appear, the page before it.
export const lastPage = () => trail.at(-1)
// Goes back to a page that is behind this one, over any pages in between. Without one it opens the page.
export const backTo = (path, options) => {
  const at = trail.lastIndexOf(path), here = window.history.state?.idx
  if (at !== here) nav(at < 0 ? path : at - here, options)      // the same after a second tap: already on the way
}
