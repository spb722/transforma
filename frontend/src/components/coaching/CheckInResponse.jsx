import { useState } from 'react'
import { coachingMutation } from '../../lib/coaching/api.js'
import { saveProblem } from '../../lib/coaching/check-in-form.js'
import { niceTime } from '../../lib/coaching/words.js'
import { Button, ConflictBanner } from '../ui.jsx'

// The typed reply lives in the page (`reply` is its draft), so one leave question covers it.
export default function CheckInResponse({ checkIn, reply, onSaved }) {
  const [status, setStatus] = useState(''), [saving, setSaving] = useState(false)
  if (!checkIn) return <p className="coaching-muted">The client has not submitted a check-in yet.</p>

  const save = async () => {
    const text = reply.value
    if (!text.trim()) { setStatus('Write a reply first.'); return }
    setSaving(true); setStatus('Saving…')
    try {
      await coachingMutation('/check-ins/response', {
        checkInId: checkIn.id, expectedVersion: checkIn.response?.version || 0, reviewedCheckInVersion: checkIn.version, text
      }, { method: 'PUT' })
      reply.sent(text)
      setStatus('Saved')
      await onSaved?.()
    } catch (error) {
      setStatus(saveProblem(error))
      // Shows what changed next to the typed reply.
      if (error.status === 409) await onSaved?.()
    } finally { setSaving(false) }
  }

  return <div className="coaching-form">
    <label><span>Response to this report</span><textarea rows="5" value={reply.value} onChange={event => reply.edit(event.target.value)} placeholder="A short review and next step" /></label>
    {checkIn.response && <p className="coaching-muted">Previous response updated {niceTime(checkIn.response.updatedAt)}</p>}
    {reply.outdated && <ConflictBanner className="coaching-draft-notice" message="This check-in changed while you were writing. Read it again before you save your response." reloadLabel="Drop my text" onReload={reply.takeSaved} />}
    <div className="coaching-actions"><Button variant="primary" disabled={saving} onClick={save}>Save response</Button><span role="status">{reply.dirty && status === 'Saved' ? '' : status}</span></div>
  </div>
}
