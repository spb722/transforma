// What is in a backup file, and what of it somebody may have. The app reads and writes the same file.
import { workoutVolume } from './history.js'
import { isMap } from './state.js'
import { inUnit } from './units.js'
import { tidy } from '../store/shape.js'

/* `_backup` is only for the file and never goes to the server: whose it is, and the results that had
   not reached the trainer, exactly as they would be sent. A guest's file does not have it. */
export const backupOf = (S, owner = null, pending = []) =>
  ({ ...S, ...(owner ? { _backup: { owner, results: pending.map(({ queuedAt, attention, ...result }) => result) } } : {}) })

export const isResult = item => isMap(item) && typeof item.sessionId === 'string'

// What was lifted, as a workout of one's own: without what the trainer had planned for it.
function detached({ assignedSessionId, assignedPrescription, assignedSync, assignedReceivedAt, relationshipId, occurrenceId, summary, ...workout }, unit) {
  const [own] = inUnit({ unit: assignedPrescription?.unit || workout.unit || unit, workouts: [workout] }, unit).workouts
  return { ...own, entries: own.entries.map(entry => ({ ...entry, target: null })), vol: workoutVolume(own) }
}

/* A trainer's workout was given to one person, and only they can open it or send its result. `id`: who
   imports it, nothing for a guest. `relationships`: their trainers, which tell whose the workouts in a
   file without a name are. `finished`: their sessions that are finished by now.
   Gives { state, results, leftOut }: `leftOut`, something cannot be opened or sent, and the person is told. */
export function partFor({ _backup, ...data }, { id = null, relationships = [], finished = [] } = {}) {
  const state = tidy(data), unit = state.unit === 'lb' ? 'lb' : 'kg'
  const owner = typeof _backup?.owner === 'string' ? _backup.owner : null
  const theirs = w => !!id && (owner ? owner === id : relationships.includes(w.relationshipId) || finished.includes(w.assignedSessionId))
  const mine = w => !w.assignedSessionId || theirs(w)
  const all = Array.isArray(_backup?.results) ? _backup.results.filter(isResult) : []
  const results = id && owner === id ? [...new Map(all.map(item => [item.sessionId, item])).values()] : []
  const { active, workouts } = state, session = active?.assignedSessionId
  const over = session && (finished.includes(session) || results.some(item => item.sessionId === session) || workouts.some(w => w.id === session))
  return {
    state: { ...state, workouts: workouts.map(w => (mine(w) ? w : detached(w, unit))), active: session && (over || !theirs(active)) ? null : active },
    results,
    leftOut: (!!session && !theirs(active)) || workouts.some(w => !mine(w) && w.assignedSync === 'waiting' && !w.assignedReceivedAt) || (all.length > 0 && !results.length)
  }
}
