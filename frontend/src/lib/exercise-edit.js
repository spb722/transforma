import { keepOnce, onceFor } from './own-swap.js'
import { same } from './state.js'

/* Where the exercise `was`, that somebody saw at `at`, is in `list` now. -1: another device changed or removed it meanwhile. The whole
   of it has to be the same: a workout can have the same exercise twice. */
export const placeOf = (list, was, at) => (same(list[at], was) ? at : list.findIndex(ex => same(ex, was)))

/* An exercise of a workout after its sheet was saved. What a ready-made plan says beside sets and reps stays, unless it is logged
   another way now. Those that stand in for it on a day stay too, with the new numbers. */
export const edited = (was, cfg) => keepOnce(numbered(was, cfg), was)
// `option` in the place of `was` on the date `day`. Numbers that were typed in before are for that date as well, so `was` keeps its own.
export const standingIn = (was, option, day, cfg) => ({ ...was, once: onceFor(cfg ? { ...numbered(was, cfg), once: was.once } : was, option, day).once })
function numbered(was, cfg) {
  const { restSec, left, autoWeight, most, why } = was.mode === cfg.mode ? was : {}
  const kept = Object.fromEntries(Object.entries({ restSec, left, autoWeight, most: most && cfg.sec * 2, why }).filter(([, value]) => value != null))
  return { id: was.id, sg: was.sg, ...kept, ...cfg }
}
