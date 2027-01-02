import { useEffect, useState } from 'react'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { todayWorkout, emptyWorkoutReason } from '../../lib/coaching/today-workout.js'
import { niceDay, niceTime, zoneNote } from '../../lib/coaching/words.js'
import { Button } from '../ui.jsx'
import WorkoutDetails from './WorkoutDetails.jsx'
import './today-workout.css'

// Today of one client, for the trainer. The client has it on Home.
export default function TodayWorkoutCard({ workspace, onAssign, onManage, onProgress }) {
  const accountId = useCoachingStore(state => state.userId)
  const [details, setDetails] = useState(false)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(timer) }, [])
  useEffect(() => { setDetails(false) }, [accountId, workspace.relationship.id])
  const day = todayWorkout(workspace, now)
  const occurrence = day.occurrence
  const active = workspace.relationship.status === 'active'
  return <>
    <section className="coaching-panel today-workout" aria-label="Today's workout">
      <div className="today-workout-heading"><div><p className="today-workout-eyebrow">Today's workout</p><p className="today-workout-date"><time dateTime={day.date}>{niceDay(day.date)}</time>{zoneNote(day.timeZone)}</p></div>{day.state !== 'scheduled' && <span className={`today-workout-status today-workout-status-${day.state}`}>{day.label}</span>}</div>
      <h2>{occurrence ? day.workoutName || occurrence.prescription?.dayName || 'Workout' : 'No workout today'}</h2>
      {occurrence && <p>{day.exerciseCount} {day.exerciseCount === 1 ? 'exercise' : 'exercises'}{occurrence.oneTime ? ' · One-time workout' : ''}{occurrence.customized ? ' · Changed for this date' : ''}</p>}
      {(!occurrence || day.state === 'day_off') && <p>{emptyWorkoutReason(day.reason)}</p>}
      {(day.startedAt || day.finishedAt) && <div className="today-workout-times">{day.startedAt && <span>Started <strong>{niceTime(day.startedAt, day.timeZone)}</strong></span>}{day.finishedAt && <span>Finished <strong>{niceTime(day.finishedAt, day.timeZone)}</strong></span>}</div>}
      {day.syncStatus === 'awaiting_result' ? <p>The workout has started. A finished result has not reached the server yet.</p> : day.receivedAt ? <p>Result received.</p> : null}
      <div className="coaching-actions today-workout-actions">
        {occurrence && occurrence.state !== 'canceled' && <Button onClick={() => setDetails(value => !value)} aria-expanded={details}>{details ? 'Hide the exercises' : 'See the exercises'}</Button>}
        {active && occurrence && ['scheduled', 'canceled'].includes(occurrence.state) && onManage && <Button onClick={() => onManage(occurrence)}>Move or change</Button>}
        {active && onAssign && (!occurrence || occurrence.state === 'canceled') && <Button variant="primary" onClick={() => onAssign(day.date)}>Add a workout for today</Button>}
        {day.sessionId && onProgress && <Button onClick={onProgress}>View results</Button>}
      </div>
    </section>
    {details && occurrence && <WorkoutDetails occurrence={occurrence} timeZone={day.timeZone} today={day.date} daySummary={day} onClose={() => setDetails(false)} onEdit={active && onManage ? () => onManage(occurrence, true) : undefined} />}
  </>
}
