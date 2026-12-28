/* A trainer can leave the weights of an exercise to the app (`autoWeight` in the plan). After each set the client says
   how many more reps they could have done; it is kept with the set as `rir`. From that comes the weight of the next set
   and, next time, of the first one. The website has the same file: both must find the same weights. */
import { KG_PER_LB } from './units.js'

export const ANSWERS = [0, 1, 2, 3, 4]      // the last one stands for "4 or more"
const MOST_ASKED = 4, OPEN_END = 5
export const answerText = left => (left >= MOST_ASKED ? `${MOST_ASKED}+` : `${left}`)
export const findsWeight = exercise => exercise?.autoWeight === true && exercise.mode === 'reps'

const SPARE = 2                             // reps a set should leave, so nobody trains to the limit
const FASTEST = 1.15                        // no more than this at once, whatever the numbers say
const BREAK_DAYS = 28, AFTER_BREAK = 0.9

// What a gym has: small dumbbells come in small steps.
export const stepFor = (weight, unit) => (unit === 'lb' ? (weight < 20 ? 2.5 : 5) : weight < 10 ? 1 : 2.5)
const loadable = (weight, unit) => { const step = stepFor(weight, unit); return Math.max(step, Math.round(weight / step) * step) }
// Epley's formula, there (the most for one rep) and back (the weight for so many reps).
const strength = (weight, reps) => weight * (1 + reps / 30)
const weightOf = (most, reps) => most / (1 + reps / 30)
const spare = left => (left >= MOST_ASKED ? OPEN_END : left)
const capped = (weight, from, unit) => Math.min(weight, Math.max(from * FASTEST, from + stepFor(from, unit)))

// The weight for the next set, or null while nobody has said how the last one felt.
export function nextWeight({ w, r, rir }, reps, unit) {
  if (!(w > 0) || !(r > 0) || rir == null) return null
  return loadable(capped(weightOf(strength(w, r + spare(rir)), reps + SPARE), w, unit), unit)
}

/* The first set, from the last time this exercise was done: with this trainer, another one or alone. Always
   { weight, why }; the weight is null when there is no last time. `today` is a date such as 2026-12-29. */
export function firstWeight(S, id, reps, unit, today) {
  for (const workout of [...S.workouts].reverse()) {
    const entry = workout.entries.find(item => item.id === id && item.sets.some(set => set.done && set.w > 0 && set.r > 0))
    if (!entry) continue
    // A trainer's workout keeps the unit it was sent in.
    const from = workout.assignedPrescription?.unit || S.unit || 'kg', rate = from === unit ? 1 : from === 'lb' ? KG_PER_LB : 1 / KG_PER_LB
    const all = entry.sets.map(set => ({ ...set, w: (set.w || 0) * rate }))
    const sets = all.filter(set => set.done && set.w > 0 && set.r > 0), [first] = sets
    // Without an answer nothing is assumed to have been left.
    const left = set => spare(set.rir ?? (set.rpe != null ? Math.max(0, 10 - set.rpe) : 0))
    const heaviest = Math.max(...sets.map(set => set.w))
    const found = capped(weightOf(Math.max(...sets.map(set => strength(set.w, set.r + left(set)))), reps + SPARE), heaviest, unit)
    if ((Date.parse(today) - Date.parse(workout.d)) / 86_400_000 > BREAK_DAYS) return { weight: loadable(found * AFTER_BREAK, unit), why: ['A little lighter after your break.'] }
    // Who managed everything does not get less, and more if the first set was easy.
    const goals = Array.isArray(entry.target?.sets) ? entry.target.sets : []
    const managed = first.r >= reps && goals.length > 0 && goals.every((goal, i) => all[i]?.done && all[i].r >= goal.reps)
    const least = !managed ? 0 : left(first) > SPARE ? first.w + stepFor(first.w, unit) : first.w
    const weight = loadable(Math.max(found, least), unit)
    return { weight, why: [weight > first.w && managed ? 'Last time was easy, so a little more today.' : 'Based on your last workout.'] }
  }
  return { weight: null, why: ['First time: pick a weight you can lift easily.'] }
}

// Gives each exercise of a new workout its first weight, and the reason, which is shown until a set is done.
export function fillFirst(S, entries, unit, today) {
  return entries.map(entry => {
    if (!findsWeight(entry.target) || !entry.sets.length) return entry
    const { weight, why } = firstWeight(S, entry.id, entry.sets[0].r, unit, today)
    return { ...entry, plan: { kind: 'auto', why }, sets: entry.sets.map((set, i) => ({ ...set, w: i ? 0 : weight || 0 })) }
  })
}

// Fills in the next open set after one was logged. The ones behind it wait for their own answer.
export function fillNext(sets, i, unit) {
  const next = sets.slice(i + 1).find(set => !set.done)
  if (next) next.w = nextWeight(sets[i], next.r, unit) ?? (next.w || sets[i].w)
}
