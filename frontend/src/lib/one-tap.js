/* One rule for the second of two quick taps: once something has come up under the finger it does nothing, whatever lies there
   now. A tap somewhere else, on the next set for example, counts, and a key always does: it goes where the focus is.
   `oneTap` is called where things come up (a window, a page, the rest bar, the next set), not at each button. */
let last, place
const hear = e => {
  if (!e.detail) return                        // a key, not a finger
  // The time is when it was tapped, not when a busy page gets to it.
  if (place && e.timeStamp - place.timeStamp < 400 && Math.hypot(e.clientX - place.clientX, e.clientY - place.clientY) < 40) { e.preventDefault(); e.stopImmediatePropagation() }
  else if (e.type === 'click') last = e
}
if (globalThis.window) for (const type of ['mousedown', 'click']) window.addEventListener(type, hear, true)   // the first one alone would open the keyboard
export const oneTap = () => { place = last }
