/* Called while a tap is being answered that puts something else under the finger. The second of two quick taps in
   that place then does nothing, whatever has come up there. A tap somewhere else, on the next set for example, counts. */
export function oneTap() {
  const tap = window.event
  if (tap?.type !== 'click') return            // a clock did it, not a finger
  const again = e => {
    // When it was tapped, not when a busy page gets to it.
    if (e.timeStamp - tap.timeStamp > 500 || Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > 40) return
    e.preventDefault(); e.stopImmediatePropagation()
  }
  const all = ['mousedown', 'click']           // the first one alone would open the keyboard
  all.forEach(type => window.addEventListener(type, again, true))
  setTimeout(() => all.forEach(type => window.removeEventListener(type, again, true)), 1500)
}
