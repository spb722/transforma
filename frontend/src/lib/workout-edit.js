import { workoutInUnit } from './coaching/logger.js'
import { workoutVolume } from './history.js'
import { loadable } from './units.js'

const heaviest = entry => Math.max(0, entry?.topW || 0, ...(entry?.sets || []).filter(set => set.done).map(set => set.w || 0))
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
  for (const id of new Set([...(before?.entries || []), ...w.entries].map(entry => entry.id))) {
    let best = 0, bestDate = null
    for (const item of s.workouts) {
      const top = heaviest(entryOf(workoutInUnit(item, s.unit || 'kg'), id))
      const record = top > loadable(best)
      if (item.d >= from && !item.assignedSessionId) {
        const others = (item.prs || []).filter(pr => pr !== id)
        item.prs = record ? [...others, id] : others
      }
      if (record) { best = top; bestDate = item.d }
    }
    const kept = s.exWeights[id]?.w || 0
    // Only undo a starting weight this workout set; a higher one can come from elsewhere.
    if (best > kept || (kept > best && kept === heaviest(entryOf(before, id)))) {
      if (best) s.exWeights[id] = { w: best, d: bestDate }
      else delete s.exWeights[id]
    }
  }
}
