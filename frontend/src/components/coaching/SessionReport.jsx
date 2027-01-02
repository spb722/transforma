import { capital } from '../../lib/format.js'
import { useState } from 'react'
import SessionFeedback from './SessionFeedback.jsx'
import { answerText, findsWeight } from '../../lib/auto-weight.js'
import { niceDay, niceTime, zoneNote } from '../../lib/coaching/words.js'
import Icon from '../Icon.jsx'
import '../../views/ready-plans.css'
import './session-report.css'

// Only what is different from a workout that was done as planned.
const different = { in_progress: 'in progress', abandoned: 'no sets done', zero: 'no sets done', partial: 'partly done' }
const value = number => Number.isFinite(Number(number)) && number != null ? Number(Number(number).toFixed(2)) : '—'

// `asked`: the app asked how many more reps were possible, and 4 stands for 4 or more.
export function reportSetLabel(set, mode, unit, actual = false, asked = false) {
  if (!set) return '—'
  if (mode === 'time') return `${value(actual ? set.sec : set.seconds)} sec${(actual ? set.w : set.weight) ? ` · ${value(actual ? set.w : set.weight)} ${unit}` : ''}`
  if (mode === 'cardio') return `${value(actual ? set.min : set.minutes)} min · ${value(set.speed)} km/h`
  if (asked && !actual) return `${value(set.reps)} reps`
  return `${value(actual ? set.w : set.weight)} ${unit} × ${value(actual ? set.r : set.reps)} reps${actual && set.rir != null ? (asked ? ` · ${answerText(set.rir)} left` : ` · ${value(set.rir)} RIR`) : ''}`
}

export default function SessionReport({ session, mode = 'client', day = niceDay, say = text => text }) {
  const [expanded, setExpanded] = useState(false)
  const { feedback } = session
  const words = [different[session.classification], session.extra && 'extra', mode === 'trainer' && feedback?.needsAttention && (feedback.note ? 'wrote you a note' : 'rated it')]
  return <details className="session-report" id={`session-${session.sessionId}`} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary className="plans-row">
      <span><b>{session.workoutName}</b><small>{[day(session.scheduledDate), ...words.filter(Boolean).map(word => say(word))].join(' · ')}</small></span>
      <Icon name="chevronRight" />
    </summary>
    <div className="session-report-content">
      <dl className="session-report-meta">
        <div><dt>Started</dt><dd>{niceTime(session.startedAt, session.timeZone) || 'Not available'}{zoneNote(session.timeZone)}</dd></div>
        <div><dt>Finished</dt><dd>{niceTime(session.clientFinishedAt, session.timeZone) || 'Not received yet'}</dd></div>
        {session.durationSeconds != null && <div><dt>Duration</dt><dd>{Math.floor(session.durationSeconds / 60)} min {session.durationSeconds % 60} sec</dd></div>}
        <div><dt>Result received</dt><dd>{session.syncStatus === 'received' ? niceTime(session.receivedAt, session.timeZone) : 'Not yet. Only the start has arrived.'}</dd></div>
      </dl>
      {session.state === 'started' && <p className="session-report-notice">No finished result has reached the server yet. Training may still be going on, or the phone has not synced. Sets show up after the result arrives.</p>}
      {session.skippedSets > 0 && <p className="session-report-notice">{session.skippedSets} planned {session.skippedSets === 1 ? 'set was' : 'sets were'} not done.</p>}
      {(session.exercises || []).map((exercise, index) => <section key={`${exercise.entryId}-${index}`} className="session-report-exercise">
        <h3>{index + 1}. {capital(exercise.name)}{exercise.additional && <small>Additional exercise</small>}</h3>
        {(exercise.restSec != null || exercise.notes) && <p>{exercise.restSec != null ? `Rest: ${exercise.restSec} sec` : ''}{exercise.notes ? `${exercise.restSec != null ? ' · ' : ''}${exercise.notes}` : ''}</p>}
        <table><caption className="sr-only">{exercise.name}: planned sets and sets done</caption><thead><tr><th scope="col">Set</th><th scope="col">Planned</th><th scope="col">Done</th></tr></thead><tbody>
          {exercise.sets.map(set => <tr key={set.number}><th scope="row">{set.number}</th><td>{set.prescribed ? reportSetLabel(set.prescribed, exercise.mode, session.unit, false, findsWeight(exercise)) : 'Additional set'}</td><td className={set.status === 'skipped' ? 'session-report-skipped' : ''}>{set.actual ? reportSetLabel(set.actual, exercise.mode, session.actualUnit, true, findsWeight(exercise)) : set.status === 'pending' ? 'Awaiting result' : 'Skipped'}</td></tr>)}
        </tbody></table>
      </section>)}
      {expanded && session.state !== 'started' && <SessionFeedback sessionId={session.sessionId} initialFeedback={session.feedback} mode={mode} />}
      {!session.exercises?.length && <p>No exercises were recorded for this attempt.</p>}
    </div>
  </details>
}
