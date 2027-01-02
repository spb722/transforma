import { keepOnce } from './own-swap.js'

/* An exercise of a workout after its sheet was saved. What a ready-made plan says beside sets and reps stays, unless it is logged
   another way now. Those that stand in for it on a day stay too, with the new numbers. */
export function edited(was, cfg) {
  const { restSec, left, autoWeight, most, why } = was.mode === cfg.mode ? was : {}
  const kept = Object.fromEntries(Object.entries({ restSec, left, autoWeight, most: most && cfg.sec * 2, why }).filter(([, value]) => value != null))
  const now = { id: was.id, sg: was.sg, ...kept, ...cfg }
  return keepOnce(now, was)
}
