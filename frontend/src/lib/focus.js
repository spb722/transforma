// The button that was used has gone, or is another one now: the keyboard goes on at the first of these that is there.
// Whoever has moved on already stays where they are.
export const keepFocus = (...places) => requestAnimationFrame(() => {
  if (document.activeElement && document.activeElement !== document.body) return
  for (const place of places) { const found = document.querySelector(place); if (found) return found.focus({ preventScroll: true }) }
})
