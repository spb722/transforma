// The days of the week and the routines on them, also while a ready-made plan runs (lib/ready-plans.js).
import { shiftDay } from './coaching/schedule.js'
import { isoOf } from './format.js'
import { effectiveRoutineId, weeklyRoutineId } from './history.js'
import { bringBack, onceFor, routineOn, standIn, untrade } from './own-swap.js'
import { changeDays, programState, startProgram, startToday, stopProgram } from './ready-plans.js'

const WEEK = [1, 2, 3, 4, 5, 6, 0]                                    // as in S.week, from Monday on
const isOfPlan = (S, id) => Object.values(S.program.routines).includes(id)
const mondayOf = iso => shiftDay(iso, -((new Date(`${iso}T12:00:00`).getDay() + 6) % 7))
const dateIn = (day, iso) => shiftDay(mondayOf(iso), WEEK.indexOf(day))

// The first workout of a ready-made plan while its day is still to come: { iso, routine }, otherwise null.
export function firstWorkout(S, today) {
  const now = programState(S, today, today)
  if (!now || now.state === 'done' || now.workouts) return null
  const { start } = S.program, on = iso => S.routines.find(r => r.id === effectiveRoutineId(S, iso, today) && isOfPlan(S, r.id))
  const iso = Array.from({ length: 14 }, (_, i) => shiftDay(start, i)).find(on) || start
  return iso > today ? { iso, routine: on(iso) } : null
}
/* The Monday of the week that Home and the page Plan open on: this one, or while the first workout of a plan is still to
   come and nothing of one's own is planned in this one, the week of that workout. What is put on a free day of the weeks
   of the plan is not of this week, so nothing jumps back after a tap. */
export function shownWeek(S, today) {
  const first = firstWorkout(S, today)?.iso
  const own = first && WEEK.some(day => {
    const id = effectiveRoutineId(S, dateIn(day, today), today)
    return id && !isOfPlan(S, id)
  })
  return mondayOf(first && !own ? first : today)
}

/* That week. Without a ready-made plan every week is the same; with one the workouts can take turns, nothing of it is
   planned before it starts or after its end, and a day changed for this week counts. ofPlan: the day belongs to the plan;
   a day before the start belongs to one's own week, also one that the plan will have. */
export function weekRows(S, now = new Date()) {
  const today = isoOf(now), program = programState(S, today, today), shown = shownWeek(S, today)
  return WEEK.map(day => {
    const iso = dateIn(day, shown), id = (program ? effectiveRoutineId : weeklyRoutineId)(S, iso, today)
    return {
      day, routine: S.routines.find(r => r.id === id) || null,
      ofPlan: !!program && isOfPlan(S, S.week[day]) && !(program.state === 'soon' && iso < S.program.start)
    }
  })
}
/* What can be put on a day. The workouts of a ready-made plan stay on the days of the plan: on another one the rules
   would count it as one more day, and give it and the days after it other workouts. */
export function choicesFor(S, now = new Date()) {
  const today = isoOf(now)
  return programState(S, today, today) ? S.routines.filter(r => !isOfPlan(S, r.id)) : S.routines
}
/* Gives a day of the week a routine, or rest, so that the row of weekRows says the same afterwards. Before a ready-made
   plan starts, its `before` is the week that counts, and what is one's own in S.week comes after that. In the week it
   started in, the days before it are both: one's own ones and days of the weeks to come. */
export function setDay(s, day, id, now = new Date()) {
  if (id && !s.routines.some(r => r.id === id)) return
  const today = isoOf(now), program = programState(s, today, today), iso = dateIn(day, shownWeek(s, today)), early = !!program && iso < s.program.start
  const later = !early || program.state !== 'soon' || (s.week[day] && !isOfPlan(s, s.week[day]))
  for (const week of [early && s.program.before, later && s.week].filter(Boolean)) {
    if (id) week[day] = id
    else delete week[day]
  }
  // Put on a day of the weeks of a plan that waits: the same day before it stays free.
  const { before } = program ? s.program : {}
  if (program?.state === 'soon' && !early && !s.routines.some(r => r.id === before[day])) {
    if (id) before[day] = null
    else delete before[day]
  }
  if (program) delete s.dayPlan[iso]
  // The first workout of a plan that runs can be next week. Then the same day of this week stays free.
  const near = dateIn(day, today)
  if (program?.state === 'on' && id && today <= near && near < iso) s.dayPlan[near] ??= 'rest'
}
/* Other days for a plan, its end, and another one in its place. Days that traded places go back first: otherwise an own workout that
   took part would stand on both dates. What was swapped before the plan starts is of one's own week, and stays. */
export const allBack = (s, today = isoOf(new Date())) => { if (programState(s, today, today)) untrade(s, undefined, today > s.program.start ? today : s.program.start) }
export const otherDays = (s, days, now = new Date()) => { allBack(s, isoOf(now)); follow(s, isoOf(now), () => changeDays(s, days, isoOf(now))) }
export const endPlan = (s, now = new Date()) => { allBack(s, isoOf(now)); stopProgram(s) }
export const beginPlan = (s, plan, options, now = new Date()) => { allBack(s, isoOf(now)); startProgram(s, plan, options) }
// "Start today instead".
export const beginToday = (s, now = new Date()) => follow(s, isoOf(now), () => startToday(s, isoOf(now)))
/* `change` gives the workouts of a plan other dates. An exercise that stands in on one date goes along when its workout is not on
   that date any more: to the next date that has it. */
function follow(s, today, change) {
  const on = (iso, id) => routineOn(s, iso, today)?.id === id, days = Array.from({ length: 21 }, (_, i) => shiftDay(today, i))
  const had = s.routines.flatMap(({ id, ex }) => days.filter(iso => on(iso, id)).flatMap(iso => (ex || []).flatMap((e, at) => (standIn(e, iso) ? [{ id, at, iso }] : []))))
  change()
  for (const { id, at, iso } of had) {
    const ex = s.routines.find(routine => routine.id === id)?.ex, to = ex && !on(iso, id) && days.find(day => on(day, id) && !standIn(ex[at], day))
    if (!to) continue
    ex[at] = onceFor(ex[at], standIn(ex[at], iso), to, today)
    bringBack(s, id, at, ex[at].id, iso)
  }
}
/* The day of a workout of a ready-made plan stays in the week: the plan gives its days their workouts in order, so without
   it the days after it would get other ones. A day whose workout is gone is a rest day. With its last workout the plan ends. */
export function deleteRoutine(s, id, now = new Date()) {
  const today = isoOf(now), ofPlan = !!programState(s, today, today) && isOfPlan(s, id), left = s.routines.filter(r => r.id !== id)
  const last = ofPlan && !programState({ ...s, routines: left }, today, today)
  // A workout that traded places goes back first. Otherwise the other one would stand on both dates.
  if (last) return endPlan(s, now)
  untrade(s, id, today)
  s.routines = left
  for (const days of ofPlan ? [s.dayPlan] : [s.week, s.dayPlan]) for (const key of Object.keys(days || {})) if (days[key] === id) delete days[key]
}
