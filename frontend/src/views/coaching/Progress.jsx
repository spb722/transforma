import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { coachingApi } from '../../lib/coaching/api.js'
import { Button, Skeleton } from '../../components/ui.jsx'
import { useStore } from '../../store/useStore.js'
import SessionReport from '../../components/coaching/SessionReport.jsx'
import { strengthOf } from '../../lib/coaching/progress.js'
import { english, niceDay, niceTime } from '../../lib/coaching/words.js'
import { fmtDate } from '../../lib/format.js'
import { t } from '../../lib/i18n.js'

const FIRST = 5
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / 864e5
// What the client wrote or rated stands on top until it is read, however old the workout is.
const unread = (session, mode) => mode === 'trainer' && session.feedback?.needsAttention

export function ProgressReport({ data, mode }) {
  const [all, setAll] = useState(false)
  // The studio is English only. A range never spans a whole year, so its days need no year.
  const trainer = mode === 'trainer', say = trainer ? english : t, day = date => trainer ? niceDay(date, new Date(date)) : fmtDate(date, true)
  const received = instant => niceTime(instant, data.timeZone) || 'Nothing received yet'
  const amount = (n, unit) => unit === 'reps' ? say(Math.abs(n) === 1 ? '{0} rep' : '{0} reps', n) : unit === 'sec' ? say('{0} sec', n) : `${n} ${unit}`
  const change = ({ change: n, unit }) => n === 0 ? say('the same') : `${n > 0 ? '+' : '−'}${amount(Math.abs(n), unit)}`
  const lifts = strengthOf(data.sessions), planned = Math.max(data.scheduled, data.completed), own = data.personalExtra
  const fresh = data.sessions.filter(session => unread(session, mode)), rest = data.sessions.filter(session => !fresh.includes(session)), shown = all ? rest : rest.slice(0, FIRST)
  const report = session => <SessionReport key={session.sessionId} session={session} mode={mode} day={day} say={say} />
  return <div className="progress-report">
    {fresh.length > 0 && <><h2>Feedback to review</h2><div className="plans-list">{fresh.map(report)}</div></>}
    <h2>{say('Strength')}</h2>
    {lifts.length ? <ul className="plans-list">{lifts.map(lift => <li className="plans-row" key={lift.key}>
      <span><b>{lift.name}</b><small>{[lift.start ? say('{0} on {1}', amount(lift.start.value, lift.unit), day(lift.start.date)) : day(lift.date),
        // What was last done weeks ago is not taken for today's.
        lift.start && daysBetween(lift.date, data.to) > 14 && say('last done {0}', day(lift.date))].filter(Boolean).join(' · ')}</small></span>
      <span className="progress-now"><b>{amount(lift.now, lift.unit)}</b>{lift.start && <small>{change(lift)}</small>}</span>
    </li>)}</ul> : <p>No lifts from the trainer’s plan in these weeks.</p>}

    <h2>{say('Workouts')}</h2>
    {planned > 0 && <p>{say('{0} of {1} planned days done', data.completed, planned)}</p>}
    {own > 0 && <p>{say(own === 1 ? '{0} more workout outside the plan' : '{0} more workouts outside the plan', own)}{data.lastWorkout?.length === 10 && ` · ${say('last done {0}', day(data.lastWorkout))}`}</p>}
    {shown.length ? <div className="plans-list">{shown.map(report)}</div> : !fresh.length && <p>No workouts from the trainer’s plan were started in these weeks.</p>}
    {(all || shown.length < rest.length) && <Button aria-expanded={all} onClick={() => setAll(!all)}>{say(all ? 'Show fewer' : 'Show all')}</Button>}

    <h2>{say('Body weight')}</h2>
    {data.weight.length ? <ul className="plans-list">{data.weight.slice(-8).reverse().map(item => <li className="plans-row" key={item.date}><span>{day(item.date)}</span><b>{item.value} {item.unit}</b></li>)}</ul> : <p>No body weight logged in these weeks.</p>}

    <p className="progress-updated">Workout and weight log: {received(data.sync.personalStateReceivedAt)}<br />Results from the trainer’s plan: {received(data.sync.assignedResultReceivedAt)}</p>
  </div>
}

export default function Progress({ mode }) {
  const { relationshipId } = useParams()
  const nav = useNavigate()
  const [weeks, setWeeks] = useState(12)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState(null)
  const [failure, setFailure] = useState(null)
  const accountId = useStore(state => state.user?.id)
  const requestKey = `${accountId || ''}:${relationshipId}:${weeks}`
  const data = result?.key === requestKey ? result.data : null
  const error = failure?.key === requestKey ? failure.message : ''

  useEffect(() => {
    const controller = new AbortController()
    let current = true
    setResult(null)
    setFailure(null)
    if (!accountId) return () => { current = false; controller.abort() }
    coachingApi(`/progress?relationshipId=${encodeURIComponent(relationshipId)}&weeks=${weeks}`, { signal: controller.signal })
      .then(value => { if (current) setResult({ key: requestKey, data: value }) })
      .catch(error => {
        if (current && error.name !== 'AbortError') {
          setResult(null)
          setFailure({ key: requestKey, message: error.message })
        }
      })
    return () => { current = false; controller.abort() }
  }, [accountId, relationshipId, weeks, requestKey, retry])

  return <CoachingShell mode={mode} title="Progress" eyebrow={`Last ${weeks} weeks`} back={() => nav(mode === 'trainer' ? `/studio/clients/${relationshipId}` : `/coaching/${relationshipId}`)} action={<div className="coaching-actions">
    <select aria-label="Progress range" value={weeks} onChange={event => setWeeks(Number(event.target.value))}>
      <option value="4">4 weeks</option><option value="12">12 weeks</option><option value="24">24 weeks</option>
    </select>
  </div>}>
    {error && <div className="coaching-error" role="alert"><p>{error}</p><div className="coaching-actions"><Button onClick={() => setRetry(value => value + 1)}>Try again</Button></div></div>}
    {!data ? !error && <section className="coaching-panel" role="status" aria-label="Loading progress" style={{ display: 'grid', gap: 10 }}>
      <Skeleton style={{ height: 14, width: '30%' }} /><Skeleton style={{ height: 20, width: '55%' }} /><Skeleton style={{ height: 12, width: '75%' }} />
    </section> : <ProgressReport data={data} mode={mode} />}
  </CoachingShell>
}
