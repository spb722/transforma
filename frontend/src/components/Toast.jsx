import { useRef } from 'react'
import { useUI } from '../store/useUI.js'

export default function Toast() {
  const msg = useUI(s => s.toastMsg), action = useUI(s => s.toastAction), before = useRef(null)
  // Its button goes when it is used, so the focus returns to where it was.
  const run = () => {
    useUI.setState({ toastMsg: '', toastAction: null })
    if (before.current?.isConnected) before.current.focus({ preventScroll: true })
    action.run()
  }
  return <div id="toast" role="status" className={msg ? 'show' + (action ? ' act' : '') : ''} onFocus={event => { before.current = event.relatedTarget }}>
    {action ? <><span>{msg}</span><button type="button" onClick={run}>{action.label}</button></> : msg}
  </div>
}
