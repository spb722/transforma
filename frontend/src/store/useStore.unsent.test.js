// Work that has not reached the server is never deleted because a session ended, and never
// reaches anybody but its owner.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api }))
vi.mock('../lib/format.js', () => ({ localTZ: () => 'UTC' }))
vi.mock('../lib/exercises.js', () => ({ registerCustom: vi.fn() }))
vi.mock('../lib/demo.js', () => ({ DEMO: false, DEMO_SEEDED: 'demo' }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false }))

const workout = (id, w = 60) => ({ id, d: '2026-12-20', start: 1, end: 2, name: 'Push ' + id, entries: [{ id: '0025', sets: [{ w, r: 8, done: true }] }] })
const sets = state => Object.fromEntries(state.workouts.map(w => [w.id, w.entries[0].sets[0].w]))
const copy = value => JSON.parse(JSON.stringify(value))
const log = (id, w) => s => { s.workouts.push(workout(id, w)) }
const remove = id => s => { s.workouts = s.workouts.filter(w => w.id !== id) }

// Behaves like GET /api/me, GET and PUT /api/data in api/server.js.
let server
function serve(path, options = {}) {
  const fail = status => Promise.reject(Object.assign(new Error('HTTP ' + status), { status }))
  if (server.offline) return Promise.reject(new TypeError('Failed to fetch'))
  if (path === '/api/config') return Promise.resolve({})
  const who = server.session[here.name]
  server.calls.push((options.method || 'GET') + ' ' + path)
  if (!who) return fail(401)
  if (path === '/api/me') return Promise.resolve({ user: { id: who, name: who } })
  if (path !== '/api/data') { if (path.startsWith('/api/logout')) server.session[here.name] = null; return Promise.resolve({ ok: true }) }
  if (options.method !== 'PUT') return Promise.resolve({ state: copy(server.states[who] || null) })
  if (server.refusePut) return fail(server.refusePut)
  const { state } = JSON.parse(options.body)
  delete state.active
  server.states[who] = state
  if (server.loseAnswer) { server.loseAnswer = false; return Promise.reject(new TypeError('Failed to fetch')) }
  return Promise.resolve({ ok: true })
}

// Storage of one browser. `room` is how many characters fit, like the real limit.
function browserStorage(values, room = Infinity) {
  const used = () => [...values].reduce((n, [k, v]) => n + k.length + v.length, 0)
  const storage = { room }
  const methods = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => {
      if (storage.refuse?.test(key)) throw new Error('full')
      const grows = key.length + String(value).length - (values.has(key) ? key.length + values.get(key).length : 0)
      if (used() + grows > storage.room) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
      values.set(key, String(value))
    },
    removeItem: key => values.delete(key)
  }
  return new Proxy(storage, {
    get: (target, key) => methods[key] || target[key],
    ownKeys: () => [...values.keys()],
    getOwnPropertyDescriptor: (_, key) => values.has(key) ? { value: values.get(key), enumerable: true, configurable: true } : undefined
  })
}

let here
const listeners = {}
async function open(device) {              // a page load: same storage, new memory
  here = device
  globalThis.localStorage = device.storage
  vi.resetModules()
  device.store = (await import('./useStore.js')).useStore
  device.listeners = { ...listeners }
  return device
}
const device = name => { const values = new Map(); return { name, values, storage: browserStorage(values) } }
const use = d => { here = d; globalThis.localStorage = d.storage; return d.store.getState() }
const S = d => d.store.getState().S
const signIn = async (d, id) => { server.session[d.name] = id; use(d).setUser({ id, name: id }); await use(d).pullState() }

let A
beforeEach(async () => {
  api.mockReset(); api.mockImplementation(serve)
  vi.useFakeTimers({ now: Date.parse('2026-12-27T10:00:00Z') })
  server = { states: {}, session: {}, calls: [] }
  const listen = (name, fn) => { listeners[name] = fn }
  globalThis.document = { addEventListener: listen, visibilityState: 'visible' }
  globalThis.window = { addEventListener: listen }
  globalThis.location = { reload: vi.fn() }
  A = await open(device('A'))
})
afterEach(() => {
  vi.useRealTimers()
  for (const name of ['localStorage', 'document', 'window', 'location']) delete globalThis[name]
})
const later = ms => vi.advanceTimersByTimeAsync(ms)

describe('one push at a time', () => {
  beforeEach(async () => { await signIn(A, 'a'); use(A).update(log('one', 10)); await use(A).pushState() })

  it('an answer clears only what it sent', async () => {
    let answer, open = 0, most = 0
    api.mockImplementation((path, options) => {
      if (options?.method !== 'PUT') return serve(path, options)
      most = Math.max(most, ++open)
      const done = serve(path, options)
      return new Promise(resolve => { answer = () => { open--; resolve(done) } })
    })
    use(A).update(log('two', 20)); const first = use(A).pushState(); await later(0)
    use(A).update(log('three', 30)); const second = use(A).pushState(); const third = use(A).pushState()
    await later(0); answer(); await first
    expect(A.store.getState().synced).toBe(false)
    await later(0); answer(); await Promise.all([second, third])
    expect(most).toBe(1)
    expect(A.store.getState().synced).toBe(true)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
  })

  it('ticking a set is not an unsent change', async () => {
    use(A).update(s => { s.active = { id: 'now', entries: [] } })
    expect(A.values.get('gym_dirty')).toBe('0')
  })

  it('an edit made while the answer is on its way survives a reload', async () => {
    const putting = api.getMockImplementation()
    api.mockImplementation((path, options) => {
      const done = putting(path, options)
      if (options?.method === 'PUT') use(A).update(log('during', 40))
      return done
    })
    use(A).update(log('two', 20)); await use(A).pushState()
    api.mockImplementation(serve)
    await open(A); await use(A).boot()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, during: 40 })
  })

  it('sending again after a lost answer leaves one of each', async () => {
    server.loseAnswer = true
    use(A).update(log('two', 20)); await use(A).pushState()
    expect(A.store.getState().synced).toBe(false)
    await use(A).pushState()
    expect(server.states.a.workouts.map(w => w.id)).toEqual(['one', 'two'])
    expect(A.store.getState().synced).toBe(true)
  })

  it('an edit followed at once by a reload is still sent', async () => {
    await later(5000)
    use(A).update(log('quick', 45)); use(A).update(remove('one'))
    expect(A.values.get('gym_dirty')).toBe('1')
    await open(A); await use(A).boot()
    expect(sets(S(A))).toEqual({ quick: 45 })
    expect(sets(server.states.a)).toEqual({ quick: 45 })
  })
})

describe('when the session has ended', () => {
  beforeEach(async () => {
    await signIn(A, 'a'); use(A).update(log('sent', 10)); await use(A).pushState()
    use(A).update(log('unsent', 72.5)); use(A).update(s => { s.active = { id: 'now', entries: [] } })
    server.session.A = null
    await use(A).pushState()
  })

  it('asks for sign in, and the same person gets everything back', async () => {
    expect(A.store.getState().user).toBeNull()
    expect(S(A).workouts).toEqual([])
    expect(use(A).workKept()).toBe(true)
    await open(A)                                    // the page may be closed in between
    await signIn(A, 'a')
    expect(sets(S(A))).toEqual({ sent: 10, unsent: 72.5 })
    expect(S(A).active.id).toBe('now')
    expect(sets(server.states.a)).toEqual({ sent: 10, unsent: 72.5 })
  })

  it('another person neither sees nor uploads it, and the owner still gets it back later', async () => {
    await signIn(A, 'b')
    expect(S(A).workouts).toEqual([]); expect(S(A).active).toBeNull()
    use(A).update(log('of-b', 5)); await use(A).pushState()
    expect(sets(server.states.b)).toEqual({ 'of-b': 5 })
    expect(await use(A).signOut()).toBeFalsy()
    await signIn(A, 'a')
    expect(sets(S(A))).toEqual({ sent: 10, unsent: 72.5 })
    expect(sets(server.states.a)).toEqual({ sent: 10, unsent: 72.5 })
    expect(sets(server.states.b)).toEqual({ 'of-b': 5 })
  })

  it('keeps results waiting for the trainer with their owner', async () => {
    const key = 'transforma_coaching_outbox_v1_a', waiting = JSON.stringify([{ sessionId: 's1' }])
    A.storage.setItem(key, waiting)
    await signIn(A, 'b'); await use(A).signOut(); await signIn(A, 'a')
    expect(A.values.get(key)).toBe(waiting)
  })

  it('leaves nothing behind when everything had been sent', async () => {
    await signIn(A, 'a'); use(A).update(s => { s.active = null }); await use(A).pushState()
    server.session.A = null; await use(A).pushState()
    expect(use(A).workKept()).toBe(false)
    expect([...A.values.values()].join()).not.toContain('Push')
  })

  it('gives back a workout in progress without sending the old copy around it', async () => {
    await signIn(A, 'a')                                 // everything sent, the workout still open
    server.session.A = null; await use(A).pushState()
    server.states.a = { ...server.states.a, workouts: [...server.states.a.workouts, workout('other-device', 33)], _ts: Date.now() + 1 }
    await signIn(A, 'a')
    expect(S(A).active.id).toBe('now')
    expect(sets(S(A))).toEqual({ sent: 10, unsent: 72.5, 'other-device': 33 })
    expect(sets(server.states.a)).toEqual({ sent: 10, unsent: 72.5, 'other-device': 33 })
  })

  it('does the same when the server answers 401 while the page is opening', async () => {
    await signIn(A, 'a'); server.offline = true
    use(A).update(log('offline', 20)); await use(A).pushState()
    server.offline = false; server.session.A = null
    await open(A); await use(A).boot()
    expect(A.store.getState().user).toBeNull()
    await signIn(A, 'a')
    expect(sets(server.states.a)).toEqual({ sent: 10, unsent: 72.5, offline: 20 })
  })

})

describe('coming back when another device has uploaded meanwhile', () => {
  // W1 was logged here and not sent when the session ended; W2 arrived from another device.
  const away = async (elsewhere, here = log('w1', 72.5)) => {
    await signIn(A, 'a'); use(A).update(log('old', 60)); await use(A).pushState()
    use(A).update(here); server.session.A = null; await use(A).pushState()
    await later(1000)
    server.states.a = { ...copy(server.states.a), _ts: Date.now() }
    elsewhere(server.states.a)
  }

  it('both workouts end up on the server and here, with their own sets', async () => {
    await away(log('w2', 100)); await signIn(A, 'a')
    expect(sets(server.states.a)).toEqual({ old: 60, w1: 72.5, w2: 100 })
    expect(sets(S(A))).toEqual({ old: 60, w1: 72.5, w2: 100 })
    expect(A.store.getState().clash).toBeNull()
    expect(use(A).workKept()).toBe(false)                // confirmed: the spare is gone
  })

  it('an edit made before the comparison does not send the old copy', async () => {
    await away(log('w2', 100))
    server.session.A = 'a'; use(A).setUser({ id: 'a', name: 'a' })
    use(A).update(log('w3', 50)); await use(A).pushState()
    expect(sets(server.states.a)).toEqual({ old: 60, w1: 72.5, w2: 100, w3: 50 })
  })

  it('keeps the spare until the server has confirmed the joined copy', async () => {
    await away(log('w2', 100)); server.refusePut = 500; await signIn(A, 'a')
    expect(sets(S(A))).toEqual({ old: 60, w1: 72.5, w2: 100 })
    expect(use(A).workKept()).toBe(true)
    server.refusePut = null; await open(A); await use(A).boot()
    expect(sets(server.states.a)).toEqual({ old: 60, w1: 72.5, w2: 100 })
    expect(use(A).workKept()).toBe(false)
  })

  it('a deletion stays a deletion when the server has not changed', async () => {
    await signIn(A, 'a'); use(A).update(log('old', 60)); await use(A).pushState()
    use(A).update(remove('old')); server.offline = true; await use(A).pushState(); server.offline = false
    await use(A).pullState()
    expect(sets(server.states.a)).toEqual({})
  })

  it('two versions of one workout: one is used, both are kept, and the person is told', async () => {
    const weigh = w => s => { s.workouts[0].entries[0].sets[0].w = w }
    await away(weigh(99), weigh(65)); await signIn(A, 'a')
    expect([65, 99]).toContain(sets(S(A)).old)
    expect(sets(server.states.a)).toEqual(sets(S(A)))
    const kept = () => JSON.parse(A.values.get('gym_clash_a')).items.map(({ kept, other }) => [kept, other].map(w => w.entries[0].sets[0].w).sort())
    expect(kept()).toEqual([[65, 99]])
    expect(A.store.getState().clash.map(({ other }) => other.name)).toEqual(['Push old'])
    await open(A)
    expect(A.store.getState().clash).toHaveLength(1)     // not told yet
    use(A).clashTold(); await open(A)
    expect(A.store.getState().clash).toBeNull()
    expect(kept()).toEqual([[65, 99]])
    expect((await use(A).signOut()).versions).toBe(true)
    await use(A).signOut(true)
    expect(A.values.has('gym_clash_a')).toBe(false)
  })

  it('of two versions, the one edited last is used', async () => {
    const weigh = w => s => { s.workouts[0].entries[0].sets[0].w = w }
    await away(s => { weigh(99)(s); s.workouts[0].edited = Date.now() }, weigh(65)); await signIn(A, 'a')
    expect(sets(S(A)).old).toBe(99)
  })

  it('uploads nothing when there is no room to keep the other version', async () => {
    const weigh = w => s => { s.workouts[0].entries[0].sets[0].w = w }
    await away(weigh(99), weigh(65)); const before = copy(server.states.a)
    A.storage.room = [...A.values].reduce((n, [k, v]) => n + k.length + v.length, 0) + 120
    await signIn(A, 'a')
    expect(server.states.a).toEqual(before)
    expect(sets(S(A))).toEqual({ old: 65 })
    expect(A.store.getState().synced).toBe(false)
  })

  it('an upload whose answer was lost is not mistaken for another device', async () => {
    await signIn(A, 'a'); use(A).update(log('one', 10)); use(A).update(log('two', 20))
    server.loseAnswer = true; await use(A).pushState()
    use(A).update(remove('one')); await use(A).pullState()
    expect(sets(server.states.a)).toEqual({ two: 20 })
  })
})

describe('whose work it is', () => {
  it('uploads nothing while the browser is signed in as somebody else', async () => {
    await signIn(A, 'a'); use(A).update(log('of-a', 10))
    server.session.A = 'b'
    await use(A).pushState()
    expect(server.states.b).toBeUndefined()
    expect(A.store.getState().user).toBeNull()
    await signIn(A, 'a')
    expect(sets(server.states.a)).toEqual({ 'of-a': 10 })
  })
  it('puts the work away when the page opens as somebody else', async () => {
    await signIn(A, 'a'); server.offline = true; use(A).update(log('of-a', 10)); await use(A).pushState()
    server.offline = false; server.session.A = 'b'
    await open(A); await use(A).boot()
    expect(A.store.getState().user.id).toBe('b'); expect(S(A).workouts).toEqual([])
    expect(server.states.b?.workouts || []).toEqual([])
    await signIn(A, 'a')
    expect(sets(S(A))).toEqual({ 'of-a': 10 })
  })
  it('guest work done before the owner is back waits for the guest', async () => {
    await signIn(A, 'a'); use(A).update(log('of-a', 10)); server.session.A = null; await use(A).pushState()
    use(A).setGuest(true); use(A).update(log('guest', 1))
    await signIn(A, 'a')
    expect(sets(S(A))).toEqual({ 'of-a': 10 })
    expect(use(A).guestKept()).toBe(true)
    await open(A); await use(A).boot(); await use(A).signOut()
    expect(sets(S(A))).toEqual({ guest: 1 })
    expect(use(A).guestKept()).toBe(false)
    expect(sets(server.states.a)).toEqual({ 'of-a': 10 })
  })
  it('guest work is neither mixed into an account with its own data nor lost', async () => {
    use(A).setGuest(true); use(A).update(log('guest', 1))
    server.states.a = { workouts: [workout('mine')], _ts: 1 }
    await signIn(A, 'a')
    expect(sets(S(A))).toEqual({ mine: 60 })
    expect(sets(server.states.a)).toEqual({ mine: 60 })
    await use(A).signOut()
    expect(sets(S(A))).toEqual({ guest: 1 })
  })
  it('a new profile takes the guest work with it', async () => {
    use(A).setGuest(true); use(A).update(log('guest', 1))
    await signIn(A, 'new')
    expect(sets(server.states.new)).toEqual({ guest: 1 })
  })
})

describe('signing out on purpose', () => {
  beforeEach(async () => { await signIn(A, 'a'); use(A).update(log('sent', 10)); await use(A).pushState() })

  it('clears the device when everything has been sent', async () => {
    use(A).update(log('last', 20))                       // sent on the way out
    expect(await use(A).signOut()).toBeFalsy()
    expect(A.store.getState().user).toBeNull()
    expect(S(A).workouts).toEqual([])
    expect([...A.values.values()].join()).not.toContain('Push')
    expect(sets(server.states.a)).toEqual({ sent: 10, last: 20 })
  })
  it('says what is unsent and stays signed in; then does as told', async () => {
    server.offline = true
    use(A).update(log('unsent', 20))
    const left = await use(A).signOut()
    expect(left).toEqual({ changes: true, active: false, results: false, versions: false })
    expect(A.store.getState().user.id).toBe('a')
    expect(sets(S(A))).toEqual({ sent: 10, unsent: 20 })
    expect(await use(A).signOut(true)).toBeFalsy()
    expect([...A.values.values()].join()).not.toContain('Push')
  })
  it('counts a workout in progress, and results still waiting for the trainer', async () => {
    use(A).update(s => { s.active = { id: 'now', name: 'Legs', entries: [] } })
    expect(await use(A).signOut()).toEqual({ changes: false, active: true, results: false, versions: false })
    use(A).update(s => { s.active = null })
    A.storage.setItem('transforma_coaching_outbox_v1_a', JSON.stringify([{ sessionId: 's1' }]))
    expect(await use(A).signOut()).toEqual({ changes: false, active: false, results: true, versions: false })
  })
  it('asks the same before signing out everywhere', async () => {
    server.refusePut = 500
    use(A).update(log('unsent', 20))
    expect((await use(A).signOutAll()).changes).toBe(true)
    expect(server.calls).not.toContain('POST /api/logout/all')
    expect(await use(A).signOutAll(true)).toBeFalsy()
    expect(A.store.getState().user).toBeNull()
  })
})

describe('data saved by the version before this one', () => {
  const upgrade = async (local, extra = {}) => {
    A.values.set('gym_user', JSON.stringify({ id: 'a', name: 'a' })); A.values.set('gym_state_owner', 'a')
    A.values.set('gym_state_v1', JSON.stringify(local))
    for (const [key, value] of Object.entries(extra)) A.values.set(key, value)
    server.session.A = 'a'
    await open(A)
  }
  const local = { workouts: [workout('here', 20)], routines: [], bodyweight: [], _ts: 100 }

  it.each([['no mark', {}], ['gym_dirty set', { gym_dirty: '1' }]])('is kept through a 401 with %s, since it may not have been sent', async (_, extra) => {
    server.states.a = { workouts: [], _ts: 900 }
    await upgrade(local, extra); server.session.A = null; await use(A).boot()
    expect(A.store.getState().user).toBeNull()
    await signIn(A, 'b'); expect(S(A).workouts).toEqual([])
    await signIn(A, 'a')
    expect(sets(S(A))).toEqual({ here: 20 })
  })
  it('is kept while offline, and through an edit and a reload', async () => {
    server.offline = true
    await upgrade(local); await use(A).boot()
    use(A).update(log('more', 40)); await use(A).pushState()
    await open(A)
    expect(sets(S(A))).toEqual({ here: 20, more: 40 })
    server.offline = false; await use(A).boot()
    expect(sets(server.states.a)).toEqual({ here: 20, more: 40 })
  })
  it('is joined with a newer server copy instead of dropped', async () => {
    server.states.a = { workouts: [workout('there', 30)], _ts: 900 }
    await upgrade(local); await use(A).boot()
    expect(sets(S(A))).toEqual({ here: 20, there: 30 })
    expect(sets(server.states.a)).toEqual({ here: 20, there: 30 })
  })
  it('an edit made before the first sync counts as unsent, even one that empties everything', async () => {
    server.offline = true; await upgrade(local); await use(A).boot()
    use(A).update(remove('here')); await use(A).pushState()
    expect(use(A).unsent().changes).toBe(true)
  })
  it('works when the owner was never written down', async () => {
    A.values.set('gym_user', JSON.stringify({ id: 'a', name: 'a' })); A.values.set('gym_state_v1', JSON.stringify(local))
    server.offline = true; await open(A); await use(A).boot()
    use(A).update(log('more', 40))
    expect(location.reload).not.toHaveBeenCalled()
    expect(sets(S(A))).toEqual({ here: 20, more: 40 })
  })
})

describe('two tabs of one browser', () => {
  let tab
  beforeEach(async () => {
    await signIn(A, 'a'); use(A).update(log('one', 10)); await use(A).pushState()
    tab = await open({ name: 'A', values: A.values, storage: A.storage })
  })
  it('an edit in one builds on the edit in the other', async () => {
    server.offline = true
    use(A).update(log('first-tab', 20))
    use(tab).update(log('second-tab', 30))
    expect(sets(JSON.parse(A.values.get('gym_state_v1')))).toEqual({ one: 10, 'first-tab': 20, 'second-tab': 30 })
    server.offline = false; await use(A).pushState(); await use(tab).pushState()
    expect(sets(server.states.a)).toEqual({ one: 10, 'first-tab': 20, 'second-tab': 30 })
  })
  it('a tab of the previous person writes nothing and starts over', async () => {
    await use(A).signOut(); await signIn(A, 'b')
    use(tab).update(log('ghost', 99)); await use(tab).pushState()
    expect(location.reload).toHaveBeenCalled()
    expect(A.values.get('gym_state_owner')).toBe('b')
    expect([...A.values.values()].join()).not.toContain('ghost')
    expect(server.states.b?.workouts || []).toEqual([])
  })
})

describe('when storage is nearly full', () => {
  const size = d => [...d.values].reduce((n, [k, v]) => n + k.length + v.length, 0)
  beforeEach(async () => {
    await signIn(A, 'a')
    use(A).update(s => { for (let i = 0; i < 20; i++) s.workouts.push(workout('w' + i)) }); await use(A).pushState()
  })
  it('says so when an edit does not fit, keeps the edit on screen and still sends it', async () => {
    A.storage.room = size(A)
    use(A).update(log('new', 42))
    expect(A.store.getState().full).toBe(true)
    expect(sets(S(A)).new).toBe(42)
    await use(A).pushState()
    expect(sets(server.states.a).new).toBe(42)
    A.storage.room = Infinity
    use(A).update(log('next', 43))
    expect(A.store.getState().full).toBe(false)
  })
  it('puts away what is only in memory, and carries on when even that fails', async () => {
    A.storage.room = size(A); use(A).update(log('new', 42))
    A.values.delete('gym_state_v1')                      // cleared by the browser meanwhile
    server.session.A = null; await use(A).pushState()
    await signIn(A, 'a')
    expect(Object.keys(sets(server.states.a))).toHaveLength(21)
  })
  it('a sign-out that cannot put the work away does not block the next request', async () => {
    use(A).update(log('new', 42));
    A.storage.refuse = /vault/; server.session.A = null
    await use(A).pushState()
    A.storage.refuse = null; await signIn(A, 'a')
    expect(Object.keys(sets(server.states.a))).toHaveLength(21)
  })
  it('does not lose guest work when it cannot be put away', async () => {
    use(A).update(log('new', 42)); server.session.A = null; await use(A).pushState()
    use(A).setGuest(true); use(A).update(log('guest', 1))
    A.storage.room = size(A)
    try { await signIn(A, 'a') } catch { /* sign-in says so */ }
    expect([...A.values.values()].join()).toContain('Push guest')
    expect([...A.values.values()].join()).toContain('Push new')
  })
  it('keeps the work through a 401', async () => {
    use(A).update(log('new', 42))
    A.storage.room = size(A)                             // not one character more
    server.session.A = null; await use(A).pushState()
    expect(A.store.getState().user).toBeNull()
    await signIn(A, 'a')
    expect(Object.keys(sets(server.states.a))).toHaveLength(21)
  })
})
