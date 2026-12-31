import { useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { confirmSheet } from '../sheets.jsx'
import { useHold } from './hold.js'

// Asks before typed work is thrown away. It sits on the router, so nav links, Back buttons, the browser's
// own Back, tapped messages and typed addresses all go through it. Use it once per screen: the router
// keeps a single blocker.
// `keep` ({ title, confirmText, cancelText, onKeep, anywhere }) is for one changed part of a screen that has its own ?address:
// going back from it asks whether to keep the change. With `anywhere` also on the way to another screen.
export function useLeaveGuard(dirty, { title = 'Leave without saving?', message = 'What you typed here will be lost.', confirmText = 'Leave', cancelText = 'Stay here' } = {}, keep = null) {
  const asked = useRef(null)
  const blocker = useBlocker(({ currentLocation: here, nextLocation: next }) => {
    const away = here.pathname !== next.pathname
    asked.current = keep && (away ? keep.anywhere : here.search !== next.search) ? keep : null
    return !!asked.current || (dirty && away)
  })

  useHold(dirty)

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let leaving = false
    const leave = () => { leaving = true; blocker.proceed() }, part = asked.current
    const sheet = confirmSheet(part ? { ...part, onConfirm: () => { leaving = true; blocker.reset(); part.onKeep() }, onCancel: leave }
      : { title, message, confirmText, cancelText, danger: true, onConfirm: leave })
    // The dialog can also be dismissed by Escape or the backdrop, and all of those mean "stay".
    // It closes just before onConfirm or onCancel runs, hence the wait.
    const stop = useUI.subscribe(state => {
      if (state.sheets.some(item => item.id === sheet.id)) return
      queueMicrotask(() => { if (!leaving) { leaving = true; blocker.reset() } })
    })
    return () => { stop(); sheet.close() }       // another page opened meanwhile asks anew, never twice at a time
  }, [blocker.state, blocker.location])          // the place too: two in a row can look like one

  useEffect(() => {
    if (!dirty) return
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}
