// What is worked out from the history instead of entered: personal records and the heaviest set
// of each exercise. Pure, and used by the server too, so odd data must not make it throw.
import { KG_PER_LB, loadable } from './units.js'

const list = value => (Array.isArray(value) ? value : [])
const number = value => (typeof value === 'number' && value > 0 ? value : 0)

export function heaviest(entry) {
  let top = number(entry?.topW)
  for (const set of list(entry?.sets)) if (set?.done && number(set.w) > top) top = set.w
  return top
}

/* Goes through the history once, oldest first. `from` is a Map of exercise ID to the first day
   whose record marks may change. Gives the workouts with their marks put right (a changed one is a
   copy) and `best`: a Map of exercise ID to { w, d }. Assigned workouts count, but carry no marks. */
export function recount(workouts, from, unit) {
  const best = new Map()
  const out = workouts.map(workout => {
    const own = workout.assignedPrescription?.unit || workout.unit || unit
    const by = own === unit ? 1 : own === 'lb' ? KG_PER_LB : 1 / KG_PER_LB
    const tops = new Map()
    for (const entry of list(workout.entries)) {
      if (from.has(entry?.id)) tops.set(entry.id, Math.max(tops.get(entry.id) || 0, heaviest(entry) * by))
    }
    const day = typeof workout.d === 'string' ? workout.d : ''
    const won = []
    for (const [id, top] of tops) {
      if (top <= loadable(best.get(id)?.w || 0)) continue
      best.set(id, { w: top, d: workout.d })
      won.push(id)
    }
    if (workout.assignedSessionId) return workout
    const due = id => from.has(id) && day >= from.get(id)
    const prs = [...list(workout.prs).filter(id => !due(id)), ...won.filter(due)]
    const unchanged = Array.isArray(workout.prs) && prs.length === workout.prs.length && prs.every(id => workout.prs.includes(id))
    return unchanged ? workout : { ...workout, prs }
  })
  return { workouts: out, best }
}
