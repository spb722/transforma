// Swapping in one's own plan, without a trainer: two days trade places, and an exercise is replaced for one day or for good.
// Pure. The app and the website have the same file; only the name of one import differs. The functions that change something change the draft `s`.
import { shiftDay } from './coaching/schedule.js'
import { isCardio } from './exercises.js'
import { todayISO } from './format.js'
import { defaultConfig, effectiveRoutineId, weeklyRoutineId } from './history.js'
import { programState } from './ready-plans.js'

const mondayOf = iso => shiftDay(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7))
const found = (S, id) => S.routines.find(routine => routine.id === id) || null
// The workout of a date, or null: what was moved there by hand, otherwise the plan, otherwise the week.
export const routineOn = (S, iso, today = todayISO()) => found(S, effectiveRoutineId(S, iso, today))
const finished = (S, iso, routine) => S.workouts.some(w => w.d === iso && w.routineId === routine.id)

/* ---------- two days ---------- */
/* The dates that `iso` can trade places with, as [{ iso, routine }], routine null for rest: seven days from today on, or those of
   its week when that is a later one. Nothing in the past, no workout that is done already, and none across the start of a plan. */
export function daysToSwap(S, iso, today = todayISO()) {
  const here = routineOn(S, iso, today)
  if (iso < today || (here && finished(S, iso, here))) return []
  const from = mondayOf(iso) > today ? mondayOf(iso) : today, start = programState(S, today, today)?.state === 'soon' ? S.program.start : ''
  return [0, 1, 2, 3, 4, 5, 6].map(n => shiftDay(from, n)).map(day => ({ iso: day, routine: routineOn(S, day, today) }))
    .filter(({ iso: day, routine }) => day !== iso && (day < start) === (iso < start) && routine?.id !== here?.id && !(routine && finished(S, day, routine)))
}
// Only these two dates change. What was swapped inside a workout for its one day goes along.
export function swapDays(s, a, b, today = todayISO()) {
  const [onA, onB] = [a, b].map(iso => routineOn(s, iso, today))
  if (a === b || onA?.id === onB?.id) return
  for (const [iso, routine] of [[a, onB], [b, onA]]) {
    delete s.dayPlan[iso]
    // Back where the plan has it: then nothing has to be remembered.
    if (found(s, weeklyRoutineId(s, iso, today))?.id !== routine?.id) s.dayPlan[iso] = routine?.id || 'rest'
  }
  for (const [routine, was, is] of [[onA, a, b], [onB, b, a]]) for (const e of routine?.ex || []) if (e.once?.d === was) e.once = { ...e.once, d: is }
}
/* Another workout for a date, while one is open: true when the person has to say first what happens to the open one. A trainer's
   stays as it is. */
export const mustAsk = (S, iso, routineId, today = todayISO()) => iso === today && !!S.active && !S.active.assignedSessionId && S.active.routineId !== (routineId || null)

/* ---------- one exercise ---------- */
// An exercise of the full list as an option like those of `swapsFor`: where the plans let the app find its weight, here too.
export const asOption = (plans, id) => ({ id, ...(plans.some(plan => plan.routines.some(routine => routine.ex.some(e => e.id === id && e.autoWeight))) && { autoWeight: true }) })
/* `option` in the place of `ex`. Sets, reps, rest and the pair stay. A weight that was typed in, its step
   and a note belong to the old exercise. Between cardio and the rest nothing but the number of sets and the rest can stay. */
function inPlaceOf(ex, { id, autoWeight, why }) {
  const { once, weight, inc, notes, autoWeight: _, why: __, ...kept } = ex, { sg, restSec, sets } = kept, other = isCardio(id) !== isCardio(ex.id)
  return { ...(other ? { ...defaultConfig(id), sets, ...(sg && { sg }), ...(restSec != null && { restSec }) } : kept), id, ...(autoWeight && { autoWeight }), ...(why && { why }) }
}
// The exercise at `index` is the one with the id `was`, or the workout changed meanwhile (another device) and nothing happens.
const change = (s, routineId, index, was, fn) => { const ex = found(s, routineId)?.ex, e = ex?.[index]; if (e && e.id === was) ex[index] = fn(e) }
// For good: every week.
export const swapAlways = (s, routineId, index, was, option) => change(s, routineId, index, was, e => inPlaceOf(e, option))
/* Only on the date `d`. The workout keeps its own exercise, and `exercisesFor` gives the other one on that date, in the same
   pair. The pair is not kept here as well: it can change until then. */
export function onceFor(ex, option, d) {
  const { sg, ...other } = inPlaceOf(ex, option)
  return { ...ex, once: { d, ex: other } }
}
export const swapOnce = (s, routineId, index, was, option, iso) => change(s, routineId, index, was, e => onceFor(e, option, iso))
export const bringBack = (s, routineId, index, was) => change(s, routineId, index, was, ({ once, ...e }) => e)
// The exercise that stands in for `ex` on a date, or null.
export const standIn = (ex, iso) => (ex.once && ex.once.d === iso && ex.once.ex?.id ? ex.once.ex : null)
