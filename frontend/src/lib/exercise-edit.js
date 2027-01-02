import { keepOnce } from './own-swap.js'
import { same } from './state.js'

/* Where the exercise `was`, that somebody saw at `at`, is in `list` now. -1: another device changed or removed it meanwhile. The whole
   of it has to be the same: a workout can have the same exercise twice. */
export const placeOf = (list, was, at) => (same(list[at], was) ? at : list.findIndex(ex => same(ex, was)))

/* An exercise of a workout after its sheet was saved. What a ready-made plan says beside sets and reps stays, unless it is logged
   another way now. Those that stand in for it on a day stay too, with the new numbers. */
export function edited(was, cfg) {
  const { restSec, left, autoWeight, most, why } = was.mode === cfg.mode ? was : {}
  const kept = Object.fromEntries(Object.entries({ restSec, left, autoWeight, most: most && cfg.sec * 2, why }).filter(([, value]) => value != null))
  const now = { id: was.id, sg: was.sg, ...kept, ...cfg }
  return keepOnce(now, was)
}
