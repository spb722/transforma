/* Ready-made plans for people without a trainer: which one fits, and what a started one says for a day.
   The website, the app and the server have the same file, so it imports nothing. Starting a plan puts its
   workouts among the person's own and one key, `program`, beside them: how the weeks run. Which week it is
   follows from the finished workouts. English words here are put through `t` by the screens. */

/* ---------- choosing ---------- */
export const LEVELS = [
  { id: 'new', label: 'Not yet', sub: 'Or I don’t know the exercises', name: 'No experience' },
  { id: 'beginner', label: 'Less than 6 months', sub: 'Or I’m coming back after a long break', name: 'Beginner' },
  { id: 'intermediate', label: '6 months to 2 years', sub: 'About twice a week or more', name: 'Intermediate' },
  { id: 'advanced', label: 'More than 2 years', sub: 'Without long breaks', name: 'Advanced' }
]
export const PLACES = [
  { id: 'gym', label: 'In a gym', sub: 'Machines, barbells and dumbbells', name: 'Gym' },
  { id: 'dumbbells', label: 'At home with dumbbells', sub: 'A chair or bench helps', name: 'Dumbbells at home' },
  { id: 'none', label: 'Without weights', sub: 'At home. You need a bar or rail to pull on', name: 'No weights' }
]
export const GOALS = [
  { id: 'lose', label: 'Lose fat' },
  { id: 'gain', label: 'Build muscle' },
  { id: 'fit', label: 'Get stronger and fitter' },
  { id: 'keep', label: 'Stay healthy' }
]
const forOlder = plan => /50/.test(plan.name + plan.short) || plan.id.includes('gentle')
export const FILTERS = [
  { id: 'all', label: 'All', fits: () => true },
  { id: 'lose', label: 'Lose fat', fits: plan => plan.goals.includes('lose') },
  { id: 'gain', label: 'Build muscle', fits: plan => plan.goals.includes('gain') },
  { id: 'strength', label: 'Strength', fits: plan => plan.kind === 'strength' },
  { id: 'ppl', label: 'Push, pull, legs', fits: plan => ['push-pull-legs', 'push-pull'].includes(plan.kind) },
  { id: 'short', label: 'Up to 30 minutes', fits: plan => plan.minutes <= 30 },
  { id: 'home', label: 'At home', fits: plan => plan.place !== 'gym' },
  { id: 'fifty', label: '50 and older', fits: forOlder }
]
const levelOf = id => LEVELS.findIndex(level => level.id === id)

// Level and place count most, then the days and the goal. Beginners get full body before push, pull, legs.
function distance(plan, { level, place, days, goal }) {
  const elsewhere = place === 'gym' ? 60 : plan.place === 'none' ? 110 : 300
  return Math.abs(levelOf(plan.level) - levelOf(level)) * 100 + (plan.place === place ? 0 : elsewhere) + Math.abs(plan.days - days) * 10
    + (plan.goals[0] === goal ? 0 : plan.goals.includes(goal) ? 3 : 8) + (forOlder(plan) ? 5 : 0)
    + (plan.level === 'beginner' && plan.kind === 'push-pull-legs' ? 6 : 0) - (plan.kind === 'upper-lower' ? 1 : 0)
}
export const rank = (plans, answers) => [...plans].sort((a, b) => distance(a, answers) - distance(b, answers))

const MADE_FOR = { new: 'it’s made for new people', beginner: 'it’s made for beginners', intermediate: 'it’s made for the intermediate level', advanced: 'it’s made for the advanced level' }
const USES = { gym: 'it needs a gym', dumbbells: 'it needs dumbbells', none: 'it uses no weights' }
const MADE_TO = { lose: 'it’s made for “Lose fat”', gain: 'it’s made for “Build muscle”', fit: 'it’s made for “Get stronger and fitter”', keep: 'it’s made for “Stay healthy”' }
// Each part is a list for t(...part).
export const differences = (plan, { level, place, days, goal }) => [
  plan.level !== level && [MADE_FOR[plan.level]],
  plan.place !== place && [USES[plan.place]],
  plan.days !== days && ['it has {0} days, not {1}', plan.days, days],
  !plan.goals.includes(goal) && [MADE_TO[plan.goals[0]]]
].filter(Boolean)

/* Up to 4 exercises for the same muscle, logged the same way, from plans of the same place: the own level first, then
   the lower ones, then one level higher, which then come with that `level`. `here`: ids already in the workout. `known`: all exercises by id. */
export function swapsFor(plans, planId, ex, here, known) {
  const plan = plans.find(one => one.id === planId), out = new Map()
  if (!plan || !known[ex.id]) return []
  const own = levelOf(plan.level), harder = one => levelOf(one.level) > own
  const near = plans.filter(one => one.place === plan.place && levelOf(one.level) <= own + 1).sort((a, b) => harder(a) - harder(b) || levelOf(b.level) - levelOf(a.level))
  for (const one of near) for (const other of one.routines.flatMap(routine => routine.ex)) {
    if (other.id === ex.id || here.includes(other.id) || out.has(other.id) || other.mode !== ex.mode || known[other.id]?.tg !== known[ex.id].tg) continue
    out.set(other.id, { id: other.id, ...(other.autoWeight && { autoWeight: true }), ...(other.why && { why: other.why }), ...(harder(one) && { level: one.level }) })
  }
  return [...out.values()].slice(0, 4)
}

/* ---------- days ---------- */
// Counted at noon in UTC, so a change to summer time or another time zone never moves one.
const DAY = 86_400_000
const at = iso => Date.parse(`${iso}T12:00:00Z`)
const isDay = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && at(value) > 0
const later = (iso, days) => new Date(at(iso) + days * DAY).toISOString().slice(0, 10)
const weekday = iso => new Date(at(iso)).getUTCDay()                   // 0 is Sunday, as in S.week
const mondayOf = iso => later(iso, -((weekday(iso) + 6) % 7))
const fromMonday = (a, b) => ((Number(a) + 6) % 7) - ((Number(b) + 6) % 7)
function here() {
  const now = new Date(), two = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/* ---------- a started plan ---------- */
const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const list = value => (Array.isArray(value) ? value : [])
const whole = (value, least, most) => Number.isInteger(value) && value >= least && value <= most
const isPhase = phase => isMap(phase) && list(phase.weeks).length === 2 && phase.weeks.every(Number.isInteger) && typeof phase.name === 'string' && typeof phase.say === 'string'
  && whole(phase.sets, 0, 9) && whole(phase.left, 0, 9)
const isRow = row => Array.isArray(row) && row.length > 0 && row.every(key => typeof key === 'string')

// From a backup or another device anything can come. Broken data is the same as no plan.
export const soundProgram = p => isMap(p) && [p.id, p.name].every(text => typeof text === 'string' && text) && isDay(p.start)
  && (p.minutes == null || whole(p.minutes, 1, 600)) && whole(p.days, 1, 7) && whole(p.weeks, 1, 104) && isMap(p.routines) && Object.values(p.routines).every(id => typeof id === 'string' && id)
  && (p.alternate == null || (list(p.alternate).length > 0 && p.alternate.every(isRow))) && Array.isArray(p.lighter) && p.lighter.every(Number.isInteger)
  && Array.isArray(p.phases) && p.phases.every(isPhase) && Array.isArray(p.next) && p.next.every(id => typeof id === 'string')
  && isRow(p.row) && isMap(p.before) && (p.moved == null || isMap(p.moved))

const idsOf = program => Object.values(program.routines)
/* The one place that says whether a plan is active: it is sound, and one of its workouts still exists and
   stands in the week. So whatever replaces the week (Coach, an import, deleting workouts) ends the plan. */
function active(S) {
  const p = S?.program
  if (!soundProgram(p) || !isMap(S.week)) return null
  const ids = idsOf(p), there = new Set(list(S.routines).map(routine => routine?.id).filter(id => ids.includes(id)))
  const days = Object.keys(S.week).filter(day => /^[0-6]$/.test(day) && ids.includes(S.week[day])).sort(fromMonday)
  return days.some(day => there.has(S.week[day])) ? { ...p, there, weekdays: days } : null
}
// The workout of a day in week `week`. undefined: not a day of the plan. null: its workout was deleted.
function workoutOn(S, p, week, iso) {
  const day = String(weekday(iso)), place = p.weekdays.indexOf(day)
  if (place < 0) return undefined
  const fits = row => p.weekdays.some((_, i) => p.there.has(p.routines[row[i % row.length]]))
  // Without a workout left for its days a row is skipped, or its week would never be trained and the plan stand still.
  const rows = p.alternate, turns = rows?.map((_, i) => rows[(week - 1 + i) % rows.length]), row = turns?.find(fits) || turns?.[0]
  const id = row ? p.routines[row[place % row.length]] : S.week[day]
  return p.there.has(id) ? id : null
}
const theirs = (S, p) => list(S.workouts).filter(w => isMap(w) && idsOf(p).includes(w.routineId) && isDay(w.d) && w.d >= p.start
  && list(w.entries).some(entry => list(entry?.sets).some(set => set?.done)))

/* The week of a day. A week counts when a workout of the plan was finished in it, so nobody falls behind.
   Weeks to come are shown as if each is trained; this one only while it can be. */
function standing(S, p, iso, today) {
  const first = mondayOf(p.start), monday = mondayOf(iso) < first ? first : mondayOf(iso), now = mondayOf(today)
  const workouts = theirs(S, p), trained = new Set(workouts.map(w => mondayOf(w.d)))
  const from = later(now, 7) > first ? later(now, 7) : first
  // A day that was changed by hand counts with what it has now, as it does in `done`.
  const by = (day, otherwise) => { const ov = S.dayPlan?.[day]; return ov && (ov === 'rest' || list(S.routines).some(routine => routine?.id === ov)) ? idsOf(p).includes(ov) : otherwise() }
  const canTrain = [0, 1, 2, 3, 4, 5, 6].map(n => later(now, n)).some(day => day >= today && day >= p.start && by(day, () => p.weekdays.includes(String(weekday(day)))))
  const week = 1 + [...trained].filter(day => day < monday && day < now).length
    + (now < monday && now >= first && (trained.has(now) || canTrain) ? 1 : 0) + Math.max(0, Math.round((at(monday) - at(from)) / (7 * DAY)))
  const planned = [0, 1, 2, 3, 4, 5, 6].map(n => later(monday, n)).filter(day => day >= p.start && by(day, () => workoutOn(S, p, week, day))).length
    // One that was done before its day got another workout is there besides.
    + workouts.filter(w => mondayOf(w.d) === monday && S.dayPlan?.[w.d] && S.dayPlan[w.d] !== w.routineId).length
  const done = workouts.filter(w => mondayOf(w.d) === monday).length
  return { week, planned, done, workouts, over: week > p.weeks || (week === p.weeks && planned > 0 && done >= planned) }
}
const phaseOf = (p, week) => p.phases.find(({ weeks: [from, to] }) => week >= from && week <= to) || null

/* What the plan says on a day, or null without an active one. `today` is the person's own date; the clock of
   the server can be a day off, so it has to pass it. `done` and `planned` are workouts of that week. */
export function programState(S, iso, today = here()) {
  const p = active(S)
  if (!p) return null
  const { week, planned, done, workouts, over } = standing(S, p, iso, today), number = Math.min(week, p.weeks)
  return {
    state: iso < p.start ? 'soon' : over ? 'done' : 'on', week: number, of: p.weeks, phase: phaseOf(p, number), light: !over && p.lighter.includes(number),
    done, planned, workouts: workouts.length, total: p.days * p.weeks
  }
}
// The workout the plan has for a day. undefined: the plan has no say. null: rest.
export function programRoutineId(S, iso, today = here()) {
  const p = active(S)
  if (!p) return undefined
  const day = weekday(iso)
  // null in `before`: what stands in the week on that day is for the weeks of the plan only.
  if (iso < p.start) return (p.before[day] === null ? [] : [p.before[day], S.week[day]]).find(id => !idsOf(p).includes(id) && list(S.routines).some(routine => routine?.id && routine.id === id)) ?? null
  if (!p.weekdays.includes(String(day))) return undefined
  const { week, over } = standing(S, p, iso, today)
  return over ? null : workoutOn(S, p, week, iso)
}

/* An exercise can have another one in its place on a date: `once` = { date: exercise } (lib/own-swap.js). From a backup or another
   device anything can come: without a readable one the exercise itself counts. `once` never goes into a workout. */
const onDate = (all, iso) => (all.some(e => e?.once) ? all.map(({ once, ...e }) => (typeof once?.[iso]?.id === 'string' ? { ...once[iso], ...(e.sg && { sg: e.sg }) } : e)) : all)
const EASY = 4                                                        // reps to leave in a lighter week
/* A workout's exercises with the sets and `left` of the week, and `light` in a lighter one. Main exercises, with
   3 minutes of rest or more, get the extra sets of a phase; of a pair the first one decides, so both keep the same number. */
export function exercisesFor(S, routine, iso, today = here()) {
  const p = active(S), all = onDate(list(routine?.ex), iso)
  if (!p || !idsOf(p).includes(routine?.id)) return all
  const week = Math.min(standing(S, p, iso, today).week, p.weeks), light = p.lighter.includes(week), phase = phaseOf(p, week)
  let main = false
  return all.map((e, i) => {
    if (!e.sg || all[i - 1]?.sg !== e.sg) main = e.restSec >= 180
    if (e.mode === 'cardio' || !(e.sets > 0)) return e
    const sets = light ? Math.ceil(e.sets / 2) : e.sets + (main && phase ? phase.sets : 0)
    return { ...e, sets, ...(e.left != null && { left: light ? EASY : phase?.left >= 3 ? phase.left : e.left }), ...(light && { light }) }
  })
}

/* ---------- starting, changing, stopping: they change the draft `s` ---------- */
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
// Days are 1 (Monday) to 7 (Sunday), as in the plans; 0 is Sunday as well.
const spread = (days, row, routines) => Object.fromEntries([...new Set(days.map(day => day % 7))].sort(fromMonday).map((day, i) => [day, routines[row[i % row.length]]]))

// Own workouts that were put on a free day while the plan ran, and which the week before it had nothing for.
function added(s) {
  const p = active(s), mine = id => !idsOf(p).includes(id) && s.routines.some(routine => routine.id === id)
  return !p ? {} : Object.fromEntries(Object.entries(s.week).filter(([day, id]) => mine(id) && !mine(p.before[day])))
}
/* Stops the plan: its workouts go, the person's own ones stay and their week comes back. `keep`: workouts of
   the plan that stay, because it starts again. Finished workouts and weights are never touched. */
export function stopProgram(s, keep = []) {
  const p = s.program, ran = active(s), since = added(s)
  s.program = null
  if (!soundProgram(p)) return
  const ids = idsOf(p)
  s.routines = s.routines.filter(routine => !ids.includes(routine.id) || keep.includes(routine.id))
  const there = new Set(s.routines.map(routine => routine.id))
  for (const [day, id] of Object.entries(s.dayPlan)) if (ids.includes(id) || (ran && id === 'rest' && day >= p.start)) delete s.dayPlan[day]
  s.dayPlan = { ...p.moved, ...s.dayPlan }
  if (ran) s.week = { ...Object.fromEntries(Object.entries(p.before).filter(([, id]) => !id || there.has(id))), ...since }
}
// The next day with a workout of the plan from its start on, as [day, workout], also when it was moved by hand.
function firstWorkout(s) {
  const { start, routines } = s.program, ids = Object.values(routines)
  const on = day => (s.dayPlan[day] ? ids.find(id => id === s.dayPlan[day]) : programRoutineId(s, day, start))
  return [0, 1, 2, 3, 4, 5, 6].map(n => later(start, n)).map(day => [day, on(day)]).find(([, id]) => id) || []
}
// Workouts that take turns: the other row first. S.week stays as it is, for older versions.
const turn = p => { if (p.alternate) p.alternate = [...p.alternate.slice(1), p.alternate[0]] }
const beginWithFirst = s => { const [, id] = firstWorkout(s); if (id && id !== s.program.routines[s.program.row[0]]) turn(s.program) }
/* Starts a plan on `days` from the day `start`, instead of the one before it. The same plan again keeps its
   workouts, with the exercises that were swapped. */
export function startProgram(s, plan, { days, start, ids = newId }) {
  const old = soundProgram(s.program) && s.program.id === plan.id ? s.program.routines : {}
  const kept = Object.fromEntries(Object.entries(old).filter(([, id]) => s.routines.some(routine => routine.id === id)))
  const since = added(s)
  stopProgram(s, Object.values(kept))
  const routines = {}
  for (const { id, name, ex } of plan.routines) {
    routines[id] = kept[id] || (typeof ids === 'function' ? ids() : ids[id])
    if (!kept[id]) s.routines.push({ id: routines[id], name, ex: ex.map(e => ({ ...e })) })
  }
  // A workout that was finished today belongs to the time before.
  const last = s.workouts.filter(w => Object.values(routines).includes(w.routineId) && w.d >= start).map(w => w.d).sort().at(-1)
  const from = last ? later(last, 1) : start, row = plan.alternate?.[0] || Object.keys(plan.week).sort(fromMonday).map(day => plan.week[day])
  // Days the person had moved belong to their own week, and come back with it.
  const moved = Object.fromEntries(Object.entries(s.dayPlan).filter(([day]) => day >= from))
  for (const day of Object.keys(moved)) delete s.dayPlan[day]
  // An own workout stays on its day if that is free in this plan too. Otherwise it comes back with the week before.
  const training = spread(days, row, routines), before = Object.fromEntries(Object.entries(s.week).filter(([day]) => !since[day] || training[day]))
  s.program = {
    id: plan.id, name: plan.name, days: plan.days, weeks: plan.weeks, minutes: plan.minutes, start: from,
    alternate: plan.alternate || null, lighter: plan.lighter, phases: plan.phases, next: plan.next, routines, row,
    before, ...(Object.keys(moved).length && { moved })
  }
  s.week = { ...since, ...training }
  beginWithFirst(s)
}
// Other days for the running plan. What was moved from today on belonged to the old ones.
export function changeDays(s, days, today = here()) {
  const p = active(s)
  if (!p) return
  const ids = idsOf(p)
  for (const [day, id] of Object.entries(s.dayPlan)) if (day >= today && (id === 'rest' ? day >= p.start : ids.includes(id))) delete s.dayPlan[day]
  s.week = { ...Object.fromEntries(Object.entries(s.week).filter(([, id]) => !ids.includes(id))), ...spread(days, p.row, p.routines) }
}
/* "Start today instead" of next Monday. Whoever taps that wants to train now, so on a day without a workout the next
   one is moved there. It is not added: nobody gets the same workout two days running. */
export function startToday(s, today = here()) {
  const p = active(s)
  if (!p || p.start <= today) return
  const moved = Object.entries(s.dayPlan).filter(([day]) => day >= today && day < p.start)
  for (const [day] of moved) delete s.dayPlan[day]
  s.program = { ...s.program, start: today, ...(moved.length && { moved: { ...p.moved, ...Object.fromEntries(moved) } }) }
  beginWithFirst(s)
  const [day, id] = firstWorkout(s)
  if (!id || day === today) return
  s.dayPlan[today] = id
  s.dayPlan[day] = 'rest'
  // Moved out of next week: this week is trained then, so next week is the second one and goes on with its next workout.
  if (mondayOf(day) > mondayOf(today)) turn(s.program)
}
// Puts one of `swapsFor` in the place of an exercise, for good. Sets, reps, rest and the pair stay, a weight typed in for the old one does not.
export function swapExercise(s, routineId, index, { id, autoWeight, why }) {
  const routine = s.routines.find(one => one.id === routineId), { autoWeight: _, why: __, once, weight, inc, ...ex } = routine?.ex[index] || {}
  if (ex.id) routine.ex[index] = { ...ex, id, ...(autoWeight && { autoWeight }), ...(why && { why }) }
}
