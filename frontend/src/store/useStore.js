import { create } from 'zustand'
import { api } from '../lib/api.js'
import { localTZ } from '../lib/format.js'
import { registerCustom } from '../lib/exercises.js'
import { DEMO, DEMO_SEEDED } from '../lib/demo.js'
import { MOBILE, nativeLoad, nativeSave, syncReminder } from '../lib/mobile.js'
import { assignedOutbox } from '../lib/coaching/outbox.js'
import { DEF, clone, hasData, same, withDefaults } from '../lib/state.js'
import { markEdits, mergeStates } from '../lib/merge-states.js'

const KEY = 'gym_state_v1'
const OWNER = 'gym_state_owner'
// Has the server got what is here? '0' yes, '1' no. 'check': no, and compare with the server before
// uploading, because this copy was put away for a while. 'guest': logged without an account. Not
// there: saved by an older version, which only wrote '1' after a failed upload, so nobody knows.
const DIRTY = 'gym_dirty'
// The _ts of the server copy this device last saw, and of uploads whose answer never came.
const SEEN = 'gym_seen'
// Work put away until its owner is back: { dirty, state }.
const VAULT = 'gym_vault_', GUEST_VAULT = 'gym_guest_vault'
const vaultOf = id => id ? VAULT + id : GUEST_VAULT
// Records that were different here and on the server: { told, items: clashes from mergeStates }.
const CLASH = 'gym_clash_'

const read = (key, fallback = null) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback } }
const loadState = () => withDefaults(read(KEY))
// What an upload is about. The workout in progress stays on the device.
const personal = ({ active, _ts, ...rest }) => JSON.stringify(rest)

export const useStore = create((set, get) => {
  let pushTm = null
  let saveTm = null
  let userGeneration = 0
  let saved = localStorage.getItem(KEY)   // what this tab last read or wrote there
  // Another tab signed in or out: the data on this device is no longer this tab's to touch.
  const foreign = () => (localStorage.getItem(OWNER) || null) !== (get().user?.id || null)
  // Says whether the account a request was sent for is still the one here.
  const account = () => { const generation = userGeneration; return () => generation === userGeneration && !!get().user && !foreign() }
  // A request that never ends would hold up every one after it.
  const call = (path, options) => api(path, { ...options, signal: AbortSignal.timeout?.(60_000) })
  const mark = (key, value) => { try { localStorage.setItem(key, value) } catch { localStorage.removeItem(key) } }   // missing means "unsure"

  // Mobile build: mirror the state into a file in the app's data directory (survives WebView
  // storage eviction) and keep the native reminder schedule in step with the weekly plan.
  const nativePersist = () => {
    clearTimeout(saveTm)
    saveTm = setTimeout(() => { saveTm = null; nativeSave(get().S); syncReminder(get().S) }, 800)
  }

  const save = S => {
    registerCustom(S.customEx)
    const raw = JSON.stringify(S)
    let full = false
    try { localStorage.setItem(KEY, raw); saved = raw } catch {
      // The spare copy goes first: everything in it is in S as well.
      if (get().user) localStorage.removeItem(vaultOf(get().user.id))
      try { localStorage.setItem(KEY, raw); saved = raw } catch { full = true }
    }
    set({ S, full })
    if (MOBILE) nativePersist()
  }
  // Another tab may have saved something since; edits here build on that.
  const refresh = () => {
    if (foreign()) { globalThis.location?.reload(); return false }
    if (localStorage.getItem(KEY) !== saved && !get().full) {
      saved = localStorage.getItem(KEY)
      const S = loadState()
      registerCustom(S.customEx)
      set({ S })
    }
    return true
  }
  const persist = (S, push = true) => {
    const { S: before, user } = get()
    const now = Math.max(Date.now(), (before._ts || 0) + 1)
    S = markEdits(before, S, now)
    const changed = personal(S) !== personal(before)
    S._ts = changed ? now : before._ts
    // Marked before it is saved, so a reload at any moment still knows.
    const dirty = localStorage.getItem(DIRTY)
    if (changed && user && (!dirty || dirty === '0')) mark(DIRTY, dirty ? '1' : 'check')
    save(S)
    if (push && user) {
      set({ synced: false })
      clearTimeout(pushTm)
      pushTm = setTimeout(() => get().pushState(), 1500)
    }
  }

  // A setting changed right before switching away/closing the tab must not get lost mid-debounce
  // (e.g. setting the reminder time then immediately backgrounding to test it). On mobile the
  // same applies to the file mirror — backgrounding is often the last thing before the OS
  // kills the app.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return
    if (MOBILE && saveTm) {
      clearTimeout(saveTm)
      saveTm = null
      nativeSave(get().S)
    }
    if (pushTm) {
      clearTimeout(pushTm)
      pushTm = null
      get().pushState()
    }
  })

  globalThis.window?.addEventListener?.('storage', e => { if (e.key === OWNER || e.key === KEY) refresh() })

  const isUnsent = () => {
    const dirty = localStorage.getItem(DIRTY)
    return dirty !== '0' && (!!dirty || hasData(get().S))
  }
  // Puts the work on this device away under its owner. What the server already has is not kept.
  const putAway = id => {
    const { S, full } = get(), dirty = localStorage.getItem(DIRTY), raw = localStorage.getItem(KEY)
    const state = full ? S : read(KEY)
    // Taken out first: there may be no room for two copies.
    const there = [KEY, DIRTY, SEEN, OWNER].map(key => [key, localStorage.getItem(key)]).filter(([, value]) => value !== null)
    for (const [key] of there) localStorage.removeItem(key)
    if (!state || !(state.active || dirty === '1' || (dirty !== '0' && hasData(state)))) return
    const keep = copy => localStorage.setItem(vaultOf(id), `{"dirty":${JSON.stringify(dirty)},"state":${copy}}`)
    try {
      if (!full) return keep(raw)
      try { keep(JSON.stringify(S)) } catch (e) { if (!raw) throw e; keep(raw) }   // what is only in memory may be too big
    } catch (e) {
      for (const [key, value] of there) localStorage.setItem(key, value)
      throw e
    }
  }
  const takeOut = id => {
    const vault = read(vaultOf(id))
    localStorage.removeItem(vaultOf(id))
    if (id) mark(DIRTY, !vault || vault.dirty === '0' ? '0' : vault.dirty === 'guest' ? 'guest' : 'check')
    if (vault) return save(withDefaults(vault.state))
    saved = null
    registerCustom([])
    set({ S: clone(DEF), full: false })
  }
  // The session has ended, or belongs to somebody else. Nothing is deleted.
  const lock = () => {
    localStorage.removeItem('gym_guest')
    get().setUser(null)
  }

  // One request at a time, in order; asking twice for one that has not started yet is asking once.
  // A new account gets a new line, and what still waits in the old one is dropped.
  let line = { last: Promise.resolve() }
  const inLine = (kind, job) => {
    const mine = line
    return mine[kind] ||= mine.last = mine.last.then(async () => {
      mine[kind] = null
      try { if (mine === line) await job() } catch { set({ synced: false }) }
    })
  }

  const take = state => {
    save({ ...withDefaults(state), active: get().S.active })
    mark(DIRTY, '0'); mark(SEEN, String(state._ts))
    set({ synced: true })
  }
  // Both copies may have something the other lacks. There is no copy both once shared, so nothing
  // counts as deleted; where both have the same record in two versions, both are kept aside.
  const join = state => {
    const { S, user } = get(), { state: joined, clashes } = mergeStates(null, S, state)
    if (clashes.length) {
      const { items } = read(CLASH + user.id, { items: [] })
      localStorage.setItem(CLASH + user.id, JSON.stringify({ told: false, items: [...items, ...clashes.filter(one => !items.some(item => same(item, one)))] }))
      set({ clash: clashes })
    }
    joined._ts = Math.max(Date.now(), (S._ts || 0) + 1, (state._ts || 0) + 1)
    save(withDefaults(joined))
    mark(DIRTY, '1'); mark(SEEN, String(state._ts))
    // A spare until the server has confirmed the joined copy.
    try { localStorage.setItem(vaultOf(user.id), JSON.stringify({ dirty: 'check', state: S })) } catch { /* no room: the joined copy is saved */ }
  }

  const failed = e => {
    if (e.status === 401) return lock()
    set({ synced: false })
  }
  const push = async () => {
    if (!get().user || !refresh()) return
    if (!['0', '1'].includes(localStorage.getItem(DIRTY))) return pull()
    const here = account(), userId = get().user.id
    clearTimeout(pushTm)
    pushTm = null
    try {
      const me = await call('/api/me')
      if (!here()) return
      if (me.user?.id !== userId) return lock()
      const sent = get().S, raw = saved
      mark(SEEN, [...new Set([...(localStorage.getItem(SEEN) || '').split('|'), String(sent._ts)])].slice(-20).join('|'))
      await call('/api/data', { method: 'PUT', body: JSON.stringify({ state: sent }) })
      if (!here()) return
      mark(SEEN, String(sent._ts))
      localStorage.removeItem(vaultOf(userId))
      // The answer is about what was sent, not about what was logged here or in another tab since.
      if (personal(get().S) !== personal(sent) || (localStorage.getItem(KEY) !== raw && localStorage.getItem(KEY) !== saved)) return
      mark(DIRTY, '0')
      set({ synced: true })
    } catch (e) { if (here()) failed(e) }
  }
  const pull = async () => {
    if (!get().user || !refresh()) return
    const here = account(), userId = get().user.id
    try {
      const [me, { state }] = await Promise.all([call('/api/me'), call('/api/data')])
      if (!here()) return
      if (me.user?.id !== userId) return lock()
      refresh()
      const { S } = get(), unsent = isUnsent()
      if (!state) {
        if (!unsent && !hasData(S)) return set({ synced: true })
        mark(DIRTY, '1')
        return await push()
      }
      if (localStorage.getItem(DIRTY) === 'guest') {
        // An account with its own data does not get the guest's mixed in; it is back after signing out.
        if (hasData(S)) localStorage.setItem(GUEST_VAULT, JSON.stringify({ dirty: null, state: { ...S, active: null } }))
        return take(state)
      }
      const known = (localStorage.getItem(SEEN) || '').split('|').includes(String(state._ts))
      if (!unsent && (known || !hasData(S) || (state._ts || 0) >= (S._ts || 0))) return take(state)
      if (known) mark(DIRTY, '1')
      else join(state)
      await push()
    } catch (e) { if (here()) failed(e) }
  }

  return {
    S: (() => { const s = loadState(); registerCustom(s.customEx); return s })(),
    user: (() => {
      const user = read('gym_user')
      if (user && !localStorage.getItem(OWNER)) mark(OWNER, user.id)   // data from before owners were written down
      return user
    })(),
    // The last edit did not fit in this browser's storage, so it is only in this tab.
    full: false,
    // Records that were different here and on the server, until the person has been told.
    clash: (() => { const kept = read(CLASH + read('gym_user')?.id); return kept && !kept.told ? kept.items : null })(),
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
    replaceState(S, push = false) { if (refresh()) persist(clone(S), push) },

    isGuest: () => localStorage.getItem('gym_guest') === '1',
    setGuest(v) { if (v) localStorage.setItem('gym_guest', '1'); else localStorage.removeItem('gym_guest'); set({}) },

    // Unsent work somebody left here when their session ended.
    workKept: () => Object.keys(localStorage).some(key => key.startsWith(VAULT)),
    guestKept: () => !!localStorage.getItem(GUEST_VAULT),
    clashTold() {
      const key = CLASH + get().user?.id
      mark(key, JSON.stringify({ ...read(key), told: true }))
      set({ clash: null })
    },

    // `forget`: signed out on purpose, so this person's data leaves the device.
    setUser(u, { forget = false } = {}) {
      const previousId = get().user?.id || localStorage.getItem(OWNER) || null
      const nextId = u?.id || null
      if (get().user?.id !== nextId) { userGeneration += 1; line = { last: Promise.resolve() }; set({ synced: false }) }
      if (u) localStorage.removeItem('gym_guest')
      else localStorage.removeItem('gym_user')
      if (previousId !== nextId) {
        clearTimeout(pushTm)
        clearTimeout(saveTm)
        pushTm = saveTm = null
        // Guest work stays where it is and becomes the account's, unless the account has its own.
        if (!previousId && !localStorage.getItem(vaultOf(nextId))) mark(DIRTY, hasData(get().S) || get().S.active ? 'guest' : '0')
        else {
          putAway(previousId)
          if (forget) for (const key of [vaultOf(previousId), CLASH + previousId]) localStorage.removeItem(key)
          set({ user: u })
          takeOut(nextId)
        }
      }
      if (u) { mark('gym_user', JSON.stringify(u)); mark(OWNER, u.id) }
      const kept = u && read(CLASH + u.id)
      set({ user: u, clash: kept && !kept.told ? kept.items : null })
    },

    pushState: () => inLine('push', push),
    pullState: () => inLine('pull', pull),

    // What a sign-out now would take off this device for good, or null.
    unsent() {
      const { user, S } = get()
      if (!user) return null
      const left = {
        changes: isUnsent(), active: !!S.active,
        results: assignedOutbox.pending(user.id).length > 0,
        versions: !!localStorage.getItem(CLASH + user.id)
      }
      return Object.values(left).some(Boolean) ? left : null
    },

    // Sends what is left, then signs out. If something cannot be sent, stays signed in and returns
    // what that is; `anyway` is the answer of somebody who has been asked.
    async signOut(anyway = false) {
      if (!anyway) {
        await get().pushState()
        const left = get().unsent()
        if (left) return left
      }
      try { await api('/api/logout', { method: 'POST', body: '{}' }) } catch (e) { /* */ }
      localStorage.removeItem('gym_guest')
      get().setUser(null, { forget: true })
    },

    // "Sign out everywhere": the server bumps this profile's session version, which kills every
    // session it has on any device — this browser included, so the app has to end up exactly
    // where a normal signOut leaves it. Unlike signOut the request is NOT swallowed: if it fails
    // the sessions elsewhere are all still valid, and wiping this device's copy of the data
    // would sign the user out of the one place the bump didn't reach. Caller reports the error.
    async signOutAll(anyway = false) {
      if (!anyway) {
        await get().pushState()
        const left = get().unsent()
        if (left) return left
      }
      await api('/api/logout/all', { method: 'POST', body: '{}' })
      localStorage.removeItem('gym_guest')
      get().setUser(null, { forget: true })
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
      // Instance capabilities are public and needed whether or not anyone is signed in.
      try { set({ config: await api('/api/config') }) } catch (e) { /* offline — assume nothing extra */ }
      try {
        if (generation !== userGeneration) return
        const me = await api('/api/me')
        if (generation !== userGeneration) return
        get().setUser(me.user)
        await get().pullState()
        // Re-stamp the reminder's timezone on every load — keeps it correct if you're travelling,
        // without needing to revisit Settings.
        const tz = localTZ()
        if (get().S.reminder?.on && get().S.reminder.tz !== tz) {
          get().update(s => { s.reminder = { ...s.reminder, tz } })
        }
      } catch (e) {
        if (e.status === 401 && generation === userGeneration) {
          if (get().user || localStorage.getItem(OWNER)) lock()
          else get().setUser(null)
        }
      }
      set({ ready: true })
    }
  }
})

export { DEF, hasData }
