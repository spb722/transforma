// Copied from transforma_native 1f04538 with records.js, state.js and units.js. Replace all four together.
// Joining two copies of one person's data. The app and the server both run this file, so it is
// pure, uses nothing but its neighbours here, and never throws on odd data.
//
// `base` is the exact copy `local` was made from, or null. With it, a record missing on one side
// can be told apart: deleted there, or added here. Without it nothing counts as deleted.
// The result may share parts with the copies handed in, which are never changed.
import { recount } from './records.js'
import { isMap, same, withDefaults } from './state.js'
import { inUnit } from './units.js'

const number = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const text = v => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined)
const content = v => { try { return JSON.stringify(v) } catch { return '' } }

const LISTS = {
  workouts: w => text(w.id) || `${text(w.d)}|${text(w.start)}|${text(w.name)}`,
  routines: r => text(r.id) || content(r),
  customEx: e => text(e.id) || content(e),
  bodyweight: b => text(b.d) || content(b)
}
const MAPS = ['week', 'dayPlan', 'exWeights']
const byDay = (a, b) => (text(a.d) < text(b.d) ? -1 : text(a.d) > text(b.d) ? 1 : number(a.start) - number(b.start))
const SORTED = ['workouts', 'bodyweight']

const records = list => (Array.isArray(list) ? list.filter(isMap) : null)
// Records by key. A repeated key (two imported weigh-ins on one day) gets a number, so none is lost.
function keyed(name, list) {
  const map = new Map(), seen = new Map()
  for (const item of list || []) {
    const first = LISTS[name](item)
    let key = first, n = seen.get(first) || 1
    while (map.has(key)) key = `${first}#${++n}`
    seen.set(first, n)
    map.set(key, item)
  }
  return map
}

/* What is worked out from other data, or only says how a record travelled, is not an edit. Two
   workouts are the same when what the person entered is the same: correcting Monday also changes
   Wednesday's record marks, and that must not count as an edit of Wednesday. */
const plain = ({ edited, ...record }) => record
const entered = ({ edited, prs, vol, assignedSync, ...workout }) => workout
const sameRecord = (a, b) => a === b || (!!a && !!b && same(plain(a), plain(b)))
const sameWorkout = (a, b) => a === b || (!!a && !!b && same(entered(a), entered(b)))
const sameIn = name => (name === 'workouts' ? sameWorkout : sameRecord)

const received = w => !!w?.assignedSessionId && (!!w.assignedReceivedAt || w.assignedSync === 'synced')
// The sets that were done, in one form for both the app's copy and the server's.
const performed = w => (records(w?.entries) || []).map(entry => ({
  id: entry.id,
  sets: (records(entry.sets) || []).filter(set => set.done).map(({ w, r, sec, min, speed, rir, rpe }) =>
    ({ w: w || undefined, r: r || undefined, sec: sec || undefined, min: min || undefined, speed: speed || undefined, rir: rir ?? undefined, rpe: rpe ?? undefined }))
})).filter(entry => entry.sets.length)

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
function mergeMap(known, base, mine, theirs, later) {
  const out = []
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const value = choose(known, own(base, k), own(mine, k), own(theirs, k), later)
    if (value !== undefined) out.push([k, value])
  }
  return Object.fromEntries(out)
}

/* Both sides changed the same record. The one edited last is kept, by the record's own time:
   `edited` (see markEdits), or `t` for a weigh-in. The other is never dropped in silence, it is
   returned as a clash. An edit by a website from before `edited` existed leaves the old time or
   none. With nothing to go by `theirs` stays: that is the server's copy, which the other devices
   already show. */
const timeOf = record => Math.max(number(record.edited), number(record.t))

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
      if (a && !equal(a, was) && !same(performed(a), performed(z))) clashes.push({ list: name, id: k, kept: z, other: a })
    } else {
      value = pick(was, a, z, (x, y) => {
        const kept = timeOf(x) > timeOf(y) ? x : y
        clashes.push({ list: name, id: k, kept, other: kept === x ? y : x })
        return kept
      }, equal)
    }
    out.push({ mine: a, theirs: z, value })
  }
  return out
}

/* Record marks and starting weights follow from the workouts. Where one side alone changed the
   history of an exercise, that side already worked them out. Where both did, they are counted
   again from the joined history. */
function settleRecords(out, rows, L, R) {
  const fromMine = new Map(), fromTheirs = new Map()
  for (const { mine, theirs, value } of rows) {
    if (sameWorkout(mine, theirs)) continue
    const side = value === mine ? fromMine : fromTheirs
    for (const w of [mine, theirs]) for (const entry of records(w?.entries) || []) {
      if (!side.has(entry.id) || text(w.d) < side.get(entry.id)) side.set(entry.id, text(w.d))
    }
  }
  out.workouts = rows.filter(row => row.value).map(({ mine, theirs, value }) => {
    if (!mine || !theirs || value.assignedSessionId || same(mine.prs, theirs.prs)) return value
    const marks = [mine, theirs, value].map(w => (Array.isArray(w.prs) ? w.prs : []))
    const prs = [...new Set([...marks[0], ...marks[1]])].filter(id => marks[fromTheirs.has(id) ? 1 : fromMine.has(id) ? 0 : 2].includes(id))
    return { ...value, prs }
  }).sort(byDay)

  const both = new Map([...fromMine].filter(([id]) => fromTheirs.has(id)).map(([id, d]) => [id, d < fromTheirs.get(id) ? d : fromTheirs.get(id)]))
  if (!both.size) return
  const { workouts, best } = recount(out.workouts, both, out.unit)
  out.workouts = workouts
  const before = [L, R].map(side => recount((records(side.workouts) || []).sort(byDay), both, out.unit).best)
  const weights = new Map(Object.entries(out.exWeights))
  for (const id of both.keys()) {
    const kept = weights.get(id), top = best.get(id)
    const side = before[kept === own(L.exWeights, id) ? 0 : 1]
    if (kept && top && (top.w > number(kept.w) || side.get(id)?.w === kept.w)) weights.set(id, top)
  }
  out.exWeights = Object.fromEntries(weights)
}

/* Gives { state, clashes }. A clash is a record both sides changed: { list, id, kept, other }, where
   `kept` is in the state and `other` is not, so whoever calls this can offer it to the person. */
export function mergeStates(base, local, remote) {
  const clashes = []
  if (!isMap(local) || !isMap(remote)) return { state: isMap(local) ? local : isMap(remote) ? remote : {}, clashes }
  const known = isMap(base)
  // Settings have no time of their own, only the profile's.
  const newer = number(local._ts) > number(remote._ts)
  const later = (a, b) => (newer ? a : b)
  const unitOf = state => (state?.unit === 'lb' ? 'lb' : 'kg')
  const unit = pick(known ? unitOf(base) : undefined, unitOf(local), unitOf(remote), later)
  // All in one unit first. Otherwise 100 kg logged on one device reads as 100 lb after switching
  // units on the other.
  const L = inUnit(local, unit), R = inUnit(remote, unit), B = known ? inUnit(base, unit) : {}
  const laterDay = (a, b) => (text(a?.d) !== text(b?.d) ? (text(a?.d) > text(b?.d) ? a : b) : later(a, b))

  const out = {}
  let history = []
  for (const k of new Set([...Object.keys(L), ...Object.keys(R)])) {
    if (k === '__proto__') continue
    const was = own(B, k), mine = own(L, k), theirs = own(R, k)
    if (Object.hasOwn(LISTS, k)) {
      const a = records(mine), z = records(theirs)
      // No list at all is not an empty one: that side has no opinion.
      const rows = mergeList(k, a && z ? records(was) : null, a, z, clashes)
      if (k === 'workouts') history = rows
      out[k] = rows.map(row => row.value).filter(Boolean)
      if (SORTED.includes(k)) out[k].sort(byDay)
    } else if (MAPS.includes(k)) {
      out[k] = isMap(mine) && isMap(theirs) ? mergeMap(known, isMap(was) ? was : {}, mine, theirs, k === 'exWeights' ? laterDay : later)
        : isMap(mine) ? mine : isMap(theirs) ? theirs : {}
    } else if (mine === undefined) out[k] = theirs       // a version that does not know the key
    else if (theirs === undefined) out[k] = mine
    else if (isMap(mine) && isMap(theirs)) out[k] = mergeMap(known, isMap(was) ? was : {}, mine, theirs, later)
    else out[k] = choose(known, was, mine, theirs, later)
  }
  out.unit = unit
  out.exWeights ||= {}
  settleRecords(out, history, L, R)

  // The workout in progress never leaves the phone. If its session was finished somewhere else, it
  // is over: finishing it here as well would count it twice. Other sets logged here are a clash.
  const active = isMap(L.active) ? L.active : null
  const session = active && (active.assignedSessionId || active.id)
  const finished = session && out.workouts.find(w => w.assignedSessionId === session || w.id === session)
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
  for (const name of Object.keys(LISTS)) {
    if (before[name] === after[name] || !Array.isArray(after[name])) continue
    const old = keyed(name, records(before[name])), equal = sameIn(name)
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
  const { workouts, routines, customEx, bodyweight, exWeights, week, dayPlan, active } = inUnit(withDefaults(guest), unit)
  const empty = !Object.values(account.week || {}).some(Boolean)
  const added = { unit, workouts, routines, customEx, bodyweight, exWeights, ...(empty ? { week, dayPlan } : {}) }
  const { state, clashes } = mergeStates(null, added, account)
  if (account.active && active) clashes.push({ list: 'active', id: text(active.id), kept: account.active, other: active })
  return { state: { ...state, active: account.active || active || null }, clashes }
}
