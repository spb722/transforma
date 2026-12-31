// Lets non-component modules (sheet flows) navigate. App registers the router's navigate.
let _nav = () => {}
export const setNav = fn => { _nav = fn }
export const nav = (to, options) => _nav(to, options)

// The pages of this visit, by their number in the browser's history.
const trail = []
export const visited = path => { trail.length = window.history.state?.idx ?? 0; trail.push(path) }
// Goes back to a page that is behind this one, over any pages in between. Without one it opens the page.
export const backTo = path => {
  const here = trail.length - 1, at = trail.lastIndexOf(path)
  nav(at < 0 ? path : at - here)
}
