/* One edit, small enough to be stored a second time: { n, from, to }, only what differs. Two tabs
   that write at the same moment overwrite each other's data, but not each other's edits. */
import { joinActive, mergeStates } from './join.js'
import { isMap, same } from '../lib/state.js'
import { sameOnServer } from '../lib/merge-states.js'
import { sound, tidy } from './shape.js'

const listOf = state => (Array.isArray(state?.workouts) ? state.workouts : [])
// `n`: the number the tab gave this edit, see `seen` in shelf.js. Null if nothing differs.
export function editOf(n, before, after) {
  const from = {}, to = {}
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === '_ts' || same(before[key], after[key])) continue
    from[key] = before[key]; to[key] = after[key]
  }
  if (!Object.keys(to).length) return null
  if (to.workouts) {
    const [was, is] = [before, after].map(state => new Map(listOf(state).map(w => [w.id, w])))
    // With an ID twice, or none, nobody can say which one is meant: all of them, then.
    if (was.size === listOf(before).length && is.size === listOf(after).length) {
      from.workouts = listOf(before).filter(w => !same(w, is.get(w.id))); to.workouts = listOf(after).filter(w => !same(w, was.get(w.id)))
    }
  }
  return { n, from: { ...from, unit: before.unit }, to: { ...to, unit: after.unit, _ts: after._ts } }
}
export const isEdit = edit => isMap(edit) && Number.isFinite(edit.n) && isMap(edit.from) && isMap(edit.to)

// The edit made to `record`, which lacks it: { record, clashes }. Null if it cannot be read.
export function withEdit(record, { tab, n, from, to }, account) {
  const { state } = record, named = new Set([...listOf(from), ...listOf(to)].map(w => w?.id)), others = listOf(state).filter(w => !named.has(w.id))
  const whole = part => ({ ...state, ...part, active: null, workouts: [...others, ...(part.workouts ?? [])] })
  if (!sound(whole(from)) || !sound(whole(to))) return null
  const { state: joined, clashes } = mergeStates(whole(from), whole(to), { ...state, active: null })
  const active = 'active' in to ? to.active : state.active
  joined.active = joinActive('active' in to ? from.active ?? null : undefined, active, state.active, joined.workouts, clashes)
  const changed = !sameOnServer(joined, state)
  joined._ts = changed ? Math.max(Date.now(), (state._ts || 0) + 1) : state._ts
  return { record: { ...record, seen: { ...record.seen, [tab]: n }, dirty: record.dirty || (account && changed), state: tidy(joined) }, clashes }
}
