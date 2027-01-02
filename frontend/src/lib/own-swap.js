// Swapping in one's own plan, without a trainer: two days trade places, and an exercise is replaced for one day or for good.
// Pure. The app and the website have the same file; only the name of one import differs. The functions that change something change the draft `s`.
import { shiftDay } from './coaching/schedule.js'
import { isCardio } from './exercises.js'
import { todayISO } from './format.js'
import { defaultConfig, effectiveRoutineId, weeklyRoutineId } from './history.js'
import { programState } from './ready-plans.js'
import { same } from './state.js'

const mondayOf = iso => shiftDay(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7))
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value)
// The exercise that stands in for `ex` on a date, or null.
export const standIn = (ex, iso) => (isMap(ex.once) && typeof ex.once[iso]?.id === 'string' ? ex.once[iso] : null)
function putOnce(ex, iso, other) {
  const { [iso]: _, ...rest } = isMap(ex.once) ? ex.once : {}
  if (other) rest[iso] = other
  if (Object.keys(rest).length) ex.once = rest
  else delete ex.once
}
// To another date, as it is.
export const moveOnce = (ex, from, to) => { const other = standIn(ex, from); if (other) { putOnce(ex, from); putOnce(ex, to, other) } }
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
  // In its last week a plan can go on or be over only because of the other date. Then it is remembered after all.
  for (const [iso, routine] of [[a, onB], [b, onA]]) if (routineOn(s, iso, today)?.id !== routine?.id) s.dayPlan[iso] = routine?.id || 'rest'
  for (const [routine, was, is] of [[onA, a, b], [onB, b, a]]) for (const e of routine?.ex || []) {
    moveOnce(e, was, is)
  }
}
/* Whether trading `iso` with any of `days` leaves every other day alone. It does not when a week of a plan whose workouts take
   turns loses its last one: then that week does not count, and the later ones get the other row. */
export function onlyTwo(S, iso, days, today = todayISO()) {
  const all = Array.from({ length: 21 }, (_, n) => shiftDay(today, n)), on = s => all.map(day => routineOn(s, day, today)?.id), now = on(S)
  return days.every(({ iso: to }) => {
    const s = { ...S, dayPlan: { ...S.dayPlan }, routines: S.routines.map(routine => ({ ...routine, ex: (routine.ex || []).map(e => ({ ...e })) })) }
    swapDays(s, iso, to, today)
    return on(s).every((id, n) => id === now[n] || all[n] === iso || all[n] === to)
  })
}
/* The same with what the person saw, { iso, routine } twice. The dates are written down first: an open workout that was saved just
   now counts for the plan, and can have given them other ones. */
export function trade(s, from, to, today = todayISO()) {
  for (const { iso, routine } of [from, to]) s.dayPlan[iso] = routine?.id || 'rest'
  swapDays(s, from.iso, to.iso, today)
}
/* What takes a trade back: for each date what S.dayPlan has now (`was`) and had before (`is`), and the same for the exercises that
   stand in on these dates. `takeBack` changes the draft; what is something else again by then stays. */
export const backFrom = (now, before, dates) => ({
  days: dates.map(iso => ({ iso, was: now.dayPlan[iso], is: before.dayPlan[iso] })),
  once: before.routines.flatMap(({ id, ex }) => (ex || []).flatMap((e, at) => dates.map(iso => ({ id, at, ex: e.id, iso, was: standIn(found(now, id)?.ex?.[at] || {}, iso), is: standIn(e, iso) }))))
    .filter(({ was, is }) => !same(was, is))
})
export function takeBack(s, { days, once }) {
  for (const { iso, was, is } of days) if (s.dayPlan[iso] === was) { if (is) s.dayPlan[iso] = is; else delete s.dayPlan[iso] }
  for (const { id, at, ex, iso, was, is } of once) {
    const e = found(s, id)?.ex?.[at]
    if (e?.id === ex && same(standIn(e, iso), was)) putOnce(e, iso, is)
  }
}
/* The dates from `today` on that traded places with `iso`, itself first: each has what the plan gives the next one, and the last
   one what it gives `iso`. Mostly two, more when one of them was traded again. Null without such a ring, or when one is done. */
function ringOf(S, iso, today) {
  const usual = {}, { dayPlan } = S
  for (const day of Object.keys(dayPlan).sort()) {
    if (day < today || day < shiftDay(iso, -13) || day > shiftDay(iso, 13) || finished(S, day, { id: dayPlan[day] })) continue
    const id = found(S, weeklyRoutineId(S, day, today))?.id || 'rest'
    if (id !== dayPlan[day]) usual[day] = id
  }
  const go = ring => {
    const has = dayPlan[ring.at(-1)]
    if (ring.length > 1 && has === usual[iso]) return ring
    if (ring.length === 7) return null
    for (const day of Object.keys(usual)) if (usual[day] === has && !ring.includes(day)) { const all = go([...ring, day]); if (all) return all }
    return null
  }
  return usual[iso] ? go([iso]) : null
}
// The date that `iso` traded places with, when it was only these two, or null.
export function partnerOf(S, iso, today = todayISO()) {
  const ring = ringOf(S, iso, today)
  return ring?.length === 2 ? ring[1] : null
}
// Every trade from today on goes back, or only those of the workout `id`. Before the days of a plan change, it stops, or a workout is deleted.
export function untrade(s, id, today = todayISO()) {
  for (const iso of Object.keys(s.dayPlan)) if (!id || s.dayPlan[iso] === id) for (const day of ringOf(s, iso, today)?.slice(1) || []) swapDays(s, iso, day, today)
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
  return { ...(other ? { ...defaultConfig(id), ...(sets != null && { sets }), ...(sg && { sg }), ...(restSec != null && { restSec }) } : kept), id, ...(autoWeight && { autoWeight }), ...(why && { why }) }
}
// The exercise at `index` is the one with the id `was`, or the workout changed meanwhile (another device) and nothing happens.
const change = (s, routineId, index, was, fn) => { const ex = found(s, routineId)?.ex, e = ex?.[index]; if (e && e.id === was) ex[index] = fn(e) }
// For good: every week.
export const swapAlways = (s, routineId, index, was, option) => change(s, routineId, index, was, e => inPlaceOf(e, option))
/* Only on the date `d`: `once` = { date: exercise }. The workout keeps its own exercise, and `exercisesFor` gives the other one on that
   date, in the same pair. The pair is not kept here as well: it can change until then. Dates that are over are dropped. After one that
   stands in there already, sets and reps stay as they were on that date. */
export function onceFor(ex, option, d, today = todayISO()) {
  const there = standIn(ex, d), from = there && isCardio(there.id) === isCardio(option.id) ? there : ex
  const { sg, ...other } = inPlaceOf(from, option), coming = Object.entries(isMap(ex.once) ? ex.once : {}).filter(([day]) => day >= today)
  return { ...ex, once: { ...Object.fromEntries(coming), [d]: other } }
}
// How one set is done. These belong together: with only one of them changed a range could end below its start.
const HOW = ['mode', 'reps', 'repsMin', 'sec', 'most', 'min', 'speed'], howOf = (e, key) => e[key] ?? (key === 'mode' ? 'reps' : undefined)
/* `ex` after its numbers were changed, with the ones that stand in for `was` on their dates. They get the new numbers as well, but where
   a number was typed in for that date only, it stays. */
export function keepOnce({ once: _, ...ex }, was, today = todayISO()) {
  const once = Object.keys(isMap(was.once) ? was.once : {}).filter(d => d >= today && standIn(was, d)).map(d => {
    const other = { ...standIn(was, d) }, { sg, ...then } = inPlaceOf(was, other), { sg: _sg, ...now } = inPlaceOf(ex, other)
    const how = HOW.every(key => same(howOf(then, key), howOf(other, key)))
    for (const key of Object.keys({ ...then, ...now })) if (HOW.includes(key) ? how : same(then[key], other[key])) { if (now[key] == null) delete other[key]; else other[key] = now[key] }
    return [d, other]
  })
  return { ...ex, ...(once.length && { once: Object.fromEntries(once) }) }
}
export const swapOnce = (s, routineId, index, was, option, iso, today) => change(s, routineId, index, was, e => onceFor(e, option, iso, today))
export const bringBack = (s, routineId, index, was, iso) => change(s, routineId, index, was, e => { putOnce(e, iso); return e })
// An exercise of one's own that was deleted stands in nowhere any more.
export const dropStandIn = (ex, id) => { for (const d of Object.keys(isMap(ex.once) ? ex.once : {})) if (standIn(ex, d)?.id === id) putOnce(ex, d) }
