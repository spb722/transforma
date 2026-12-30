// What a whole copy of somebody's data looks like, and how to work with one that is not.
import { DEF, WHOLE, isMap, withDefaults } from '../lib/state.js'
import { withoutRev } from '../lib/merge-states.js'

const LISTS = ['workouts', 'routines', 'bodyweight', 'customEx'], MAPS = ['week', 'dayPlan', 'exWeights']
// Whole, as this app writes it. In anything else what is missing may be damage, not a deletion.
export const sound = state => isMap(state) && MAPS.every(k => isMap(state[k])) &&
  LISTS.every(k => Array.isArray(state[k]) && state[k].every(isMap)) && state.workouts.every(w => Array.isArray(w.entries) && w.entries.every(isMap))
// Whatever it was, every screen can work with it. The server's version number, which an older
// website left in it, is kept apart, and so is `_backup`, which the app writes into its files.
export function tidy(state) {
  const { _backup, ...rest } = withoutRev(isMap(state) ? state : {}), out = withDefaults(rest)
  for (const k of LISTS) out[k] = Array.isArray(out[k]) ? out[k].filter(isMap) : []
  for (const k of MAPS) if (!isMap(out[k])) out[k] = {}
  for (const k of [...WHOLE, 'active']) if (!isMap(out[k])) out[k] = null
  out.workouts = out.workouts.map(w => ({ ...w, entries: Array.isArray(w.entries) ? w.entries.filter(isMap) : [] }))
  return out
}
// A file somebody wants to replace everything with. One from an older version may lack some parts.
export const isBackup = data => isMap(data) && Array.isArray(data.workouts) && Array.isArray(data.routines) &&
  sound({ ...DEF, ...data }) && (data.active == null || (isMap(data.active) && Array.isArray(data.active.entries)))
