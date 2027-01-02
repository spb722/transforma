import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import CheckInResponse from '../../components/coaching/CheckInResponse.jsx'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { coachingApi, coachingMutation } from '../../lib/coaching/api.js'
import { Button, ConflictBanner } from '../../components/ui.jsx'
import { mondayInZone } from '../../lib/coaching/dates.js'
import { checkInForm, saveProblem, useDraft } from '../../lib/coaching/check-in-form.js'
import { followed, loadProblem, niceDay, niceTime, zoneNote } from '../../lib/coaching/words.js'
import { useLeaveGuard } from '../../lib/leave-guard.js'
import { useSeen } from '../../lib/coaching/use-seen.js'
import { keepFocus } from '../../lib/focus.js'
import { confirmSheet } from '../../sheets.jsx'

const CHOICES = [['all', 'All of it'], ['mostly', 'Most of it'], ['some', 'Some of it'], ['none', 'None of it']]
const endOfWeek = monday => {
  const day = new Date(`${monday}T12:00:00Z`)
  day.setUTCDate(day.getUTCDate() + 6)
  return day.toISOString().slice(0, 10)
}

function Response({ response }) {
  return <div className="coaching-response"><strong>Trainer response</strong><p>{response.text}</p><small>{niceTime(response.updatedAt)}</small></div>
}

function Report({ report }) {
  return <div className="coaching-report"><h3>Week of {niceDay(report.weekStart)}</h3><strong>{followed(report.adherence)}</strong><p>{report.notes || 'No notes supplied.'}</p>{report.weightValue != null && <span>{report.weightValue} {report.weightUnit}</span>}{report.response && <Response response={report.response} />}</div>
}

export default function WeeklyCheckIn({ mode }) {
  const { relationshipId } = useParams()
  const userId = useCoachingStore(s => s.userId)
  return <CheckInView key={`${userId}:${relationshipId}:${mode}`} mode={mode} />
}

function CheckInView({ mode }) {
  const { relationshipId } = useParams(), nav = useNavigate(), store = useCoachingStore()
  const loaded = mode === 'trainer' ? store.trainerWorkspace : store.ownViewedWorkspace
  const workspace = loaded?.relationship?.id === relationshipId ? loaded : null
  const load = mode === 'trainer' ? store.loadTrainerWorkspace : store.loadOwnWorkspace
  useSeen(mode === 'client' ? workspace : null, 'reply')
  const [status, setStatus] = useState(''), [fields, setFields] = useState({}), [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState(null), [changing, setChanging] = useState(false)
  const choices = useRef(null)
  const [reports, setReports] = useState([]), [historyError, setHistoryError] = useState('')
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState('')
  const active = useRef(false), loadSequence = useRef(0)
  const userId = store.userId
  const loadWorkspace = useCallback(async () => {
    if (!active.current || useCoachingStore.getState().userId !== userId) return null
    const request = ++loadSequence.current
    const currentRequest = () => active.current && request === loadSequence.current && useCoachingStore.getState().userId === userId
    setLoading(true); setLoadError('')
    try {
      const result = await load(relationshipId)
      if (!currentRequest()) return null
      if (!result) throw new Error('Could not load the check-in. Try again.')
      return result
    } catch (error) {
      if (currentRequest()) setLoadError(loadProblem(error))
      throw error
    } finally { if (currentRequest()) setLoading(false) }
  }, [load, relationshipId, userId])
  const weekStart = mondayInZone(new Date(), workspace?.relationship?.timeZone || 'UTC')
  // A previous week's version cannot create this week's distinct report.
  const known = workspace?.checkIn?.weekStart === weekStart ? workspace.checkIn : null
  // What the server gave back counts until the page has loaded again.
  const current = receipt?.weekStart === weekStart && receipt.version > (known?.version || 0) ? receipt : known
  const report = mode === 'trainer' ? workspace?.checkIn : current
  const archived = workspace?.relationship?.status === 'ended'
  const form = useDraft(workspace ? `${current?.id || 'new'}:${current?.version || 0}` : null, () => checkInForm(current))
  // The report's own version counts too: a reply must not answer words the client has since changed.
  const reply = useDraft(workspace ? `${report?.id || 'none'}:${report?.version || 0}:${report?.response?.version || 0}` : null, () => report?.response?.text || '')
  const writing = !current || form.dirty || changing
  // One question for the whole screen, because the router keeps a single blocker.
  useLeaveGuard(mode === 'trainer' ? reply.dirty : form.dirty && !archived)
  useEffect(() => {
    active.current = true
    loadWorkspace().catch(() => {})
    return () => { active.current = false; loadSequence.current += 1 }
  }, [loadWorkspace])
  useEffect(() => {
    if (mode === 'trainer' || !workspace) return
    const controller = new AbortController()
    coachingApi(`/check-ins?relationshipId=${encodeURIComponent(relationshipId)}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) { setReports(Array.isArray(data) ? data : data?.items || []); setHistoryError('') } })
      .catch(error => { if (!controller.signal.aborted) { setReports([]); setHistoryError(error.message) } })
    return () => controller.abort()
  }, [mode, relationshipId, workspace?.relationship?.id, workspace?.checkIn?.id, workspace?.checkIn?.version])
  const edit = change => {
    form.edit({ ...form.value, ...change })
    if (change.adherence) setFields(({ adherence, ...rest }) => rest)
  }
  const save = async () => {
    if (!workspace || archived) return
    const sent = form.value, here = () => active.current && useCoachingStore.getState().userId === userId
    if (!sent.adherence) {
      setFields({ adherence: 'Choose one of these first' }); setStatus('')
      // The choices can be above the visible part of a phone screen; focus brings them back.
      choices.current?.querySelector('button')?.focus()
      return
    }
    setStatus('Sending…'); setFields({}); setSaving(true)
    try {
      const saved = await coachingMutation('/check-ins', { relationshipId, weekStart, expectedVersion: current?.version || 0, ...sent, weightValue: sent.weightValue === '' ? null : +sent.weightValue }, { method: 'PUT' })
      if (!here()) return
      form.sent(sent); setReceipt(saved); setChanging(false)
      setStatus('')
      keepFocus('.checkin-sent h2')
      await loadWorkspace().catch(() => {})
    } catch (error) {
      if (!here()) return
      setFields(error.fields || {})
      setStatus(saveProblem(error))
      // Saved from another device first: load that version, so the choice below appears.
      if (error.status === 409) await loadWorkspace().catch(() => {})
    } finally { if (active.current) setSaving(false) }
  }
  const showSent = () => { form.takeSaved(); setChanging(false); setFields({}); setStatus(''); keepFocus('.checkin-sent h2') }
  const leaveAsItIs = () => {
    if (!form.dirty) return showSent()
    confirmSheet({ title: 'Throw away your changes?', message: 'The check-in stays as you sent it.', confirmText: 'Throw away', cancelText: 'Go on writing', danger: true, onConfirm: showSent })
  }
  const history = archived ? reports : reports.filter(item => item.weekStart !== weekStart)
  return <CoachingShell mode={mode} title="Weekly check-in" eyebrow={workspace?.client?.name || 'Coaching'} back={() => nav(mode === 'trainer' ? `/studio/clients/${relationshipId}` : `/coaching/${relationshipId}`)}>
    <section className="coaching-panel">
      {loadError && <div className="coaching-error" role="alert"><p>{loadError}</p><div className="coaching-actions"><Button disabled={loading} onClick={() => loadWorkspace().catch(() => {})}>Try again</Button></div></div>}
      {!workspace ? loading && <p role="status">Loading check-in…</p> : mode === 'trainer' ? <>
        <h2>Client report</h2>{report ? <><h3>Week of {niceDay(report.weekStart)}</h3><div className="coaching-report"><strong>{followed(report.adherence)}</strong><p>{report.notes || 'No notes supplied.'}</p>{report.weightValue != null && <span>{report.weightValue} {report.weightUnit}</span>}</div></> : <p>No report this week.</p>}
        <CheckInResponse checkIn={report} reply={reply} onSaved={() => loadWorkspace().catch(() => {})} />
      </> : archived ? <p className="coaching-muted">Archived check-in, read-only.</p> : !writing ? <div className="checkin-sent">
        <h2 tabIndex={-1}>Sent to your trainer</h2>
        <Report report={current} />
        {current.needsReview && <p className="muted">Your trainer has not reviewed it yet.</p>}
        <small>{niceTime(current.updatedAt)}</small>
        <Button icon="pencil" onClick={() => { setStatus(''); setChanging(true); keepFocus('.coaching-adherence .on') }}>Change it</Button>
      </div> : <div className="coaching-form">
        <h2>How did the week go?</h2><p>{niceDay(weekStart)} to {niceDay(endOfWeek(weekStart))}{zoneNote(workspace.relationship.timeZone)}</p>
        <div className="coaching-question" role="group" aria-labelledby="checkin-question" aria-describedby={fields.adherence ? 'checkin-question-error' : undefined}>
          <span id="checkin-question">How much of your plan did you follow?</span>
          <div className="coaching-adherence" ref={choices}>{CHOICES.map(([value, label]) => <button type="button" key={value} aria-pressed={form.value.adherence === value} className={form.value.adherence === value ? 'on' : ''} onClick={() => edit({ adherence: value })}>{label}</button>)}</div>
          {fields.adherence && <small id="checkin-question-error" role="alert">{fields.adherence}</small>}
        </div>
        <label><span>Weight, optional</span><div className="coaching-inline"><input type="number" min="1" step="0.1" value={form.value.weightValue} aria-invalid={!!fields.weightValue} onChange={event => edit({ weightValue: event.target.value })} /><select aria-label="Weight unit" value={form.value.weightUnit} onChange={event => edit({ weightUnit: event.target.value })}><option>kg</option><option>lb</option></select></div></label>
        <label><span>Notes, optional</span><textarea rows="5" value={form.value.notes} aria-invalid={!!fields.notes} aria-describedby={fields.notes ? 'checkin-notes-error' : undefined} onChange={event => edit({ notes: event.target.value })} />{fields.notes && <small id="checkin-notes-error" className="coaching-error">Notes {fields.notes}</small>}</label>
        {form.outdated && <ConflictBanner className="coaching-draft-notice" message="This check-in was changed somewhere else while you were typing. Sending replaces it with what you typed." reloadLabel="Use the newer one" onReload={showSent} />}
        <p role="status" className="checkin-status">{status}</p>
        <Button variant="primary" disabled={saving || (!!current && !form.dirty)} onClick={save}>{current ? 'Send the change' : 'Send to your trainer'}</Button>
        {current && <Button variant="plain" disabled={saving} onClick={leaveAsItIs}>{form.dirty ? 'Throw away my changes' : 'Leave it as it is'}</Button>}
        {current?.response && <Response response={current.response} />}
      </div>}
    </section>
    {workspace && mode !== 'trainer' && <section className="coaching-panel coaching-checkin-history"><h2>{archived ? 'Saved reports' : 'Previous reports'}</h2>{historyError ? <p role="alert">{historyError}</p> : history.length ? history.map(item => <Report key={item.id} report={item} />) : <p>{archived ? 'No saved reports.' : 'No previous reports.'}</p>}</section>}
  </CoachingShell>
}
