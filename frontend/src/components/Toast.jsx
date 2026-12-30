import { useRef } from 'react'
import { useUI } from '../store/useUI.js'

export default function Toast() {
  const msg = useUI(s => s.toastMsg), action = useUI(s => s.toastAction), before = useRef(null)
  // Its buttons go when one is used, so the focus returns to where it was.
  const use = run => {
    useUI.setState({ toastMsg: '', toastAction: null })
    if (before.current?.isConnected) before.current.focus({ preventScroll: true })
    run()
  }
  const comesIn = event => { if (!event.currentTarget.contains(event.relatedTarget)) before.current = event.relatedTarget }
  return <div id="toast" role="status" className={msg ? 'show' + (action ? ' act' : '') : ''} onFocus={comesIn}>
    {action ? <><span>{msg}</span>{[action].flat().map(({ label, run }) => <button key={label} type="button" onClick={() => use(run)}>{label}</button>)}</> : msg}
  </div>
}
