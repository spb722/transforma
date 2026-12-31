import { create } from 'zustand'
import { api } from '../lib/api.js'
import { bindPage } from '../lib/request.js'
import { localTZ } from '../lib/format.js'
import { registerCustom } from '../lib/exercises.js'
import { DEMO, DEMO_SEEDED } from '../lib/demo.js'
import { MOBILE, nativeLoad, nativeSave, syncReminder } from '../lib/mobile.js'
import { mutationId, sendResults } from '../lib/coaching/api.js'
import { assignedOutbox } from '../lib/coaching/outbox.js'
import { t } from '../lib/i18n.js'
import { backupOf } from '../lib/backup.js'
import { DEF, clone, hasData, isMap, same, withDefaults } from '../lib/state.js'
import { addGuestWork, markEdits, mergeStates, sameOnServer } from '../lib/merge-states.js'
import { joinActive, print, versionOf } from './join.js'
import { tidy } from './shape.js'
import { GUEST, KNOWN, LEAVING, PERSON, blank, clashOf, clashesOf, clear, collect, dataOf, drop, dropOld, firstPerson, get as stored, isOld, isStored, isTrace,
  keepDamaged, keys, leftInOldPage, load, noteEdit, notedIn, oldWorkOfOthers, personOf, personText, recordOf, sendingBody, sendingOf, takeOver,
  textOf, wipe, dropDietDrafts, mealTapsOf, parse } from './shelf.js'

// Something the person saved, not only the results of assigned workouts the server adds.
const isProfile = state => Object.keys(state || {}).some(key => key !== 'workouts')
const hasWork = S => hasData(S) || S.customEx.length > 0
const clashOn = id => { const found = id ? clashesOf(id) : null; return found && (found.items.length || found.more) ? found : null }
// What an upload is about. The workout in progress stays on the device.
const personal = ({ active, _ts, ...rest }) => JSON.stringify(rest)
// Has `a` seen an edit that `b` has not?
const ahead = (a, b) => Object.keys(a).some(tab => a[tab] > (b[tab] || 0))
const together = (a, b) => Object.fromEntries(Object.entries({ ...a, ...b }).map(([tab]) => [tab, Math.max(a[tab] || 0, b[tab] || 0)])
  .sort((x, y) => y[1] - x[1]).slice(0, 20))
// Some of what is here is only in this tab.
export const FULL = 'This browser has no storage space left, so your latest changes are only on this page. Keep it open, and export a backup or free up space.'
// More clashes than this are not collected before the person has looked at them.
const MANY = 200

export const useStore = create((set, get) => {
  const leftThere = leftInOldPage()       // somebody signed out in an older page
  if (!leftThere) firstPerson()
  const TAB = Math.random().toString(36).slice(2, 10)
  let pushTm = null
  let saveTm = null
  let oldTm = null
  let leftTm = null
  let userGeneration = 0
  let person = stored(PERSON)             // what this tab last read or wrote there
  let who = GUEST                         // whose data is open
  let record = blank()                    // what is known about S; see shelf.js
  let saved = null                        // the stored data, as this tab last read or wrote it
  let steps = []                          // states others may have seen, the newest last; see `join`
  let damaged = null                      // stored data that could not be read, until it is kept elsewhere
  let source = null                       // S came from there and is not stored under its own key yet
  let unstored = null                     // the save on its way, if there was no room to store it
  let loose = false                       // something is only in this tab's memory: see `full`
  let settled = []                        // clashes the person has seen
  let agreed = null                       // what the person was asked about before signing out
  let rejected = null                     // the _ts of a state the server called invalid
  let choice = null                       // the answer to `asking`
  let bounced = false                     // the server refused to replace everything
  let doubt = false                       // is this still the person the server knows?
  let again = false                       // something changed at the server: read before sending
  let turned = false                      // it did not know the address its last answer promised
  let holds = 0                           // forms with something typed that is not saved: see `hold`
  let holdTm = null
  let wait = 30, notBefore = 0            // seconds until the next try; the time the server asked for
  const idOf = user => user?.id || null
  // Another tab signed in or out.
  const foreign = () => {
    const text = stored(PERSON)
    if (text === person) return false
    if (idOf(personOf(text).user) !== idOf(get().user)) return true
    person = text
    return false
  }
  // Says whether the account a request was sent for is still the one here.
  const account = () => { const generation = userGeneration; return () => generation === userGeneration && !!get().user && !foreign() }
  // A request that never ends would hold up every one after it.
  const call = (path, options) => api(path, { ...options, signal: AbortSignal.timeout?.(60_000) })

  // Mobile build: mirror the state into a file in the app's data directory (survives WebView
  // storage eviction) and keep the native reminder schedule in step with the weekly plan.
  const nativePersist = () => {
    clearTimeout(saveTm)
    saveTm = setTimeout(() => { saveTm = null; nativeSave(get().S); syncReminder(get().S) }, 800)
  }

  const step = () => { steps = [...steps, { seen: record.seen, state: record.state, base: record.base, before: record.before }].slice(-4) }
  const store = text => {
    if (damaged && !keepDamaged(who, damaged)) return false
    damaged = null
    if (isStored(dataOf(who), text)) return true
    // What is there twice makes room first.
    if (dropOld() && isStored(dataOf(who), text)) return true
    drop(...notedIn(who, recordOf(stored(dataOf(who)))))
    if (isStored(dataOf(who), text)) return true
    // The save on its way is in S as well. Only a replacement has to stay as it was asked for.
    const sending = record.before ? null : stored(sendingOf(who))
    if (!sending) return false
    drop(sendingOf(who))
    if (isStored(dataOf(who), text)) { unstored = sending; return true }
    isStored(sendingOf(who), sending)
    return false
  }
  // S with what is known about it. If it does not fit it is only here, and the person is told.
  const save = (S, known = {}) => {
    registerCustom(S.customEx)
    record = { ...record, ...known, state: S }
    record.seen = together(record.seen, { [TAB]: Math.max(Date.now(), (record.seen[TAB] || 0) + 1) })
    const text = textOf(record), full = !store(text)
    if (!full) {
      saved = text; loose = false
      if (source) clear(source)
      source = null
      step()
    }
    set({ S, full })
    if (MOBILE) nativePersist()
    return !full
  }
  const showClash = clash => { if (!same(get().clash, clash)) set({ clash }) }
  const guestHasWork = () => { const work = recordOf(stored(dataOf(GUEST)))?.state; return !!work && (hasWork(work) || !!work.active) }
  // Told to the person until they have seen it. False: there is no room to keep it, or there are
  // too many, so nothing should go on before they have.
  const keepClashes = (found, more = 0) => {
    if (who === GUEST) return true
    const kept = clashesOf(who), items = [...kept.items]
    for (const one of found) if (![...items, ...settled].some(item => same(item, one))) items.push(one)
    if (items.length === kept.items.length && !more) return true
    const all = { items, more: Math.max(more, kept.more) }, room = isStored(clashOf(who), JSON.stringify(all))
    showClash(all)
    if (!room) set({ full: true })
    return room && items.length <= MANY
  }

  const adoptRecord = (next, raw) => {
    record = next; saved = raw; steps = []; step()
    registerCustom(next.state.customEx)
  }
  /* Somebody else wrote the data of this person: another tab, or a page from before this one. If
     it knows everything that is here, it is newer. Otherwise both have something the other lacks,
     and they are joined like the copies of two devices. `raw`: what is stored now, if that is it. */
  const join = (theirs, raw) => {
    if (!theirs || !ahead(theirs.seen, record.seen)) return
    const take = next => { adoptRecord(next, raw ?? saved); loose = false; set({ S: next.state, full: false, synced: !next.dirty }) }
    if (!ahead(record.seen, theirs.seen)) return take(theirs)
    const mine = { ...record, state: get().S }, from = [...steps].reverse().find(one => !ahead(one.seen, theirs.seen))
    // Both tabs may do this at the same time, and must come to the same result.
    const [a, b] = JSON.stringify(mine.seen) < JSON.stringify(theirs.seen) ? [mine, theirs] : [theirs, mine]
    const { state, clashes } = mergeStates(from?.state || null, { ...a.state, active: null }, { ...b.state, active: null })
    state.active = joinActive(from ? from.state.active : undefined, a.state.active, b.state.active, state.workouts, clashes)
    // Made from two versions: that of the side which has moved on, if only one has.
    const base = mine.base === theirs.base || (from && theirs.base === from.base) ? mine.base : from && mine.base === from.base ? theirs.base : null
    const known = {
      base, dirty: mine.dirty || theirs.dirty || base === null, seen: together(mine.seen, theirs.seen),
      before: from && !!mine.before === !!from.before ? theirs.before : mine.before || theirs.before
    }
    keepClashes(clashes)
    // Written again only if the storage lacks something, or two tabs would answer each other for ever.
    const is = one => base === one.base && known.dirty === one.dirty && !known.before === !one.before && sameOnServer(state, one.state) && same(state.active, one.state.active)
    if (raw && is(theirs)) return take({ ...theirs, seen: known.seen })
    if (!raw && !get().full && is(mine)) { record.seen = known.seen; return }
    if (raw) saved = raw
    if (!save(tidy(state), known)) loose = true
    if (known.dirty) set({ synced: false })
  }
  const close = closing => { if (get().closing !== closing) set({ closing, synced: false }) }
  // Another tab may have saved something since; edits here build on that.
  const refresh = () => {
    if (foreign() && !get().ended && holds) close(personOf(stored(PERSON)).user ? 'OTHER' : 'ENDED')
    else if (foreign() && !get().ended) {
      if (loose) set({ ended: true })
      else { globalThis.location?.reload(); return false }
      return true
    }
    const raw = stored(dataOf(who))
    if (raw === saved) return true
    const theirs = recordOf(raw)
    if (raw && !theirs) damaged = raw
    join(theirs, raw)
    return true
  }
  // What pages from before this one left. Those still open go on writing.
  const bringOld = () => {
    const left = takeOver(who, source?.raw, record.seen.old)
    if (left) {
      source = left.source
      join(left.record)
      if (source) save(get().S)
    }
    refresh()
    if (who !== GUEST) { showClash(clashOn(who)); set({ guestWork: guestHasWork() }) }
  }
  const persist = (S, push = true) => {
    const { S: before, user } = get(), shared = steps.at(-1).state
    const now = Math.max(Date.now(), (before._ts || 0) + 1)
    S = markEdits(before, S, now)
    const changed = personal(S) !== personal(before)
    S._ts = changed ? now : before._ts
    if (save(S, changed && user ? { dirty: true } : {})) noteEdit(who, TAB, record.seen[TAB], shared, record.state)
    else loose = true
    if (changed && push && user) {
      set({ synced: false })
      later(1.5)
    }
  }
  const later = seconds => {
    clearTimeout(pushTm)
    pushTm = setTimeout(() => get().sync(), Math.max(seconds * 1000, notBefore - Date.now()))
  }

  // A setting changed right before switching away/closing the tab must not get lost mid-debounce
  // (e.g. setting the reminder time then immediately backgrounding to test it). On mobile the
  // same applies to the file mirror — backgrounding is often the last thing before the OS
  // kills the app.
  document.addEventListener('visibilitychange', () => {
    // Another device may have saved something while nobody looked at this page.
    if (document.visibilityState !== 'hidden') { followOld(); if (get().ready) get().sync(); return }
    if (MOBILE && saveTm) {
      clearTimeout(saveTm)
      saveTm = null
      nativeSave(get().S)
    }
    if (pushTm) {
      clearTimeout(pushTm)
      pushTm = null
      get().sync()
    }
  })

  globalThis.window?.addEventListener?.('storage', e => {
    // Such a page writes whose it is after the data.
    if (isOld(e.key) && e.newValue !== null) { clearTimeout(oldTm); oldTm = setTimeout(() => { if (refresh() && !get().ended) { bringOld(); if (record.dirty) get().sync() } }, 1500); return }
    // It does more than one thing when somebody signs in or out there, so this waits until it is done.
    if (isTrace(e.key) && e.newValue === null) {
      clearTimeout(leftTm)
      leftTm = setTimeout(followOld, 1500)
      return
    }
    if (e.key !== PERSON && e.key !== dataOf(who)) return
    // The tab that wrote it may be closed by now, and what it wrote overwritten.
    // The same person has signed in again in another tab, so this one goes on as well.
    if (e.key === PERSON && (get().closing || get().ended) && !foreign() && personOf(stored(PERSON)).user) { set({ closing: null, ended: false }); refresh(); get().sync(); return }
    if (e.key !== PERSON && e.newValue && !foreign() && !get().ended) join(recordOf(e.newValue), e.newValue === stored(e.key) ? e.newValue : undefined)
    refresh()
  })
  globalThis.window?.addEventListener?.('online', () => { farewell() })

  // Somebody signed out in an older page.
  const followOld = () => { if (get().user && leftInOldPage() && refresh()) { isStored(LEAVING, get().user.id); lock(); farewell() } }
  // Tells the server of a sign-out it has not heard of yet.
  const farewell = async () => {
    const leaving = stored(LEAVING)
    if (leaving === null || get().user) return
    // 409: somebody else is signed in by now, and stays so.
    try { await call('/api/logout', { leaving, method: 'POST', body: '{}' }) } catch (e) { if (![401, 409].includes(e.status)) return }
    if (!get().user && stored(LEAVING) === leaving) drop(LEAVING)
  }

  // Opens the data of `who`. Nothing is shown before it is known whose it is.
  const open = id => {
    who = id || GUEST
    const left = takeOver(who), late = collect(who, TAB), found = load(who)
    damaged = found.damaged; source = left?.source || null
    adoptRecord(left?.record || late || found.record || blank(), found.raw)
    return { S: record.state, full: !!(left || late), clash: clashOn(id), guestWork: who !== GUEST && guestHasWork() }
  }
  // What the server has does not stay on a device where nobody is signed in.
  const leaveBehind = id => {
    dropDietDrafts(id)
    if (collect(id, TAB)) return
    const there = recordOf(stored(dataOf(id)))
    if (there && !there.dirty && !there.state.active && !there.before && !clashOn(id)) wipe(id)
    dropOld()
  }
  // The session has ended, or belongs to somebody else. Nothing is deleted, and what is only in
  // this tab is not left behind: then the page stays as it is.
  const lock = (why = 'ENDED') => {
    if (!get().user || get().ended) return
    // What is typed is saved or given up first; it can still be stored here for this person.
    if (holds) return close(why)
    if (loose && !save(get().S)) { loose = true; set({ ended: true, synced: false }); return }
    get().setUser(null)
  }

  // A form was closed. If another one is open, `refresh` or `lock` finds that.
  const closed = () => {
    if (!get().closing) return
    set({ closing: null })
    if (refresh() && !get().ended) { lock(); farewell() }
  }

  // Whose page this is, for every request; see lib/request.js.
  bindPage({
    whose() {
      if (get().user && foreign()) refresh()
      const { user, closing, ended } = get(), gone = foreign()
      return { id: closing || ended || gone ? null : idOf(user), nobody: !user, since: stored(PERSON), other: closing === 'OTHER' || (gone && !!personOf(stored(PERSON)).user) }
    },
    lost: lock
  })

  // One at a time, in order; asking twice for one that has not started yet is asking once.
  // A new account gets a new line, and what still waits in the old one is dropped.
  let line = { last: Promise.resolve() }
  const inLine = job => {
    const mine = line
    return mine.next ||= mine.last = mine.last.then(async () => {
      mine.next = null
      try { if (mine === line) await job() } catch { set({ synced: false }) }
    })
  }

  // The save that has no answer yet.
  const waiting = () => {
    const body = sendingBody(who)
    // A replacement nobody asked for: the page was closed before it was written down.
    if (body && !(body.replace && !record.before)) return stored(sendingOf(who))
    drop(sendingOf(who))
    return unstored
  }
  const answered = () => { drop(sendingOf(who)); unstored = null }
  // The next save, stored before it is sent.
  const compose = (S, replace) => {
    const { active, ...state } = S
    const body = JSON.stringify({ op: mutationId(), owner: who, base: versionOf(record.base), state, ...(replace ? { replace } : {}) })
    const room = isStored(sendingOf(who), body)
    if (!room) drop(sendingOf(who))
    unstored = room ? null : body
    return body
  }

  // The results of a trainer's workouts that are only on this device, those of a backup included.
  const received = (S, { sessionId }) => S.workouts.some(w => w.assignedSessionId === sessionId && (w.assignedReceivedAt || w.assignedSync === 'synced'))
  const ownResults = () => {
    if (!get().user) return []
    const pending = assignedOutbox.pending(who)
    return [...pending, ...(record.before?.results || []).filter(one => !pending.some(({ sessionId }) => sessionId === one.sessionId))]
  }
  /* Takes over what the server has. `from` is what it was given, or what was here when nothing was
     unsent; what is different here by now is newer and stays. Null: nobody knows, so nothing counts
     as deleted. `back`: the replacement is taken back. Says whether something is left to send. */
  const adopt = (from, { state, rev, clashes = [], moreClashes }, back) => {
    const { S } = get(), edited = !from || personal(S) !== personal(from), { before } = record
    const joined = mergeStates(from, S, state || from), found = [...clashes, ...joined.clashes]
    const next = tidy(edited || !isProfile(state) ? joined.state : { ...state, active: joined.state.active })
    // The workout in progress is only here, so only this device can bring it back.
    if (back && before) next.active = joinActive(from ? from.active ?? null : undefined, next.active, before.active, next.workouts, found)
    if (!keepClashes(found, moreClashes)) throw new Error('The person has to look at the clashes first')
    const left = edited && !sameOnServer(next, withDefaults(state))
    // The server has the backup, so its results can go to the trainer. If there is no room for them, the
    // save that has arrived makes some; until they are stored they stay where they are.
    const results = back || !before ? [] : before.results.filter(one => !received(next, one))
    const queue = () => { for (const one of results) assignedOutbox.enqueue(who, one) }
    try { queue() } catch { answered(); queue() }
    const known = { base: rev ?? null, dirty: left, before: null }
    let kept = save(next, known)
    // The server has all of it but the workout in progress, so the copy it came from may make room.
    if (!kept && source && !left && !next.active) { clear(source, true); source = null; kept = save(next, known) }
    loose = !kept && (left || !!next.active)
    answered()
    wait = 30
    turned = false
    set({ synced: !left, refused: null })
    if (results.length) sendResults(who).then(() => get().sync(), () => {})       // asked for again like all that wait
    return left
  }

  // An older server keeps whatever it is sent last. So what it has now is joined first, unless it is
  // what this device last saw or sent. Nothing says what was deleted, so nothing counts as deleted.
  const joinFirst = (held, raw) => {
    if (held.state && ![record.base, raw && print(JSON.parse(raw).state)].includes(held.rev)) {
      const { S } = get(), { state, clashes } = mergeStates(null, S, held.state)
      if (!keepClashes(clashes)) throw new Error('The person has to look at the clashes first')
      if (!save(tidy({ ...state, _ts: Math.max(Date.now(), (S._ts || 0) + 1, (held.state._ts || 0) + 1) }), { base: held.rev, dirty: true })) loose = true
    } else record.base = held.rev
  }
  // The replacement needs an answer of the person; nothing is sent before.
  const ask = why => { set({ asking: why, synced: false }); return false }

  /* One round with the server: send what is unsent, or read what is new, and take over the answer.
     The rules are in docs/SYNC.md. Says whether another round is needed. */
  const round = async () => {
    if (!get().user || get().asking || get().outdated || get().ended || get().closing || !refresh() || get().ended || get().closing) return false
    if (Date.now() < notBefore) { later(0); return false }
    bringOld()
    const here = account(), userId = who
    clearTimeout(pushTm)
    pushTm = null
    let raw = waiting(), held = null
    if (record.before && !raw && !choice) return ask('SERVER')
    try {
      if ((!raw && !record.dirty) || choice || doubt || again || get().keepsCopies === false) {
        const was = record.base, version = versionOf(was)
        held = await call('/api/data' + (version && !doubt ? '?base=' + encodeURIComponent(version) : ''))
        if (!('state' in held)) throw new Error('Unexpected answer')
        const merges = 'rev' in held
        const owner = merges ? held.owner : (await call('/api/me')).user?.id
        if (!here()) return false
        if (owner !== userId) { lock('OTHER'); return false }
        if (!refresh() || get().ended) return false
        if (record.base !== was || waiting() !== raw) return true             // another tab was faster
        const is = print(held.state)
        // Without a version: the same data, or saved later than what is here.
        if (!version && was && (was === is || (held.state?._ts || 0) > (get().S._ts || 0))) held.baseKnown = true
        if (!merges) held.rev = is
        else if (is && was === is) record.base = held.rev
        set({ keepsCopies: merges })
        again = false
        // It is this person, so the version belongs to somebody else. Never sent again.
        if (doubt) { record.base = null; if (!record.before) { answered(); raw = null } }
        doubt = false

        if (!isProfile(held.state) && hasWork(get().S) && !record.dirty) Object.assign(record, { base: null, dirty: true })
        if (choice) {
          const replace = choice === 'replace'
          choice = null
          if (!replace) return adopt(raw ? JSON.parse(raw).state : null, held, true)
          if (!save(get().S, { base: held.rev, dirty: true, before: { active: record.before?.active || null, merges, results: record.before?.results || [] } })) loose = true
          raw = compose(get().S, true)
        } else if (record.before && record.before.merges !== merges) return ask('SERVER')
        // Without a known base the owner may have restored an older backup: what is missing there is not
        // deleted. A version that was only too old says that the server has gone on since.
        if (!raw && !record.dirty) return adopt(held.baseKnown || held.baseOld || !hasWork(get().S) ? get().S : null, held)
      }
      const old = !!held && !get().keepsCopies
      if (old && record.before) {
        const { state } = JSON.parse(raw)
        if (held.rev === print(state)) return adopt(state, held)               // it did arrive
        if (held.rev !== record.base) return ask('CHANGED')
      } else if (old) { joinFirst(held, raw); raw = null }
      if (!raw && rejected === get().S._ts) return false      // refused already, and nothing changed since
      raw ||= compose(get().S)
      const sent = JSON.parse(raw).state
      const answer = old ? await call('/api/data', { method: 'PUT', body: JSON.stringify({ state: sent }) })
        : await call('/api/data/merge', { method: 'PUT', body: raw })
      if (!here()) return false
      if (answer.ok !== true || (!old && !(answer.rev && isMap(answer.state)))) throw new Error('Unexpected answer')
      if (!refresh() || get().ended) return false
      if (waiting() !== raw) return true
      set({ keepsCopies: !old })
      return adopt(sent, old ? { state: sent, rev: print(sent) } : answer)
    } catch (e) {
      if (!here() || e.away) return false
      if (e.status === 401) { lock(); return false }
      // An older server does not know that address, so it has not taken anything.
      if (e.status === 404 && raw) { set({ keepsCopies: false }); return true }
      set({ synced: false })
      if (e.status === 426) {
        // The old address, and the server has been updated since; or this page is too old itself.
        if (!held || get().keepsCopies || turned) { set({ outdated: true }); return false }
        if (!record.before) answered()
        again = turned = true
        return true
      }
      if (e.code === 'CHANGED') return ask('CHANGED')
      if (e.code === 'OTHER_ACCOUNT') {
        // Asked without a version, so it is not that which belongs to somebody else.
        if (doubt && !held) { lock('OTHER'); return false }
        doubt = true
        if (!held) return true
      }
      if (raw && [413, 422].includes(e.status)) {
        // Not saved, and never will be as it is. A replacement is taken back; otherwise the next save is a new one.
        const { state, replace } = JSON.parse(raw)
        if (replace) { bounced = true; choice = 'keep'; return true }
        answered()
        if (e.status === 413) { set({ refused: 'TOO_LARGE' }); return false }
        if (e.code === 'INVALID') { rejected = state._ts; set({ refused: 'INVALID' }); return false }
      }
      if (e.code === 'DISK_FULL') set({ refused: 'DISK_FULL' })
      if (e.retryAfter) notBefore = Date.now() + e.retryAfter * 1000
      if (!record.dirty) return false
      later(e.retryAfter || wait)
      wait = Math.min(wait * 2, 900)
      return false
    }
  }

  // Everything a sign-out now would take off this device.
  const onDevice = () => JSON.stringify([record.seen, stored(dataOf(who)), stored(clashOf(who)), assignedOutbox.pending(who).length])
  const mayLeave = anyway => { refresh(); join(collect(who, TAB)); refresh(); return !get().unsent() || (anyway && agreed === onDevice()) }
  const askFirst = () => { agreed = onDevice(); return get().unsent() }
  const leave = async (anyway, everywhere) => {
    const here = account()
    if (!anyway) await get().sync()
    if (!here()) return                                // the session ended, or somebody else is here now
    bringOld()
    if (!mayLeave(anyway)) return askFirst()
    // From here on nobody is signed in here, also if the page is closed now.
    if (!everywhere) isStored(LEAVING, who)
    try { await call('/api/logout' + (everywhere ? '/all' : ''), { method: 'POST', body: '{}' }); if (here()) drop(LEAVING) } catch (e) { if (everywhere) throw e }
    if (!here()) return
    // Another tab may have saved something meanwhile.
    if (!mayLeave(anyway)) { drop(LEAVING); return askFirst() }
    get().setUser(null, { forget: true })
  }

  const first = personOf(person).user
  if (first) isStored(KNOWN, '1')         // signed in since before this was noted
  if (leftThere) isStored(LEAVING, first.id)
  // Signed out, but the server has not heard of it.
  const user = stored(LEAVING) === null && !leftThere ? first : null
  if (first && !user) { person = 'null'; isStored(PERSON, person); leaveBehind(first.id) }
  const opened = open(idOf(user))
  registerCustom(opened.S.customEx)

  return {
    ...opened,                            // S, full, clash, guestWork
    user,
    // full: the last edit did not fit in this browser's storage, so it is only in this tab.
    // clash: { items, more }, what was different here and on the server, until the person has seen it.
    // guestWork: somebody logged workouts here without an account; see addGuest.
    // The session has ended, but there was no room to store what is here. Nothing is sent or stored
    // until the same person has signed in again.
    ended: false,
    // The session has ended (ENDED), or somebody else has signed in in this browser (OTHER), but
    // something is being typed. It can still be saved, only on this device; then the page locks.
    closing: null,
    // The server does not work with this page any more: it has to be reloaded, by the person.
    outdated: false,
    // Everything here was replaced, but another device saved something first (CHANGED), or the
    // server is not the one the person was asked about (SERVER). Null, or see answerAsked.
    asking: null,
    // Why the server does not take what is here: TOO_LARGE, INVALID, DISK_FULL, or null.
    refused: null,
    // The server merges, and keeps a copy of what is overwritten. Null before its first answer.
    keepsCopies: null,
    ready: false,
    // True only while the server is known to hold exactly what is on this device.
    synced: false,
    // Instance capabilities from GET /api/config. `config.coach` is present only when the
    // owner has both enabled the Coach and connected a provider — every Coach entry point in
    // the app hangs off it, so an unconfigured instance renders exactly what it always did.
    config: null,

    // Mutate a draft of S via producer fn, then persist + schedule sync.
    update(mut, push = true) {
      if (!refresh()) return
      const S = clone(get().S)
      mut(S)
      persist(S, push)
    },
    /* Everything becomes `state`: a reset, or a backup. With an account this first sends what is
       unsent, so the server's copy of what goes away is complete. The answer:
       done; unchanged; full: unchanged, there is no room for it; asking: see `asking`;
       waiting: the server has not confirmed it, and is asked again until it does.
       `results`: those of this person for a trainer, which a backup still had. */
    async replaceAll(state, results = []) {
      const before = get().S, next = markEdits(before, tidy(state), Date.now())
      next._ts = Math.max(Date.now(), (before._ts || 0) + 1)
      // Only if there is room for it: what is here now must not be gone before it is replaced.
      const replace = known => {
        const was = record
        if (save(next, known)) { if (!get().user) noteEdit(who, TAB, record.seen[TAB], before, record.state); return true }
        record = was
        registerCustom(was.state.customEx)
        set({ S: was.state, full: loose })
        return false
      }
      if (!get().user) return replace({}) ? 'done' : 'full'
      const promised = get().keepsCopies, here = account()
      await get().sync()
      const { synced, keepsCopies } = get()
      if (!here() || !synced || (promised && !keepsCopies) || !refresh() || record.dirty) return 'unchanged'
      compose(next, true)
      if (unstored || !replace({ dirty: true, before: { active: get().S.active, merges: keepsCopies, results: results.filter(one => !received(get().S, one)) } })) { answered(); return 'full' }
      bounced = false
      set({ synced: false })
      await get().sync()
      return get().asking ? 'asking' : bounced ? 'unchanged' : here() && !record.before ? 'done' : 'waiting'
    },
    // "Replace that as well?" No keeps what is on the server, and what was edited here since.
    answerAsked(replace) {
      choice = replace ? 'replace' : 'keep'
      set({ asking: null })
      return get().sync()
    },

    // Something is typed that is not saved: until it is let go, nobody else gets this page.
    hold() {
      let held = true
      holds += 1
      return () => {
        if (!held) return
        held = false
        holds -= 1
        clearTimeout(holdTm)
        holdTm = setTimeout(closed, 300)
      }
    },

    isGuest: () => personOf(person).guest,
    setGuest(v) {
      if (get().user) return
      person = v ? '{"guest":true}' : 'null'
      if (!isStored(PERSON, person)) { drop(PERSON); person = v ? '{"guest":true}' : null }
      set({})
    },

    // Unsent work somebody left here when their session ended.
    workKept: () => keys(dataOf('')).some(key => ![dataOf(GUEST), dataOf(who)].includes(key)) || oldWorkOfOthers(who),
    known: () => stored(KNOWN) !== null || get().workKept(),
    guestKept: () => !!get().user && get().guestWork,
    // The guest's work becomes this person's. It leaves the guest only when it is stored here.
    addGuest() {
      const raw = stored(dataOf(GUEST)), guest = recordOf(raw)
      if (!get().user || !guest || !refresh()) return
      const { state, clashes } = addGuestWork(get().S, guest.state), two = clashes.find(one => one.list === 'active')
      if (!keepClashes(clashes.filter(one => one !== two))) return
      persist(tidy(state))
      if (get().full) return
      // Two workouts cannot run at once: the guest's waits until this one is finished.
      if (two) isStored(dataOf(GUEST), textOf({ ...guest, state: { ...clone(DEF), unit: guest.state.unit, active: guest.state.active } }))
      else clear({ key: dataOf(GUEST), names: [dataOf(GUEST), ...notedIn(GUEST, guest)], raw })
      set({ guestWork: !!two })
    },
    // The person has seen them, so they leave the storage.
    clashTold() {
      settled.push(...(get().clash?.items || []))
      drop(clashOf(who))
      set({ clash: null })
      if (!get().synced) get().sync()
    },

    // The signed-in person, or null. Everybody's data stays where it is, under their own name.
    // `created`: a new profile, which takes over what was logged here without one.
    // `forget`: signed out on purpose, so this person's data leaves the device.
    setUser(u, { forget = false, created = false } = {}) {
      const { user: before } = get(), id = idOf(u)
      const note = () => {
        person = personText(u)
        if (!isStored(PERSON, person)) { drop(PERSON); person = null }
        if (u) { drop(LEAVING); isStored(KNOWN, '1') }
      }
      if (idOf(before) === id) {
        if (!u) return
        note()
        set({ user: u, ended: false, closing: null })
        return
      }
      // Something is typed here that belongs to the person before. The other tabs hear of it now, and
      // this page once that is saved or given up: until then it is behind what is stored, see `foreign`.
      if (holds && before) {
        const was = person
        if (u) note()
        person = was
        close(u ? 'OTHER' : 'ENDED')
        return
      }
      const guest = created && !before ? { S: get().S, raw: stored(dataOf(GUEST)) } : null
      if (loose && !forget && !guest) throw new Error(t(FULL))
      userGeneration += 1
      line = { last: Promise.resolve() }
      clearTimeout(pushTm); clearTimeout(saveTm); clearTimeout(oldTm); clearTimeout(leftTm)
      pushTm = saveTm = oldTm = leftTm = null
      const left = who
      unstored = choice = rejected = agreed = source = damaged = null
      loose = doubt = again = turned = false
      settled = []
      wait = 30
      notBefore = 0
      note()
      if (before) {
        if (forget) { wipe(left); dropOld() }
        else leaveBehind(left)
      }
      set({ ...open(id), user: u, synced: false, asking: null, refused: null, ended: false, closing: null })
      if (guest && !record.dirty && (hasWork(guest.S) || guest.S.active) && !hasWork(get().S)) {
        source = guest.raw && { key: dataOf(GUEST), names: [dataOf(GUEST), ...notedIn(GUEST, recordOf(guest.raw))], raw: guest.raw }
        if (!save(guest.S, { dirty: true })) loose = true
        set({ guestWork: false })
      }
      if (!get().full && stored(PERSON) === null) note()
    },

    // Sends what is unsent and takes what is new, one save at a time.
    sync: () => inLine(async () => {
      let rounds = 0
      while (await round()) if (++rounds === 10) return later(wait)      // whatever goes on there, not without a pause
    }),

    // What goes into a backup file.
    backup: () => backupOf(get().S, idOf(get().user), ownResults()),
    // What a sign-out now would take off this device for good, or null.
    unsent() {
      const { user, S } = get()
      if (!user) return null
      const left = {
        changes: record.dirty || loose, active: !!S.active,
        results: ownResults().length > 0,
        versions: !!clashOn(user.id),
        meals: Object.keys(parse(stored(mealTapsOf(user.id))) || {}).length > 0      // these stay, but are not sent before this person is back
      }
      return Object.values(left).some(Boolean) ? left : null
    },

    // Sends what is left, then signs out. If something cannot be sent, stays signed in and returns
    // what that is; `anyway` is the answer of somebody who has been asked.
    signOut: (anyway = false) => leave(anyway, false),

    // "Sign out everywhere": the server bumps this profile's session version, which kills every
    // session it has on any device — this browser included, so the app has to end up exactly
    // where a normal signOut leaves it. Unlike signOut the request is NOT swallowed: if it fails
    // the sessions elsewhere are all still valid, and wiping this device's copy of the data
    // would sign the user out of the one place the bump didn't reach. Caller reports the error.
    signOutAll: (anyway = false) => leave(anyway, true),

    // The account is gone from the server, so nothing of it stays here. The session may have ended before this heard of it.
    forgetDeleted(id) {
      if (get().user?.id === id) get().setUser(null, { forget: true })
      wipe(id)
      drop(mealTapsOf(id))
    },

    // Demo build only: drop the seeded example profile back in (Settings → "Reset demo data").
    // Dynamic import so the generator never ships in a self-hosted bundle.
    async resetDemo() {
      const { buildDemoState } = await import('../lib/demoSeed.js')
      persist(Object.assign(clone(DEF), buildDemoState()), false)
    },

    // Boot: ask the server who we are, then pull.
    async boot() {
      const generation = userGeneration
      // Mobile build: no backend either — restore from the file mirror (the durable copy;
      // localStorage may have been evicted since the last run) and go straight in.
      if (MOBILE) {
        const saved = await nativeLoad()
        const S = get().S
        if (saved && (!hasData(S) || (saved._ts || 0) >= (S._ts || 0))) {
          persist(Object.assign(clone(DEF), saved), false)
        } else if (hasData(S)) {
          nativeSave(S)   // first run after an update from a file-less version: seed the mirror
        }
        get().setGuest(true)
        syncReminder(get().S)
        set({ ready: true })
        return
      }
      // Demo build (GitHub Pages): no backend at all — seed once, stay in guest mode.
      if (DEMO) {
        if (!localStorage.getItem(DEMO_SEEDED)) {
          localStorage.setItem(DEMO_SEEDED, '1')
          await get().resetDemo()
        }
        get().setGuest(true)
        set({ ready: true })
        return
      }
      // Signed out without a connection last time: that holds.
      const leaving = farewell()
      // Instance capabilities are public and needed whether or not anyone is signed in.
      try { set({ config: await api('/api/config') }) } catch (e) { /* offline — assume nothing extra */ }
      await leaving
      try {
        if (generation !== userGeneration) return
        if (stored(LEAVING) !== null) return
        const me = await api('/api/me')
        if (generation !== userGeneration) return
        get().setUser(me.user)
        await get().sync()
        // Re-stamp the reminder's timezone on every load — keeps it correct if you're travelling,
        // without needing to revisit Settings.
        const tz = localTZ()
        if (get().S.reminder?.on && get().S.reminder.tz !== tz) {
          get().update(s => { s.reminder = { ...s.reminder, tz } })
        }
      } catch (e) {
        if (e.status === 401 && generation === userGeneration && get().user) lock()
      } finally { set({ ready: true }) } // also if the person changed while it started
    }
  }
})

export { DEF, hasData }
