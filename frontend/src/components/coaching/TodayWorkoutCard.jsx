import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { todayWorkout, emptyWorkoutReason } from '../../lib/coaching/today-workout.js'
import { niceDay, niceTime, zoneNote } from '../../lib/coaching/words.js'
import { t } from '../../lib/i18n.js'
import { assignedOutbox } from '../../lib/coaching/outbox.js'
import { beginAssignedWorkout } from '../../sheets.jsx'
import { Button } from '../ui.jsx'
import WorkoutDetails from './WorkoutDetails.jsx'
import { SwapButton, useSwaps } from './SwapDays.jsx'
import './today-workout.css'

export default function TodayWorkoutCard({ workspace, mode = 'client', onAssign, onManage, onProgress }) {
  const nav = useNavigate()
  const accountId = useCoachingStore(state => state.userId)
  const personal = useStore(state => state.S)
  const [details, setDetails] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [now, setNow] = useState(() => new Date())
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; const timer = setInterval(() => setNow(new Date()), 30000); return () => { mounted.current = false; clearInterval(timer) } }, [])
  useEffect(() => { setDetails(false); setError(''); setBusy(false) }, [accountId, workspace.relationship.id])
  const day = todayWorkout(workspace, now)
  const occurrence = day.occurrence
  const active = workspace.relationship.status === 'active'
  const swaps = useSwaps(mode === 'client' ? workspace : null)
  const queued = mode === 'client' && accountId ? assignedOutbox.pending(accountId).find(item => item.sessionId === day.sessionId) : null
  const localFinished = mode === 'client' ? personal.workouts?.find(item => item.occurrenceId === occurrence?.id && item.relationshipId === workspace.relationship.id) : null
  const waiting = Boolean(queued || (localFinished && !day.receivedAt && !day.finishedAt))
  const state = waiting ? 'waiting' : day.state
  const label = queued?.attention ? t('On this device') : waiting ? 'Waiting to sync' : day.label
  const canStart = active && !waiting && occurrence && ['scheduled', 'started'].includes(occurrence.state)
  const start = async () => {
    if (busy) return
    if (personal.active) { nav('/workout'); return }
    setBusy(true); setError('')
    try { await beginAssignedWorkout(occurrence) }
    catch (failure) { if (mounted.current && useCoachingStore.getState().userId === accountId) setError(failure.message || 'Could not start this workout. Try again.') }
    finally { if (mounted.current && useCoachingStore.getState().userId === accountId) setBusy(false) }
  }
  const finishedAt = queued?.clientFinishedAt || (localFinished?.end ? new Date(localFinished.end).toISOString() : day.finishedAt)
  return <>
    <section className="coaching-panel today-workout" aria-label="Today's workout">
      <div className="today-workout-heading"><div><p className="today-workout-eyebrow">Today's workout</p><p className="today-workout-date"><time dateTime={day.date}>{niceDay(day.date)}</time>{zoneNote(day.timeZone)}</p></div>{state !== 'scheduled' && <span className={`today-workout-status today-workout-status-${state}`}>{label}</span>}</div>
      <h2>{occurrence && mode === 'trainer' ? day.workoutName || occurrence.prescription?.dayName || 'Workout' : occurrence ? <button className="today-workout-name" onClick={() => setDetails(value => !value)} aria-expanded={details}>{day.workoutName || occurrence.prescription?.dayName || 'Workout'}</button> : 'No workout today'}</h2>
      {occurrence && <p>{day.exerciseCount} {day.exerciseCount === 1 ? 'exercise' : 'exercises'}{occurrence.oneTime ? ' · One-time workout' : ''}{occurrence.customized ? ' · Customized for this date' : ''}</p>}
      {swaps.line && <p>{swaps.line}</p>}
      {(!occurrence || state === 'day_off') && <p>{emptyWorkoutReason(day.reason, mode)}</p>}
      {(day.startedAt || finishedAt) && <div className="today-workout-times">{day.startedAt && <span>Started <strong>{niceTime(day.startedAt, day.timeZone)}</strong></span>}{finishedAt && <span>Finished <strong>{niceTime(finishedAt, day.timeZone)}</strong></span>}</div>}
      {queued?.attention ? <p role="status">{t('The server did not accept this workout, so your trainer does not have it. It is safe on this device.')}</p> : waiting ? <p role="status">Your result is saved on this device and waiting to reach your trainer. Reconnect to sync.</p> : day.syncStatus === 'awaiting_result' ? <p>{mode === 'trainer' ? 'The session has started. A finished result has not reached the server yet.' : 'Your session is in progress. Finish it to send the result to your trainer.'}</p> : day.receivedAt ? <p>Result received{mode === 'client' ? ' by your trainer' : ''}.</p> : null}
      <div className="coaching-actions today-workout-actions">
        {mode === 'client' && canStart && <Button variant="primary" disabled={busy} onClick={start}>{busy ? 'Opening workout…' : personal.active ? 'Continue current workout' : occurrence.state === 'started' ? 'Resume workout' : 'Start workout'}</Button>}
        {occurrence && !(mode === 'trainer' && occurrence.state === 'canceled') && <Button onClick={() => setDetails(value => !value)} aria-expanded={details}>{mode === 'trainer' ? details ? 'Hide the exercises' : 'See the exercises' : details ? 'Hide workout details' : 'View workout details'}</Button>}
        <SwapButton swaps={swaps} className="btn plain" />
        {mode === 'trainer' && active && occurrence && ['scheduled', 'canceled'].includes(occurrence.state) && onManage && <Button onClick={() => onManage(occurrence)}>Move or change</Button>}
        {mode === 'trainer' && active && onAssign && (!occurrence || occurrence.state === 'canceled') && <Button variant="primary" onClick={() => onAssign(day.date)}>Add a workout for today</Button>}
        {(day.sessionId || localFinished) && onProgress && <Button onClick={onProgress}>View results</Button>}
      </div>
      {error && <p className="coaching-error" role="alert">{error}</p>}
    </section>
    {details && occurrence && <WorkoutDetails occurrence={occurrence} timeZone={day.timeZone} today={day.date} daySummary={day} onClose={() => setDetails(false)} onEdit={mode === 'trainer' && active && onManage ? () => onManage(occurrence, true) : undefined} />}
  </>
}
