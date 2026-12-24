import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { coachingApi } from '../../lib/coaching/api.js'
import { Button, Skeleton } from '../../components/ui.jsx'
import { useStore } from '../../store/useStore.js'
import SessionReport from '../../components/coaching/SessionReport.jsx'
import { niceDay, niceTime, zoneNote } from '../../lib/coaching/words.js'

const sources = { assigned: 'From the trainer’s plan', personal: 'Own log' }

export function ProgressReport({ data, mode }) {
  // The last workout is an exact moment for plan results and only a day for a person's own log.
  const last = data.lastWorkout?.length === 10 ? niceDay(data.lastWorkout) : niceTime(data.lastWorkout, data.timeZone)
  const received = instant => niceTime(instant, data.timeZone) || 'Nothing received yet'
  return <>
    <div className="coaching-stat-grid">
      <article><span>Planned days with sets logged</span><strong>{data.completed}/{data.scheduled}</strong></article>
      <article><span>Workouts partly done</span><strong>{data.partial}</strong></article>
      <article><span>Extra workouts</span><strong>{data.extra + data.personalExtra}</strong></article>
    </div>
    <section className="coaching-panel">
      <h2>Workout results</h2>
      <p>Tap a workout to compare what was planned with each set done. A planned day done twice counts once.</p>
      <div className="session-report-list">{data.sessions?.length ? data.sessions.map(session => <SessionReport key={session.sessionId} session={session} mode={mode} />) : <p>No workouts from the trainer’s plan were started in these weeks.</p>}</div>
    </section>
    <section className="coaching-panel">
      <h2>Last workout</h2><p>{last ? `${last}${data.lastWorkout.length === 10 ? '' : zoneNote(data.timeZone)}` : 'No workouts logged in these weeks.'}</p>
      <h2 className="coaching-subhead">Strength</h2>
      {data.strength.length ? <div className="coaching-weight-list">{data.strength.slice(-8).map((item, index) => <span key={`${item.sessionId}-${item.exerciseId}-${index}`}>{niceDay(item.date)}<strong>{item.exerciseName}: {item.weight} {item.unit} × {item.reps}</strong><small>{sources[item.source] || item.source}</small></span>)}</div> : <p>No lifts from the trainer’s plan in these weeks.</p>}
      <h2 className="coaching-subhead">Body weight</h2>
      {data.weight.length ? <div className="coaching-weight-list">{data.weight.slice(-8).map(item => <span key={item.date}>{niceDay(item.date)}<strong>{item.value} {item.unit}</strong><small>{sources[item.source] || item.source}</small></span>)}</div> : <p>No body weight logged in these weeks.</p>}
    </section>
    <section className="coaching-panel">
      <h2>Last updated</h2>
      <p>Workout and weight log: {received(data.sync.personalStateReceivedAt)}</p>
      <p>Results from the trainer’s plan: {received(data.sync.assignedResultReceivedAt)}</p>
    </section>
  </>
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

  return <CoachingShell mode={mode} title="Progress" eyebrow={`Last ${weeks} weeks`} action={<div className="coaching-actions">
    <select aria-label="Progress range" value={weeks} onChange={event => setWeeks(Number(event.target.value))}>
      <option value="4">4 weeks</option><option value="12">12 weeks</option><option value="24">24 weeks</option>
    </select>
    <Button onClick={() => setRetry(value => value + 1)}>Refresh</Button>
    <Button icon="chevronLeft" onClick={() => nav(mode === 'trainer' ? `/studio/clients/${relationshipId}` : `/coaching/${relationshipId}`)}>Back</Button>
  </div>}>
    {error && <div className="coaching-error" role="alert"><p>{error}</p><div className="coaching-actions"><Button onClick={() => setRetry(value => value + 1)}>Try again</Button></div></div>}
    {!data ? !error && <section className="coaching-panel" role="status" aria-label="Loading progress" style={{ display: 'grid', gap: 10 }}>
      <Skeleton style={{ height: 14, width: '30%' }} /><Skeleton style={{ height: 20, width: '55%' }} /><Skeleton style={{ height: 12, width: '75%' }} />
    </section> : <ProgressReport data={data} mode={mode} />}
  </CoachingShell>
}
