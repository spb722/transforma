/* Called while a tap is being answered that puts something else under the finger. The second of two quick taps in
   that place then does nothing, whatever has come up there. A tap somewhere else, on the next set for example, counts. */
export function oneTap() {
  const tap = window.event
  if (tap?.type !== 'click' || !tap.detail) return     // a clock or a key did it, not a finger
  const again = e => {
    // A key goes where the focus is. The time is when it was tapped, not when a busy page gets to it.
    if (!e.detail || e.timeStamp - tap.timeStamp > 500 || Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) > 40) return
    e.preventDefault(); e.stopImmediatePropagation()
  }
  const all = ['mousedown', 'click']           // the first one alone would open the keyboard
  all.forEach(type => window.addEventListener(type, again, true))
  setTimeout(() => all.forEach(type => window.removeEventListener(type, again, true)), 1500)
}
