import { useEffect, useLayoutEffect, useRef } from 'react'
import { useUI } from '../store/useUI.js'
import { oneTap } from '../lib/one-tap.js'
import ClosingBanner from './ClosingBanner.jsx'

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
const focusablesIn = el => Array.from(el.querySelectorAll(FOCUSABLE)).filter(x => x.getClientRects().length > 0)

// A closed sheet is gone for the app at once. What it looked like is put back where it was, out of reach, and leaves the way it came.
function leave(box) {
  const parent = box.parentNode, below = box.previousSibling, [back, panel] = box.children, scrolled = panel.scrollTop
  const { opacity } = getComputedStyle(back), from = getComputedStyle(panel), start = { transform: from.transform, opacity: from.opacity }
  queueMicrotask(() => {
    if (box.isConnected) return                        // StrictMode only tries the closing
    box.inert = true; box.ariaHidden = 'true'; panel.removeAttribute('role'); panel.removeAttribute('aria-modal')
    if (below?.parentNode === parent) below.after(box); else parent.prepend(box)
    panel.scrollTop = scrolled
    const move = { duration: 200, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' }
    panel.animate([start, panel.className === 'center' ? { transform: 'translate(-50%,-50%) scale(.94)', opacity: 0 } : { transform: 'translateY(100%)' }], move)
    back.animate([{ opacity }, { opacity: 0 }], move).onfinish = () => box.remove()
  })
}

// One bottom sheet with swipe-to-dismiss, or a centered dialog, or a whole page over the page.
function Sheet({ sheet, isTop }) {
  const { closeSheet } = useUI()
  const ref = useRef(null)
  const box = useRef(null)
  const drag = useRef({ startY: null, delta: 0 })

  useLayoutEffect(() => { oneTap(); return () => {
    oneTap()
    if (sheet.kind !== 'page' && !useUI.getState().atOnce && !matchMedia('(prefers-reduced-motion: reduce)').matches) leave(box.current)
  } }, [])

  // FR-020/T083: move focus into the dialog, trap Tab/Shift+Tab inside it while it's the
  // topmost sheet, and hand focus back to whatever triggered it once it closes — a sheet
  // opened from inside another sheet restores to that sheet's own last-focused control, not
  // all the way back to the page.
  const restoreTo = useRef(null)
  useEffect(() => {
    restoreTo.current = document.activeElement
    return () => {
      const el = restoreTo.current
      if (el && document.contains(el) && typeof el.focus === 'function') el.focus()
    }
  }, [])
  useEffect(() => {
    if (!isTop) return
    const el = ref.current
    if (!el) return
    const items = focusablesIn(el)
    // Not a text field in a dialog: that would scroll past its title and open the phone keyboard. A locked sheet is read from its top.
    ;((sheet.kind === 'center' && items[0]?.matches('textarea, input')) || (sheet.kind !== 'center' && sheet.locked) ? el : items[0] || el).focus()
    const onKeyDown = e => {
      if (e.key === 'Escape') { if (!sheet.locked) closeSheet(sheet.id); return }
      if (e.key !== 'Tab') return
      const cur = focusablesIn(el)
      if (!cur.length) { e.preventDefault(); return }
      const first = cur[0], last = cur[cur.length - 1]
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    el.addEventListener('keydown', onKeyDown)
    return () => el.removeEventListener('keydown', onKeyDown)
  }, [isTop])

  const onTouchStart = e => {
    const el = ref.current
    // a gesture that begins on a slider (or opted-out control) belongs to that control,
    // not to the sheet's swipe-to-dismiss — so it keeps working while you drag.
    // A locked sheet does not follow the finger either, and shows no handle.
    if (sheet.locked || e.target.closest?.('input[type=range], [data-nodrag]')) {
      drag.current = { startY: null, delta: 0 }
      return
    }
    drag.current = { startY: el.scrollTop <= 0 ? e.touches[0].clientY : null, delta: 0 }
  }
  const onTouchMove = e => {
    const el = ref.current, d = drag.current
    if (d.startY === null) return
    d.delta = e.touches[0].clientY - d.startY
    if (d.delta > 0 && el.scrollTop <= 0) {
      e.preventDefault()
      el.style.transition = 'none'
      el.style.transform = `translateY(${d.delta}px)`
    } else d.delta = 0
  }
  const onTouchEnd = () => {
    const el = ref.current, d = drag.current
    if (d.startY === null) return
    el.style.transition = 'transform .2s'
    if (d.delta > 90 && !sheet.locked) { el.style.transform = 'translateY(110%)'; setTimeout(() => closeSheet(sheet.id), 180) }
    else el.style.transform = ''
    d.startY = null
  }

  // non-passive touchmove so preventDefault works (only fires for bottom sheets — centered
  // dialogs never get a touchstart to seed drag.current.startY)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => el.removeEventListener('touchmove', onTouchMove)
  }, [])

  const close = () => closeSheet(sheet.id)
  const beside = () => { if (!sheet.locked) close() }
  if (sheet.kind === 'center') {
    return (
      <div ref={box}>
        <div className="mback" onClick={beside} />
        <div className="center" ref={ref} role="dialog" aria-modal="true" tabIndex={-1}>{sheet.render(close)}</div>
      </div>
    )
  }
  if (sheet.kind === 'page') return <div ref={box}><div className="page" ref={ref} role="dialog" aria-modal="true" tabIndex={-1}><div className="page-in">{isTop && <ClosingBanner />}{sheet.render(close)}</div></div></div>
  return (
    <div ref={box}>
      <div className="mback" onClick={beside} />
      <div className="sheet" ref={ref} role="dialog" aria-modal="true" tabIndex={-1} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="grab" style={{ visibility: sheet.locked ? 'hidden' : undefined }} />
        {isTop && <ClosingBanner />}
        {sheet.render(close)}
      </div>
    </div>
  )
}

export default function Modals() {
  const sheets = useUI(s => s.sheets)

  // lock the page behind any open sheet (iOS-safe)
  useEffect(() => {
    if (!sheets.length) return
    const y = window.scrollY || 0
    const b = document.body.style
    b.position = 'fixed'; b.top = -y + 'px'; b.left = '0'; b.right = '0'; b.width = '100%'
    return () => {
      b.position = b.top = b.left = b.right = b.width = ''
      window.scrollTo(0, y)
    }
  }, [sheets.length > 0])

  return (
    <div id="modal-root">
      {sheets.map((s, i) => <Sheet key={s.id} sheet={s} isTop={i === sheets.length - 1} />)}
    </div>
  )
}
