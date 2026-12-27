import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { useUI } from '../store/useUI.js'
import { confirmSheet } from '../sheets.jsx'
import { useHold } from './hold.js'

// Asks before typed work is thrown away. It sits on the router, so nav links, Back buttons
// and the browser's own Back all go through it. Use it once per screen: the router keeps
// a single blocker.
// It cannot hold back an address typed or pasted into the bar: the browser changes that first.
export function useLeaveGuard(dirty, { title = 'Leave without saving?', message = 'What you typed here will be lost.', confirmText = 'Leave', cancelText = 'Stay here' } = {}) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)

  useHold(dirty)

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let leaving = false
    const sheet = confirmSheet({ title, message, confirmText, cancelText, danger: true, onConfirm: () => { leaving = true; blocker.proceed() } })
    // The dialog can also be dismissed by Escape or the backdrop, and all of those mean "stay".
    // It closes just before onConfirm runs, hence the wait.
    return useUI.subscribe(state => {
      if (state.sheets.some(item => item.id === sheet.id)) return
      queueMicrotask(() => { if (!leaving) { leaving = true; blocker.reset() } })
    })
  }, [blocker.state])

  useEffect(() => {
    if (!dirty) return
    const warn = event => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
}
