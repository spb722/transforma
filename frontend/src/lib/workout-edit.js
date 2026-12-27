import { workoutVolume } from './history.js'
import { heaviest, recount } from './records.js'

const entryOf = (workout, id) => workout?.entries.find(entry => entry.id === id)

// Saves a corrected or added workout, then puts right everything worked out from it: the order
// of the history, volume, personal records and the weight each exercise starts from next time.
export function saveWorkout(s, input) {
  const before = s.workouts.find(w => w.id === input.id)
  const w = { ...input, entries: input.entries.filter(entry => entry.sets.some(set => set.done)) }
  // The confirmed working weight is only as good as the sets it was confirmed for.
  w.entries = w.entries.map(entry => JSON.stringify(entry.sets) === JSON.stringify(entryOf(before, entry.id)?.sets) ? entry
    : { ...entry, topW: heaviest({ sets: entry.sets }) || null })
  w.vol = workoutVolume(w)
  s.workouts = [...s.workouts.filter(item => item.id !== w.id), w].sort((a, b) => a.d.localeCompare(b.d) || (a.start || 0) - (b.start || 0))

  const from = before && before.d < w.d ? before.d : w.d
  const ids = new Set([...(before?.entries || []), ...w.entries].map(entry => entry.id))
  const { workouts, best } = recount(s.workouts, new Map([...ids].map(id => [id, from])), s.unit || 'kg')
  s.workouts = workouts
  for (const id of ids) {
    const top = best.get(id)?.w || 0, kept = s.exWeights[id]?.w || 0
    // Only undo a starting weight this workout set; a higher one can come from elsewhere.
    if (top > kept || (kept > top && kept === heaviest(entryOf(before, id)))) {
      if (top) s.exWeights[id] = best.get(id)
      else delete s.exWeights[id]
    }
  }
}
