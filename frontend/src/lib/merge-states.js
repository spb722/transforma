// Copied from transforma_native 9b0359d with records.js, state.js and units.js. Replace all four together.
// Joining two copies of one person's data. The app and the server both run this file, so it is
// pure, uses nothing but its neighbours here, and never throws on odd data.
//
// `base` is the exact copy `local` was made from, or null. With it, a record missing on one side
// can be told apart: deleted there, or added here. Without it nothing counts as deleted.
// The result may share parts with the copies handed in, which are never changed.
import { recount } from './records.js'
import { DEF, WHOLE, clean, isMap, same, withDefaults } from './state.js'
import { inUnit } from './units.js'

const number = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const text = v => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined)

const LISTS = {
  workouts: w => text(w.id) || `${text(w.d)}|${text(w.start)}|${text(w.name)}`,
  routines: r => text(r.id) || JSON.stringify(r),
  customEx: e => text(e.id) || JSON.stringify(e),
  bodyweight: b => text(b.d) || JSON.stringify(b)
}
const MAPS = ['week', 'dayPlan', 'exWeights']
// A full order: every device must count records in the same one, also for two workouts at one time.
const byDay = (a, b) => {
  const [x, y] = text(a.d) !== text(b.d) ? [text(a.d), text(b.d)] : number(a.start) !== number(b.start) ? [number(a.start), number(b.start)] : [text(a.id), text(b.id)]
  return x < y ? -1 : x > y ? 1 : 0
}
const SORTED = ['workouts', 'bodyweight']
// Somebody would miss these if the other device's version won, so they are listed like records.
const MISSED = ['week', 'dayPlan', 'targetW', 'restSec', 'reminder', 'coach']

const records = list => (Array.isArray(list) ? list.filter(isMap) : null)
/* Records by key. What is in the list twice is dropped; two different records with one key both
   stay, and the second gets an ID of its own, or a later edit of one would remove both. */
function keyed(name, list) {
  const map = new Map(), seen = new Map(), equal = sameIn(name)
  for (const item of list || []) {
    const first = LISTS[name](item)
    let key = first, n = seen.get(first) || 1
    while (map.has(key) && !equal(map.get(key), item)) key = `${first}#${++n}`
    seen.set(first, n)
    if (!map.has(key)) map.set(key, key === first || !item.id ? item : { ...item, id: key })
  }
  return map
}

/* What is worked out from other data, or only says how a record travelled, is not an edit. Two
   workouts are the same when what the person entered is the same: correcting Monday also changes
   Wednesday's record marks, and that must not count as an edit of Wednesday. Nor does `target`,
   what the plan asked for that day: switching units rounds it to weights a gym has. */
const plain = ({ edited, ...record }) => record
const entered = ({ edited, prs, vol, assignedSync, entries, ...workout }) => (
  { ...workout, entries: Array.isArray(entries) ? entries.map(entry => (isMap(entry) ? { ...entry, target: undefined } : entry)) : entries })
const sameRecord = (a, b) => a === b || (!!a && !!b && same(plain(a), plain(b)))
const sameWorkout = (a, b) => a === b || (!!a && !!b && same(entered(a), entered(b)))
const sameIn = name => (name === 'workouts' ? sameWorkout : sameRecord)

const received = w => !!w?.assignedSessionId && (!!w.assignedReceivedAt || w.assignedSync === 'synced')
// The sets that were done, each in its place, in one form for the app's copy and the server's.
const performed = w => (records(w?.entries) || []).map(entry => {
  const sets = (records(entry.sets) || []).map(({ done, w, r, sec, min, speed, rir, rpe }) => done
    ? { w: w || undefined, r: r || undefined, sec: sec || undefined, min: min || undefined, speed: speed || undefined, rir: rir ?? undefined, rpe: rpe ?? undefined } : null)
  while (sets.length && !sets.at(-1)) sets.pop()
  return { id: entry.id, sets }
}).filter(entry => entry.sets.length)

// One value, three ways; undefined means "not there". `later` settles a change on both sides.
function pick(base, mine, theirs, later, equal = same) {
  if (equal(mine, theirs)) return same(mine, base) ? theirs : mine
  if (equal(theirs, base)) return mine
  if (equal(mine, base)) return theirs
  if (mine === undefined) return theirs                  // a change beats a deletion
  if (theirs === undefined) return mine
  return later(mine, theirs)
}
// For values without a time of their own. Without a base, an empty one gives way.
const choose = (known, base, mine, theirs, later) => {
  if (!known && (mine == null || theirs == null)) return mine ?? theirs ?? mine
  return pick(base, mine, theirs, later)
}
function mergeMap(known, base, mine, theirs, laterFor) {
  const out = []
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const value = choose(known, own(base, k), own(mine, k), own(theirs, k), laterFor(k))
    if (value !== undefined) out.push([k, value])
  }
  return Object.fromEntries(out)
}

/* Both sides changed the same record. The one edited last is kept, by the record's own time:
   `edited` (see markEdits), or `t` for a weigh-in. The other is never dropped in silence, it is
   returned as a clash. An edit by a website from before `edited` existed leaves the old time or
   none. With nothing to go by `theirs` stays: that is the server's copy, which the other devices
   already show. */
const timeOf = record => Math.max(number(record?.edited), number(record?.t))

function mergeList(name, base, mine, theirs, clashes) {
  const [b, l, r] = [base, mine, theirs].map(list => keyed(name, list))
  // The phone's order counts, unless only the server moved things or there is nothing to compare with.
  const moved = side => !same([...side.keys()].filter(k => b.has(k)), [...b.keys()].filter(k => side.has(k)))
  const order = new Set(!base || (moved(r) && !moved(l)) ? [...r.keys(), ...l.keys()] : [...l.keys(), ...r.keys()])
  const equal = sameIn(name), out = []
  for (const k of order) {
    const was = b.get(k), a = l.get(k), z = r.get(k)
    let value
    // Once the server has a trainer's result, its copy is the record.
    if (name === 'workouts' && received(z)) {
      value = z
      if (a && !received(a) && !same(performed(a), performed(z))) clashes.push({ list: name, id: k, kept: z, other: a })
    } else {
      value = pick(was, a, z, (x, y) => {
        const kept = timeOf(x) > timeOf(y) ? x : y
        clashes.push({ list: name, id: k, kept, other: kept === x ? y : x })
        return kept
      }, equal)
      // Both made the same change: the later time stays, or an edit in between would win one day.
      const at = Math.max(number(a?.edited), number(z?.edited))
      if (at && equal(a, z) && value.edited !== at) value = { ...value, edited: at }
    }
    out.push({ mine: a, theirs: z, value })
  }
  return out
}

/* Record marks and starting weights follow from the workouts, so they are counted again for every
   exercise in a workout the two sides do not agree on. A starting weight somebody set by hand
   stays, unless the joined history is heavier. By hand means that no copy holding that weight has
   it as the heaviest set of its own history. */
function settleRecords(out, rows, copies) {
  const touched = new Map()
  for (const { mine, theirs } of rows) {
    if (sameWorkout(mine, theirs)) continue
    for (const w of [mine, theirs]) for (const entry of records(w?.entries) || []) {
      if (!text(entry.id)) continue
      if (!touched.has(entry.id) || text(w.d) < touched.get(entry.id)) touched.set(entry.id, text(w.d))
    }
  }
  if (!touched.size) return
  const { workouts, own: top } = recount(out.workouts, touched, out.unit)
  out.workouts = workouts
  const weights = new Map(Object.entries(out.exWeights))
  const before = copies.map(copy => ({ weights: copy.exWeights, top: recount((records(copy.workouts) || []).sort(byDay), touched, out.unit).own }))
  const byHand = (id, value) => value && !before.some(copy => same(own(copy.weights, id)?.w, value.w) && same(copy.top.get(id)?.w, value.w))
  for (const id of touched.keys()) {
    const hand = [weights.get(id), ...before.map(copy => own(copy.weights, id))].find(value => byHand(id, value))
    const value = hand && !(top.get(id)?.w > number(hand.w)) ? hand : top.get(id)
    if (value) weights.set(id, value)
    else weights.delete(id)
  }
  out.exWeights = Object.fromEntries(weights)
}

const workoutsOf = side => Object.values(isMap(side.program?.routines) ? side.program.routines : {})
// A day of the week never points to a routine that is gone. If one side deleted it and the other
// still plans it, the routine stays.
// A plan is the exception: the day of a workout deleted from it stays, so that the others keep theirs.
function settleWeek(out, copies) {
  const here = new Set((out.routines || []).map(r => r.id)), back = [], gone = new Set()
  const has = (side, id) => (records(side.routines) || []).some(r => r.id === id)
  const deleted = new Set(workoutsOf(out).filter(id => copies.slice(0, 2).some(side => same(side.program?.routines, out.program?.routines) && !has(side, id))))
  let known = null                                       // looked through once, not for every day
  for (const [day, id] of Object.entries(out.week || {})) {
    if (!id || here.has(id) || deleted.has(id)) continue
    known ||= new Map(copies.flatMap(copy => records(copy.routines) || []).reverse().map(r => [r.id, r]))
    if (known.has(id)) { back.push(known.get(id)); here.add(id) } else gone.add(day)
  }
  if (back.length) out.routines = [...(out.routines || []), ...back]
  if (gone.size) out.week = Object.fromEntries(Object.entries(out.week).filter(([day]) => !gone.has(day)))
}

/* A started ready-made plan is `program`, its workouts and its training days in the week. If the two sides differ in
   that, all of it comes from one, the later one, and nobody is asked. The other days are the person's own and are
   joined day by day: those of the running week, and those of the week from before the plan (`before`), which comes back
   when it stops. The workouts of the other plan go; what was finished with them stays. */
function settleProgram(out, base, sides, known, later, clashes) {
  const read = (side, from) => {
    const program = (side.program === undefined ? base.program : side.program) ?? null, ids = workoutsOf({ program })     // a side without the key has no opinion
    const planned = week => Object.entries(isMap(week) ? week : {}).filter(([, id]) => id), some = (days, fits) => Object.fromEntries(days.filter(fits))
    const days = planned(side.week), training = some(days, ([, id]) => ids.includes(id)), own = some(days, ([, id]) => !ids.includes(id))
    if (Object.keys(training).length) return { program, ids, training, own, before: some(planned(program.before), () => true) }
    // Without a plan the week is the person's own. What was put on a free day while the plan of the base ran is told apart.
    const since = ([day, id]) => !!from && Object.keys(from.training).length > 0 && from.own[day] === id && from.before[day] !== id
    return { program, ids, training, own: some(days, since), before: some(days, day => !since(day)) }
  }
  const from = read(base), both = sides.map(side => read(side, from)), [mine, theirs] = both
  const running = side => Object.keys(side.training).length > 0, untouched = side => same(side.program, from.program) && same(side.training, from.training)
  const kept = untouched(mine) ? theirs : untouched(theirs) ? mine : later(mine, theirs), lost = kept === mine ? 1 : 0
  const gone = new Set(both.flatMap(side => side.ids).filter(id => !kept.ids.includes(id)))
  if (kept.program || out.program) out.program = kept.program
  if (both.some(running)) {
    const join = part => mergeMap(known, from[part], mine[part], theirs[part], () => later)
    const free = join('own'), before = join('before')
    if (running(kept)) {
      // A day the plan needs now: the own workout on it waits until the plan stops.
      for (const day of Object.keys(free)) if (kept.training[day]) before[day] ??= free[day]
      if (!same(before, kept.before)) out.program = { ...kept.program, before }
    }
    out.week = running(kept) ? { ...free, ...kept.training } : { ...free, ...before }
  }
  // Days the lost plan had put aside, and which the other side still has.
  for (const [day, id] of Object.entries(isMap(both[lost].program?.moved) ? both[lost].program.moved : {})) if (own(sides[1 - lost].dayPlan, day) === id) out.dayPlan[day] = id
  const settled = clashes.filter(({ list, id, kept, other }) => !(list === 'week' && both.some(running)) && !(list === 'routines' && gone.has(id))
    && !(list === 'dayPlan' && (gone.has(kept) || gone.has(other))))
  clashes.splice(0, clashes.length, ...settled)
  if (!gone.size) return
  out.routines = (out.routines || []).filter(({ id }) => !gone.has(id) || Object.values(out.week || {}).includes(id))
  const there = new Set(out.routines.map(({ id }) => id))
  if (isMap(out.dayPlan)) out.dayPlan = Object.fromEntries(Object.entries(out.dayPlan).filter(([, id]) => !gone.has(id) || there.has(id)))
}

/* Gives { state, clashes }. A clash is a record both sides changed: { list, id, kept, other }, where
   `kept` is in the state and `other` is not, so whoever calls this can offer it to the person.
   `list` can also be 'week', 'dayPlan', 'reminder' or 'coach' with the changed key as `id`, or
   'settings' for a single value. */
export function mergeStates(...copies) {
  const [base, local, remote] = copies.map(copy => clean(copy)), clashes = []
  if (!isMap(local) || !isMap(remote)) return { state: isMap(local) ? local : isMap(remote) ? remote : {}, clashes }
  const known = isMap(base)
  // Settings have no time of their own, only the profile's.
  const newer = number(local._ts) > number(remote._ts)
  const later = (a, b) => (newer ? a : b)
  const listed = (list, id) => (a, b) => {
    // The reminder's time zone is where each phone happens to be; nobody chose it.
    if (MISSED.includes(list === 'settings' ? id : list) && id !== 'tz') clashes.push({ list, id, kept: later(a, b), other: later(b, a) })
    return later(a, b)
  }
  const laterDay = (a, b) => (text(a?.d) !== text(b?.d) ? (text(a?.d) > text(b?.d) ? a : b) : later(a, b))
  // All in one unit first. Otherwise 100 kg logged on one device reads as 100 lb after switching
  // units on the other.
  const unitOf = state => (state?.unit === 'lb' ? 'lb' : 'kg')
  const unit = pick(unitOf(base), unitOf(local), unitOf(remote), later)
  // Without a base, settings are compared with the defaults: a new browser must not undo a choice.
  const L = inUnit(local, unit), R = inUnit(remote, unit), B = known ? inUnit(base, unit) : { ...DEF, unit }

  const out = {}
  let history = []
  for (const k of new Set([...Object.keys(L), ...Object.keys(R)])) {
    // A copy from before the ready-made plans has no such key, which is the same as no plan.
    const was = WHOLE.includes(k) ? own(B, k) ?? null : own(B, k), mine = own(L, k), theirs = own(R, k)
    if (Object.hasOwn(LISTS, k)) {
      const a = records(mine), z = records(theirs)
      // No list at all is not an empty one: that side has no opinion.
      const rows = mergeList(k, known && a && z ? records(was) : null, a, z, clashes)
      if (k === 'workouts') history = rows
      out[k] = rows.map(row => row.value).filter(Boolean)
      if (SORTED.includes(k)) out[k].sort(byDay)
    } else if (MAPS.includes(k) || (isMap(mine) && isMap(theirs) && !WHOLE.includes(k))) {
      out[k] = !isMap(theirs) ? (isMap(mine) ? mine : {}) : !isMap(mine) ? theirs
        : mergeMap(known, isMap(was) ? was : {}, mine, theirs, id => (k === 'exWeights' ? laterDay : listed(k, id)))
    } else out[k] = mine === undefined ? theirs : theirs === undefined ? mine : choose(known, was, mine, theirs, listed('settings', k))
  }
  out.unit = unit
  out.exWeights ||= {}
  settleRecords(out, history, [B, L, R])
  settleProgram(out, B, [L, R], known, later, clashes)
  settleWeek(out, [L, R, B])

  // The workout in progress never leaves the phone. If its session was finished somewhere else, it
  // is over: finishing it here as well would count it twice. Other sets logged here are a clash.
  const active = isMap(L.active) ? L.active : null
  const session = active && (active.assignedSessionId || active.id)
  const finished = session && out.workouts?.find(w => w.assignedSessionId === session || w.id === session)
  if (finished && performed(active).length && !same(performed(active), performed(finished))) {
    clashes.push({ list: 'workouts', id: text(session), kept: finished, other: active })
  }
  out.active = finished ? null : active
  out._ts = Math.max(number(local._ts), number(remote._ts))
  // The server's number for the copy this is built on.
  if ('_rev' in remote) out._rev = remote._rev
  else delete out._rev
  return { state: out, clashes }
}

/* Every edit in the app passes here before it is saved: records that differ from the last copy get
   `edited`, the time of the edit, which settles who was last when two devices change the same
   record. The website keeps fields it does not know. */
export function markEdits(before, after, now = Date.now()) {
  const out = { ...after }
  // Switching units rewrites every weight, but it is not an edit of a single workout.
  const from = after.unit && before.unit !== after.unit ? inUnit(before, after.unit) : before
  for (const name of Object.keys(LISTS)) {
    if (before[name] === after[name] || !Array.isArray(after[name])) continue
    const old = keyed(name, records(from[name])), equal = sameIn(name)
    out[name] = [...keyed(name, records(after[name]))].map(([k, item]) =>
      equal(item, old.get(k)) ? item : { ...item, edited: Math.max(now, number(old.get(k)?.edited) + 1) })
  }
  return out
}

// Belongs to the sync, not to the person: a backup leaves it out, and a restored one ignores it.
export const withoutRev = ({ _rev, ...state }) => state

const byId = (a, b) => (LISTS.workouts(a) < LISTS.workouts(b) ? -1 : 1)
const comparable = ({ active, _ts, _rev, ...rest }) => ({ ...rest, workouts: [...(records(rest.workouts) || [])].sort(byId) })
// Does the server already hold this? It lists assigned results last, so the order is ignored.
export const sameOnServer = (state, remote) => isMap(remote) && same(comparable(state), comparable(remote))

// What a sign-out would lose: finished workouts, the one in progress, and whether anything else differs.
export function unsentRecords(base, local) {
  const from = withDefaults(base), mine = withDefaults(local)
  const known = keyed('workouts', records(from.workouts)), all = keyed('workouts', records(mine.workouts))
  const workouts = [...all].filter(([k, w]) => !sameWorkout(w, known.get(k))).map(([, w]) => w)
  const rest = s => ({ ...comparable(s), workouts: null })
  return { workouts, active: mine.active || null, other: !same(rest(mine), rest(from)) || [...known.keys()].some(k => !all.has(k)) }
}

/* Guest work somebody chose to add. The account keeps its settings and its week. Gives
   { state, clashes } like mergeStates; two workouts in progress are a clash too, in the list
   'active', because only one can run. */
export function addGuestWork(account, guest) {
  const unit = account.unit || 'kg'
  const { workouts, routines, customEx, bodyweight, exWeights, week, dayPlan, program, planAnswers, active } = inUnit(withDefaults(guest), unit)
  const empty = !Object.values(account.week || {}).some(Boolean)
  const added = { unit, workouts, routines, customEx, bodyweight, exWeights, ...(empty ? { week, dayPlan, program, planAnswers } : {}) }
  // Without a week no plan of the account can be active.
  const { state, clashes } = mergeStates(null, added, empty ? { ...account, program: null } : account)
  if (account.active && active) clashes.push({ list: 'active', id: text(active.id), kept: account.active, other: active })
  return { state: { ...state, active: account.active || active || null }, clashes }
}
