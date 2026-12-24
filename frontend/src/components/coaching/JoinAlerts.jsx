import { useState } from 'react'
import { enablePush, pushPermission } from '../../lib/push.js'
import { useUI } from '../../store/useUI.js'
import { Button } from '../ui.jsx'

// Shown until this phone or browser has answered. Settings can turn alerts on or off later.
export default function JoinAlerts() {
  const [asking, setAsking] = useState(() => pushPermission() === 'default')
  const [busy, setBusy] = useState(false)
  if (!asking) return null
  const turnOn = async () => {
    setBusy(true)
    try { await enablePush(); useUI.getState().toast('Alerts are on') }
    catch (error) { useUI.getState().toast(error.message) }
    setBusy(false)
    setAsking(pushPermission() === 'default')
  }
  return <div className="coaching-banner"><div><strong>Know when a client joins</strong><p>Get an alert on this device, even when the app is closed.</p></div><div className="coaching-actions"><Button variant="primary" icon="bell" disabled={busy} onClick={turnOn}>Turn on alerts</Button></div></div>
}
