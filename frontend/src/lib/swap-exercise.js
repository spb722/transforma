import { buildSets, cleanupSg, defaultConfig, modeOf, supersetUnits, unitOf } from './history.js'
import { applyPrescription, nextPrescription } from './progression.js'

// An exercise on its way into the open workout, with the weight and reps the app suggests for it.
export function newEntry(s, id, cfg) {
  const full = { ...cfg, id }, plan = nextPrescription(s, full, s.routines.find(r => r.id === s.active.routineId))
  return { id, target: { ...cfg }, plan, sets: applyPrescription(buildSets(s, full), plan) }
}
// Another exercise for the sets that are left. Sets already done stay logged under the old one, which moves in front, out
// of any superset. The same rules as in the app.
export function swapEntry(s, idx, id) {
  const { entries } = s.active, old = entries[idx], done = old.sets.filter(set => set.done), { reps, restSec } = old.target || {}
  const repsToReps = modeOf({ id }) === 'reps' && modeOf({ ...old.target, id: old.id }) === 'reps'
  const cfg = { ...defaultConfig(id), sets: Math.max(1, old.sets.length - done.length), ...(repsToReps && reps && { reps }), ...(restSec != null && { restSec }) }
  entries[idx] = { ...newEntry(s, id, cfg), ...(old.sg && { sg: old.sg }) }
  s.active.cur = idx
  if (!done.length) return
  const { sg, ...alone } = old, [first] = unitOf(supersetUnits(entries), idx)
  entries.splice(first, 0, { ...alone, target: { ...old.target, sets: done.length }, sets: done, asked: true })
  s.active.cur = idx + 1
}
export function removeEntry(s, idx) {
  const { entries } = s.active
  entries.splice(idx, 1)
  cleanupSg(entries)
  s.active.cur = Math.max(0, Math.min(idx, entries.length - 1))
}
