/* What this browser stores. Everybody has keys of their own, so nothing has to be moved when
   somebody signs in or out, and nothing of one person is ever found under the name of another.

   `data` holds one person's state together with what is known about it, in one value, so that they
   always belong together: { seen, dirty, base, before, state }.
     dirty   the server has not confirmed it
     base    what the server had when this was made from it: its version, or for an older server,
             which has none, a fingerprint of the data
     before  everything was replaced and the server has not confirmed that: { active, merges, results },
             the workout in progress it took away, the kind of server the person was asked about, and
             the results for a trainer that came with it, which are sent once it is confirmed
     seen    which edits of which tab are in it: { tab: number of its last edit } */
import { editOf, isEdit, withEdit } from './edits.js'
import { hash, joinActive, mergeStates, print } from './join.js'
import { clone, DEF, hasData, isMap, same } from '../lib/state.js'
import { sameOnServer } from '../lib/merge-states.js'
import { sound, tidy } from './shape.js'
import { isResult } from '../lib/backup.js'

export const GUEST = 'guest'
// { user, traced, at } or { guest: true }; null: nobody. Not there: this browser has not used this version yet.
export const PERSON = 'transforma_person'
// '1': somebody has signed in on this device before. It does not say who, and stays after signing out.
export const KNOWN = 'transforma_known'
// Somebody signed out, and the server has not confirmed it. Until then nobody is signed in here.
export const LEAVING = 'transforma_leaving'
export const dataOf = who => 'transforma_data_' + who
// The save on its way, exactly as it was sent. It is sent again, unchanged, until it is answered.
export const sendingOf = who => 'transforma_sending_' + who
// What was different here and on the server, until the person has seen it: { items: clashes from mergeStates, more: how many are not listed }.
export const clashOf = who => 'transforma_clash_' + who
// The last edits of one tab, on top of its data; see `collect`.
const editsOf = who => `transforma_edits_${who}_`
// Data that could not be read, as it was found.
const damagedOf = who => `transforma_damaged_${who}_`

export const get = key => localStorage.getItem(key)
export const drop = (...keys) => { for (const key of keys) localStorage.removeItem(key) }
export const parse = text => { try { return JSON.parse(text) ?? null } catch { return null } }
export const keys = start => Object.keys(localStorage).filter(key => key.startsWith(start))
// Throws unless it is really there: what it replaces may be removed afterwards.
export function put(key, value) {
  localStorage.setItem(key, value)
  if (localStorage.getItem(key) !== value) throw new Error('Not stored')
}
export const isStored = (key, value) => { try { put(key, value); return true } catch { return false } }

export const personOf = text => {
  const found = parse(text), user = typeof found?.user?.id === 'string' ? found.user : null
  return { user, guest: !user && found?.guest === true }
}
export function clashesOf(who) {
  const kept = parse(get(clashOf(who)))
  return { items: Array.isArray(kept?.items) ? kept.items.filter(isMap) : [], more: Number(kept?.more) || 0 }
}
export const sendingBody = who => { const body = parse(get(sendingOf(who))); return typeof body?.op === 'string' && sound(body.state) ? body : null }

const KEPT = 3
export function keepDamaged(who, text) {
  const there = keys(damagedOf(who)).sort()
  if (there.some(key => get(key) === text)) return true
  if (!isStored(damagedOf(who) + Date.now(), text)) return false
  drop(...there.slice(0, Math.max(0, there.length + 1 - KEPT)))
  return true
}

export const blank = () => ({ seen: {}, dirty: false, base: null, before: null, state: clone(DEF) })
const known = value => ({
  seen: isMap(value.seen) ? value.seen : {}, dirty: value.dirty !== false, state: tidy(value.state),
  base: typeof value.base === 'string' ? value.base : null,
  before: isMap(value.before) ? { active: isMap(value.before.active) ? value.before.active : null, merges: !!value.before.merges, results: Array.isArray(value.before.results) ? value.before.results.filter(isResult) : [] } : null
})
// Null if it is not whole.
export const recordOf = text => { const found = parse(text); return isMap(found) && sound(found.state) ? known(found) : null }
export const textOf = ({ seen, dirty, base, before, state }) => JSON.stringify({ seen, dirty, base, before, state })

/* The data of `who`: { raw, damaged, record }, with a null record if there is nothing. If it is
   damaged, `damaged` is what must be kept, and the save on its way, which is a whole copy, is used. */
export function load(who) {
  const raw = get(dataOf(who)), record = recordOf(raw)
  if (record) return { raw, damaged: null, record }
  const found = parse(raw), body = sendingBody(who), part = isMap(found?.state) ? tidy(found.state) : null
  const state = body && part ? tidy(mergeStates(null, part, body.state).state) : body ? tidy(body.state) : part
  if (!state) return { raw, damaged: raw, record: null }
  return { raw, damaged: raw, record: { ...blank(), dirty: true, state, base: !part && typeof body.base === 'string' ? body.base : null, before: body?.replace ? { active: null, merges: true, results: [] } : null } }
}
// The diets a trainer is making for their clients. Like in tabsOf, an ID of a person may start with another one.
const dietsOf = who => `transforma_diet_v1_${who}_`
export const dietDraftOf = (who, relationshipId) => dietsOf(who) + relationshipId
// `keep`: the clients whose diets stay.
export const dropDietDrafts = (who, keep = []) => drop(...keys(dietsOf(who)).filter(key => { const client = key.slice(dietsOf(who).length); return !client.includes('_') && !keep.includes(client) }))
// Meals a client has marked here that the server does not have yet. They wait for their owner, like results for a trainer.
export const mealTapsOf = who => 'transforma_meal_taps_v1_' + who
export function wipe(who) {
  dropDietDrafts(who)
  drop(dataOf(who), sendingOf(who), clashOf(who), ...keys(damagedOf(who)), ...tabsOf(who).map(({ key }) => key))
}

/* Browsers tell a tab of what another one wrote a little later. Two tabs that save before they hear
   of each other overwrite each other's data. A tab that stays open hears of it and puts it right.
   If all are closed at once nobody does, so each tab writes its edits under a key of its own as
   well, and the next start makes those that are missing. No lock can do that: it is given later, and
   an edit has to be stored at once. After a minute every open tab has heard of an edit. */
const HEARD = 60_000
// IDs of people can have an underscore in them, those of tabs have not.
const tabsOf = who => keys(editsOf(who)).map(key => ({ key, tab: key.slice(editsOf(who).length) })).filter(({ tab }) => !tab.includes('_'))
const editsIn = key => { const list = parse(get(key)); return Array.isArray(list) ? list.filter(isEdit) : [] }
// Without room for it there is still the data itself.
export function noteEdit(who, tab, n, before, after) {
  const edit = editOf(n, before, after), key = editsOf(who) + tab
  if (edit) isStored(key, JSON.stringify([...editsIn(key).filter(one => one.n > n - HEARD), edit]))
}
// The keys with nothing that `record` lacks.
export const notedIn = (who, record) => tabsOf(who).filter(({ key, tab }) => editsIn(key).every(one => record?.seen[tab] >= one.n)).map(({ key }) => key)
/* Makes the edits that are missing in the stored data of `who`. Null, or if there is no room, the
   record with them: then they stay noted. */
export function collect(who, by) {
  const found = load(who), all = []
  let { record } = found
  const missing = tabsOf(who).flatMap(({ key, tab }) => editsIn(key).map(one => ({ ...one, tab }))).filter(({ tab, n }) => !(record?.seen[tab] >= n))
  for (const one of missing.sort((a, b) => a.n - b.n)) {
    const next = withEdit(record || blank(), one, who !== GUEST)
    if (next) { record = next.record; all.push(...next.clashes) }
  }
  if (record && record !== found.record) {
    record = { ...record, seen: { ...record.seen, [by + '+']: Date.now() } }
    if ((found.damaged && !keepDamaged(who, found.damaged)) || !keepClashes(who, all) || !isStored(dataOf(who), textOf(record))) return record
  }
  const old = Date.now() - HEARD
  drop(...notedIn(who, record).filter(key => editsIn(key).every(({ n }) => n < old)))
  return null
}
function keepClashes(who, found) {
  if (!found.length) return true
  const { items, more } = clashesOf(who)
  return isStored(clashOf(who), JSON.stringify({ items: [...items, ...found.filter(one => !items.some(item => same(item, one)))], more }))
}

/* The keys of pages from before this one. What they hold is taken over once, each time it changes:
   a page that is still open goes on writing them. They stay for a day, because such a page closes
   what is being typed there when its keys disappear; or until somebody signs out, or needs the room. */
const OLD = 'gym_state_v1', OWNER = 'gym_state_owner', MARK = 'gym_dirty', SEEN = 'gym_seen', USER = 'gym_user', VAULT = 'gym_vault_'
const NAMES = [OLD, OWNER, MARK, SEEN]
const TAKEN = 'transforma_taken'                             // { text: hash of what was taken over, at }
const DAY = 24 * 3600_000
export const isOld = key => key === OLD
const taken = () => { const text = get(OLD), last = parse(get(TAKEN)); return text !== null && last?.text === hash(text) ? last : null }
// Says whether that made room. What was not taken over stays.
export function dropOld() {
  if (get(OLD) !== null && !taken()) return false
  const there = [...NAMES, TAKEN, ...(get(TRACE) === '1' ? [TRACE] : [])].filter(key => get(key) !== null)
  drop(...there)
  return there.length > 0
}
function oldWork() {
  const found = [], mark = get(MARK), raw = get(OLD), state = parse(raw)
  const add = (who, names, raw, state, dirty) => found.push({ who, names, raw, state, dirty: dirty ?? (isMap(state) && hasData(state)) })
  if (raw !== null && !taken()) {
    // The first version saves without touching the mark, so that alone proves nothing. The time is
    // there alone only once the server has confirmed it.
    const sent = mark === '0' && !!state?._ts && get(SEEN) === String(state._ts)
    add((mark !== 'guest' && (get(OWNER) || personOf(`{"user":${get(USER)}}`).user?.id)) || GUEST, NAMES, raw, state, sent ? false : mark && mark !== '0' ? true : undefined)
  }
  for (const key of [...keys(VAULT), 'gym_guest_vault']) {
    const one = parse(get(key))
    if (get(key) !== null) add(key.startsWith(VAULT) ? key.slice(VAULT.length) : GUEST, [key], get(key), one?.state, one?.dirty && one.dirty !== '0' ? true : undefined)
  }
  return found
}
// Work of anybody but `who` that could not be taken over yet, because there was no room.
export const oldWorkOfOthers = who => oldWork().some(one => one.who !== who && one.who !== GUEST)

// One old copy and what is known now: { record, clashes }.
function takenOver(record, { state, dirty }, last) {
  const whole = sound(state), base = typeof state?._rev === 'string' ? state._rev : null, old = tidy(state)
  const seen = { ...record?.seen, old: Math.max(Date.now(), (record?.seen.old || 0) + 1, last + 1) }
  // An older server has no versions, so what it sent is known by its print.
  if (!record) return { record: { ...blank(), seen, dirty, base: whole ? base || (dirty ? null : print(state)) : null, state: old }, clashes: [] }
  // Made from exactly this copy, so what it lacks was deleted. Otherwise nobody knows.
  const from = whole && base && base === record.base && !record.dirty && !record.before ? record.state : null
  const { state: joined, clashes } = dirty ? mergeStates(from, { ...old, active: null, _ts: 0 }, record.state) : { state: { ...record.state }, clashes: [] }
  joined.active = joinActive(from ? from.active : undefined, record.state.active, old.active, joined.workouts, clashes)
  const changed = !sameOnServer(joined, record.state)
  if (!changed && same(joined.active, record.state.active)) return { record, clashes }
  joined._ts = changed ? Math.max(Date.now(), (record.state._ts || 0) + 1) : record.state._ts
  return { record: { ...record, seen, dirty: record.dirty || changed, state: tidy(joined) }, clashes }
}
/* Takes over what older pages left, each for its owner. If there is no room for the work of `who`,
   it stays where it is and is returned: { record, source }, to be used without being stored.
   `used`: the text that is used like that already. `seen`: the last number given to such a text,
   which may not have been stored either. */
export function takeOver(who, used, seen = 0) {
  let unstored = null
  if (taken()?.at < Date.now() - DAY) dropOld()
  for (const [key, id] of keys('gym_clash_').map(key => [key, key.slice(10)])) {
    if (parse(get(key))?.told === false && get(clashOf(id)) === null && !isStored(clashOf(id), get(key))) continue
    drop(key)
  }
  if (get('gym_unreadable') !== null && keepDamaged(GUEST, get('gym_unreadable'))) drop('gym_unreadable')
  for (const one of oldWork()) {
    if (one.who === who && one.raw === used) continue
    const source = { key: one.names[0], names: one.names, raw: one.raw }
    if (!isMap(one.state)) { if (keepDamaged(one.who, one.raw)) clear(source); continue }
    if (!sound(one.state) && !keepDamaged(one.who, one.raw)) continue
    const there = load(one.who)
    if (there.damaged && !keepDamaged(one.who, there.damaged)) continue
    const { record, clashes } = takenOver(there.record, one, one.who === who ? seen : 0)
    if (!keepClashes(one.who, clashes)) continue
    if (record === there.record) clear(source)
    else if (isStored(dataOf(one.who), textOf(record))) {
      if (there.record) noteEdit(one.who, 'old', record.seen.old, there.record.state, record.state)
      clear(source)
    }
    else if (one.who === who) unstored = { record, source }
  }
  return unstored
}
// Done with the copy something was taken from, unless somebody wrote there again.
export function clear({ key, names = [key], raw }, now = key !== OLD) {
  if (get(key) !== raw) return
  if (now || !isStored(TAKEN, JSON.stringify({ text: hash(raw), at: Date.now() }))) drop(...names)
  // Or an older page would send it once more, with what has been deleted since.
  else if (get(OWNER) !== null && get(MARK) !== 'guest') isStored(MARK, '0')
}
/* Signing out in an older page deletes the keys it knows, and says nothing to this one. So it is
   given one to delete, with a value that means nothing to it. Signing in there deletes that as well,
   but leaves its user. '1' is its own value: a guest is using it, and it stays like the other old
   keys. `at`: when the server last said who this is. */
const TRACE = 'gym_guest'
export const personText = (user, at = Date.now()) => JSON.stringify(user ? { user, traced: isStored(TRACE, '0'), at } : null)
export const isTrace = key => key === TRACE || key === USER
export const leftInOldPage = () => { const known = parse(get(PERSON)); return !!known?.user && known.traced === true && get(TRACE) !== '0' && get(USER) === null }

// Who used an older page here. This version keeps that itself, and asks again only if it knows nobody.
export function firstPerson() {
  const { user } = personOf(`{"user":${get(USER)}}`), owner = get(OWNER), known = get(PERSON)
  if (user && !owner && get(OLD) !== null && !isStored(OWNER, user.id)) return
  // Logged there without an account, next to the owner this page left.
  if (owner && get(TRACE) === '1' && get(MARK) === null && get(OLD) !== null && !isStored(MARK, 'guest')) return
  // Whoever signed in last: here, with the trace put back, or there, where it was deleted. If that
  // cannot be told, or the data there belongs to somebody else, the server has to say who this is.
  const here = personOf(known).user, traced = parse(known)?.traced === true
  const there = user && (!here || !traced || get(TRACE) !== '0') ? user : null
  const sure = there && (!owner || owner === there.id) && (!here || traced || here.id === there.id)
  const mine = sure ? there : there && here ? null : here
  const next = mine ? personText(mine, parse(known)?.at || 0) : here ? 'null' : known ?? (get(TRACE) === '1' ? '{"guest":true}' : 'null')
  if (next === known || isStored(PERSON, next)) drop(USER, ...(mine || get(TRACE) === '1' ? [] : [TRACE]))
}
