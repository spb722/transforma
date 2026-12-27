// What is worked out from the history instead of entered: personal records and the heaviest set
// of each exercise. Pure, and used by the server too, so odd data must not make it throw.
import { KG_PER_LB, beats } from './units.js'

const list = value => (Array.isArray(value) ? value : [])
const number = value => (typeof value === 'number' && value > 0 ? value : 0)

export function heaviest(entry) {
  let top = number(entry?.topW)
  for (const set of list(entry?.sets)) if (set?.done && number(set.w) > top) top = set.w
  return top
}

/* Goes through the history once, oldest first. `from` is a Map of exercise ID to the first day
   whose record marks may change. Gives the workouts with their marks put right (a changed one is a
   copy) and two Maps of exercise ID to { w, d }: `best` of all workouts, and `own` without the
   trainer's, which count for records but carry no marks and set no starting weight. */
export function recount(workouts, from, unit) {
  const best = new Map(), own = new Map()
  const out = workouts.map(workout => {
    const kept = workout.assignedPrescription?.unit || workout.unit || unit
    const by = kept === unit ? 1 : kept === 'lb' ? KG_PER_LB : 1 / KG_PER_LB
    const tops = new Map()
    for (const entry of list(workout.entries)) {
      if (entry && from.has(entry.id)) tops.set(entry.id, Math.max(tops.get(entry.id) || 0, heaviest(entry) * by))
    }
    const day = typeof workout.d === 'string' ? workout.d : ''
    const won = []
    for (const [id, top] of tops) {
      if (!workout.assignedSessionId && top > (own.get(id)?.w || 0)) own.set(id, { w: top, d: workout.d })
      if (!beats(top, best.get(id)?.w || 0)) continue
      best.set(id, { w: top, d: workout.d })
      won.push(id)
    }
    if (workout.assignedSessionId) return workout
    const due = id => from.has(id) && day >= from.get(id)
    const prs = [...list(workout.prs).filter(id => !due(id)), ...won.filter(due)]
    const old = new Set(list(workout.prs))
    const unchanged = Array.isArray(workout.prs) && prs.length === workout.prs.length && prs.every(id => old.has(id))
    return unchanged ? workout : { ...workout, prs }
  })
  return { workouts: out, best, own }
}
