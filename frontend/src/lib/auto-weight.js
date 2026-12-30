/* A trainer can leave the weights of an exercise to the app (`autoWeight` in the plan). After each set the client says
   how many more reps they could have done; it is kept with the set as `rir`. From that comes the weight of the next set
   and, next time, of the first one. The website has the same file: both must find the same weights.
   An exercise of a ready-made plan says itself how many reps to leave (`left`, see ready-plans.js). */
import { KG_PER_LB } from './units.js'

export const ANSWERS = [0, 1, 2, 3, 4]      // the last one stands for "4 or more"
const MOST_ASKED = 4, OPEN_END = 5
export const answerText = left => (left >= MOST_ASKED ? `${MOST_ASKED}+` : `${left}`)
export const findsWeight = exercise => exercise?.autoWeight === true && exercise.mode === 'reps'

const SPARE = 2                             // reps a set should leave when nothing else is said, so nobody trains to the limit
const FASTEST = 1.15                        // no more than this at once, whatever the numbers say
const BREAK_DAYS = 28, AFTER_BREAK = 0.9

// What a gym has: small dumbbells come in small steps.
export const stepFor = (weight, unit) => (unit === 'lb' ? (weight < 20 ? 2.5 : 5) : weight < 10 ? 1 : 2.5)
const nearest = (weight, unit) => Math.round(weight / stepFor(weight, unit)) * stepFor(weight, unit)
const above = (weight, unit) => (Math.floor(weight / stepFor(weight, unit) + 1e-9) + 1) * stepFor(weight, unit)
const fastest = (from, unit) => Math.max(from * FASTEST, from + stepFor(from, unit))
/* The weight nearest to `wanted` that a gym has, never above `most`. `had` was lifted before, so the gym has it as well,
   also when it is not one of our steps, such as 12 kg. */
function loadable(wanted, most, unit, had) {
  const goal = Math.min(wanted, most), step = stepFor(goal, unit), below = Math.floor(goal / step) * step
  const fits = [below, below + step, had].filter(weight => weight > 0 && weight <= most + 1e-9)      // 100 × 1.15 is a hair below 115
  return fits.length ? fits.reduce((best, weight) => (Math.abs(weight - goal) < Math.abs(best - goal) ? weight : best)) : step
}
// Epley's formula, there (the most for one rep) and back (the weight for so many reps).
const strength = (weight, reps) => weight * (1 + reps / 30)
const weightOf = (most, reps) => most / (1 + reps / 30)
const spare = left => (left >= MOST_ASKED ? OPEN_END : left)

// The weight for the next set, or null while nobody has said how the last one felt. `leave`: reps it should leave.
export function nextWeight({ w, r, rir }, reps, unit, leave = SPARE) {
  if (!(w > 0) || !(r > 0) || !(reps > 0) || rir == null) return null
  // "4 or more" is an open end: a light weight goes up a step, or rounding would keep it where it is for good.
  const least = rir >= MOST_ASKED && r >= reps && leave <= SPARE ? above(w, unit) : 0
  const wanted = Math.max(weightOf(strength(w, r + spare(rir)), reps + leave), least)
  // Rounding never turns "not heavier" into heavier.
  return loadable(wanted, wanted <= w ? w : fastest(w, unit), unit, w)
}

const lifted = set => set?.done && set.w > 0 && set.r > 0
const when = workout => [workout.d || '', workout.start || 0]
// The server lists a trainer's workouts after the others, so the newest is found by its date.
const newestFirst = workouts => [...workouts].sort((a, b) => { const [d, start] = when(a), [e, begun] = when(b); return d === e ? begun - start : d < e ? 1 : -1 })

/* Was everything done that the last workout asked for? A trainer lists a goal for each set. In a workout of one's own
   `sets` is a number; it only counts for an exercise with `leave`. There reps can be a range, today asks for up to one
   more than last time, and who had nearly nothing left did not manage it. */
function managedAll(target, all, first, reps, leave) {
  if (Array.isArray(target?.sets)) return first.r >= reps && target.sets.length > 0 && target.sets.every((goal, i) => all[i]?.done && all[i].r >= (goal?.reps || 0))
  if (leave == null || !(target?.sets > 0) || all.length < target.sets) return false
  const low = target.repsMin || target.reps || 0, enough = Math.min(leave, target.left ?? SPARE) - 1
  return all.slice(0, target.sets).every(set => set.done && set.r >= low) && first.r >= reps - 1 && (first.rir == null || first.rir >= enough)
}

/* The first set, from the last time this exercise was done: with this trainer, another one or alone. Always
   { weight, why }; the weight is null when there is no last time. `today` is a date such as 2026-12-29. `leave`: how
   many reps to leave, if the exercise says so. `light`: a lighter week, never heavier than last time. */
export function firstWeight(S, id, asked, unit, today, leave, light) {
  const goal = leave ?? SPARE
  for (const workout of newestFirst(S.workouts)) {
    const entry = workout.entries?.find(item => item.id === id && item.sets?.some(lifted))
    if (!entry) continue
    // A trainer's workout keeps the unit it was sent in. In the other unit it becomes what a gym has there: 45 kg, 100 lb.
    const from = workout.assignedPrescription?.unit || S.unit || 'kg', rate = from === unit ? 1 : from === 'lb' ? KG_PER_LB : 1 / KG_PER_LB
    const all = entry.sets.map(set => ({ ...set, w: rate === 1 ? set?.w || 0 : nearest((set?.w || 0) * rate, unit) })), sets = all.filter(lifted), [first] = sets
    if (!first) continue                    // 1 lb is 0 kg
    const reps = asked > 0 ? asked : first.r
    // Without an answer nothing is assumed to have been left; in a ready-made plan as much as was asked, if the reps were
    // made. Otherwise a lighter week would leave its weight behind for good.
    const low = entry.target?.repsMin || entry.target?.reps || 0, planned = set => (leave != null && set.r >= low ? entry.target?.left ?? 0 : 0)
    const left = set => spare(set.rir ?? (set.rpe != null ? Math.max(0, 10 - set.rpe) : planned(set)))
    const found = weightOf(Math.max(...sets.map(set => strength(set.w, set.r + left(set)))), reps + goal)
    if ((Date.parse(today) - Date.parse(workout.d)) / 86_400_000 > BREAK_DAYS) {
      const weight = loadable(Math.min(found * AFTER_BREAK, first.w), first.w, unit, first.w)
      return { weight, why: [weight < first.w ? 'A little lighter after your break.' : 'Based on your last workout.'] }
    }
    // Who managed everything does not get less, and more if the first set was easy. When more should be left than last
    // time, as in a lighter week, it may be less. A plan waits with a step that is large for the weight, 10 to 12.5 kg.
    const managed = managedAll(entry.target, all, first, reps, leave), easier = goal > (entry.target?.left ?? SPARE)
    const step = stepFor(first.w, unit), more = left(first) > goal && first.r >= reps && (leave == null || step <= first.w * (FASTEST - 1) + 1e-9)
    const least = !managed || easier ? 0 : more ? first.w + step : first.w
    const wanted = light ? Math.min(found, first.w) : Math.max(found, least), most = wanted <= first.w ? first.w : fastest(Math.max(...sets.map(set => set.w)), unit)
    const weight = loadable(wanted, most, unit, first.w)
    return { weight, heavier: leave == null ? undefined : weight > first.w, why: [weight > first.w && managed ? 'Last time was easy, so a little more today.' : 'Based on your last workout.'] }
  }
  return { weight: null, why: ['First time: pick a weight you can lift easily.'] }
}

// Gives each exercise of a new workout its first weight, and the reason, which is shown until a set is done.
export function fillFirst(S, entries, unit, today) {
  return entries.map(entry => {
    if (!findsWeight(entry.target) || !entry.sets.length) return entry
    const find = reps => firstWeight(S, entry.id, reps, unit, today, entry.target.left, entry.target.light), low = find(entry.sets[0].r)
    // In a ready-made plan the reps start again at the low number only with more weight (see climb in progression.js).
    const top = !low.heavier && low.weight ? entry.plan?.top : null, { weight, why } = top ? find(top) : low
    return { ...entry, plan: { kind: 'auto', why }, sets: entry.sets.map((set, i) => ({ ...set, ...(top && { r: top }), w: i ? 0 : weight || 0 })) }
  })
}

// Fills in the set after one that was logged. One that is done already keeps its weight, and those behind it have theirs
// from that one. Without an answer the weight stays the same. `leave`: the target's `left`, if it has one.
export function fillNext(sets, i, unit, leave) {
  const next = sets[i + 1]
  if (next && !next.done) next.w = nextWeight(sets[i], next.r, unit, leave) ?? (sets[i].w || next.w)
}
