import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api }))
vi.mock('../lib/format.js', () => ({ localTZ: () => 'UTC' }))
vi.mock('../lib/exercises.js', () => ({ registerCustom: vi.fn() }))
vi.mock('../lib/demo.js', () => ({ DEMO: false, DEMO_SEEDED: 'demo' }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false }))

let useStore, DEF, values
const privateState = { workouts: [{ id: 'only-a' }], bodyweight: [{ w: 73.2 }], routines: [] }
// Everything is answered for `id`: who is signed in, and `data` for the rest.
const signedIn = (id, data) => api.mockImplementation((path, options) => path === '/api/me' ? Promise.resolve({ user: { id } }) : data(path, options))
const denied = () => Object.assign(new Error('Sign in'), { status: 401 })

beforeEach(async () => {
  vi.resetModules()
  api.mockReset()
  values = new Map()
  globalThis.localStorage = { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  globalThis.document = { addEventListener: vi.fn(), visibilityState: 'visible' }
  ;({ useStore, DEF } = await import('./useStore.js'))
})
afterEach(() => {
  useStore.getState().setUser(null)
  delete globalThis.localStorage
  delete globalThis.document
})

it('clears expired account data before an empty different account can import it', async () => {
  const store = useStore.getState()
  store.setUser({ id: 'a' })
  store.update(s => Object.assign(s, privateState))
  api.mockImplementation(path => path === '/api/config' ? Promise.resolve({}) : Promise.reject(denied()))
  await store.boot()
  expect(useStore.getState().user).toBeNull()
  expect(useStore.getState().S.workouts).toEqual([])
  expect(useStore.getState().S.bodyweight).toEqual([])
  store.setUser({ id: 'b' })
  signedIn('b', async () => ({ state: null }))
  await store.sync()
  expect(api.mock.calls.filter(([, options]) => options?.method === 'PUT')).toEqual([])
  expect(JSON.parse(values.get('transforma_person')).user.id).toBe('b')
})

it('knows that somebody has signed in here before, without keeping who', async () => {
  const store = useStore.getState()
  store.setGuest(true)
  expect(store.known()).toBe(false)
  store.setUser({ id: 'a' })
  store.setUser(null, { forget: true })
  expect(store.known()).toBe(true)
  expect(JSON.stringify([...values])).not.toContain('"a"')
})

it('counts somebody who has been signed in since before that was noted', async () => {
  values.set('transforma_person', JSON.stringify({ user: { id: 'a' } }))
  vi.resetModules()
  const store = (await import('./useStore.js')).useStore.getState()
  store.setUser(null, { forget: true })
  expect(store.known()).toBe(true)
})

it('preserves unowned guest history when the guest creates a profile', async () => {
  const store = useStore.getState()
  store.update(s => Object.assign(s, privateState))
  store.setGuest(true)
  api.mockImplementation(path => path === '/api/config' ? Promise.resolve({}) : Promise.reject(denied()))
  await store.boot()
  expect(useStore.getState().S.workouts).toMatchObject(privateState.workouts)
  store.setUser({ id: 'first-profile' }, { created: true })
  signedIn('first-profile', async () => ({ state: null }))
  await store.sync()
  expect(api.mock.calls.find(([, options]) => options?.method === 'PUT')[1].body).toContain('only-a')
})

it('discards a private response that arrives after an account switch', async () => {
  let resolve
  signedIn('a', () => new Promise(done => { resolve = done }))
  const store = useStore.getState()
  store.setUser({ id: 'a' })
  const pending = store.sync()
  await vi.waitFor(() => expect(resolve).toBeTruthy())
  store.setUser({ id: 'b' })
  resolve({ state: privateState })
  await pending
  expect(useStore.getState().S.workouts).toEqual([])
  expect(JSON.parse(values.get('transforma_person')).user.id).toBe('b')
})

it('does not mark a new profile dirty when an old upload fails late', async () => {
  let reject
  signedIn('a', () => new Promise((_, fail) => { reject = fail }))
  const store = useStore.getState()
  store.setUser({ id: 'a' })
  store.update(s => Object.assign(s, privateState))
  const pending = store.sync()
  await vi.waitFor(() => expect(reject).toBeTruthy())
  store.setUser({ id: 'b' })
  reject(denied())
  await pending
  expect(useStore.getState().user.id).toBe('b')
  expect(values.has('transforma_data_b')).toBe(false)
  expect(useStore.getState().S.workouts).toEqual([])
})

it('keeps the signed-in profile and local history during a genuine network outage', async () => {
  const store = useStore.getState()
  store.setUser({ id: 'a' })
  store.update(s => Object.assign(s, privateState))
  api.mockRejectedValue(new Error('Network offline'))
  await store.boot()
  expect(useStore.getState().user.id).toBe('a')
  expect(useStore.getState().S.workouts).toMatchObject(privateState.workouts)
})

it('keeps an unsynced empty reset instead of restoring stale server history', async () => {
  const store = useStore.getState()
  store.setUser({ id: 'a' })
  signedIn('a', async (_, options) => options?.method === 'PUT' ? { ok: true } : { state: { ...privateState, _ts: 5 } })
  await store.sync()
  expect(useStore.getState().S.workouts).toMatchObject(privateState.workouts)
  await store.replaceAll(DEF)
  expect(useStore.getState().S.workouts).toEqual([])
  expect(JSON.parse(api.mock.calls.find(([, options]) => options?.method === 'PUT')[1].body).state.workouts).toEqual([])
  expect(JSON.parse(values.get('transforma_data_a')).dirty).toBe(false)
})

it('claims to be synced only while the server is known to hold this data', async () => {
  const synced = () => useStore.getState().synced
  const store = useStore.getState()
  store.setUser({ id: 'a' })
  expect(synced()).toBe(false)
  api.mockRejectedValue(Object.assign(new Error('down'), { status: 500 }))
  await store.sync()
  expect(synced()).toBe(false)
  signedIn('a', async () => ({ state: { ...DEF, ...privateState, _ts: 5 } }))
  await store.sync()
  expect(synced()).toBe(true)
  store.update(s => { s.unit = 'lb' })
  expect(synced()).toBe(false)            // waiting to be sent
  let answer
  const held = { state: { ...DEF, ...privateState, _ts: 5 } }
  signedIn('a', (_, options) => options?.method === 'PUT' ? new Promise(done => { answer = done }) : Promise.resolve({ ...held }))
  store.sync()
  await vi.waitFor(() => expect(answer).toBeTruthy())
  const first = answer
  answer = null
  store.update(s => { s.unit = 'kg' })    // changed while the older copy was on its way
  first({ ok: true })
  held.state = { ...useStore.getState().S, unit: 'lb' }
  await vi.waitFor(() => expect(answer).toBeTruthy())
  expect(synced()).toBe(false)
  answer({ ok: true })
  await vi.waitFor(() => expect(synced()).toBe(true))
  store.setUser({ id: 'b' })
  expect(synced()).toBe(false)
})

it('leaves nothing of a deleted account, whether the session has ended by then or not', async () => {
  // The browser's own storage names its keys, which this file's stand-in does not.
  globalThis.localStorage = new Proxy(globalThis.localStorage, { ownKeys: () => [...values.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) })
  for (const ended of [false, true]) {
    const store = useStore.getState()
    store.setUser({ id: 'gone' })
    store.update(s => Object.assign(s, privateState))
    values.set('transforma_meal_taps_v1_gone', '{}')
    if (ended) store.setUser(null)
    expect([...values.keys()].some(key => key.includes('gone'))).toBe(true)
    store.forgetDeleted('gone')
    expect(useStore.getState().user).toBeNull()
    expect([...values].filter(entry => /gone|only-a/.test(entry.join())).map(entry => entry.join().slice(0, 300))).toEqual([])
  }
})

it('takes the diets a trainer was making off the device when they sign out, delete the account or somebody else signs in', async () => {
  globalThis.localStorage = new Proxy(globalThis.localStorage, { ownKeys: () => [...values.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) })
  const { keepDietDraft } = await import('../lib/coaching/diet-draft.js')
  const draft = { version: 0, state: { goal: 'only-a-goal' } }
  const drafts = () => [...values.keys()].filter(key => key.includes('_diet_'))
  for (const leave of [store => { api.mockResolvedValue({ ok: true }); return store.signOut(true) }, store => store.setUser({ id: 'b' }), store => store.setUser(null), store => store.forgetDeleted('a'),
    store => { store.setUser(null); keepDietDraft('a', 'r1', draft); store.forgetDeleted('a') }]) {
    const store = useStore.getState()
    store.setUser({ id: 'a' })
    for (const who of ['a', 'other']) keepDietDraft(who, 'r1', draft)
    expect(drafts()).toHaveLength(2)
    await leave(store)
    expect(drafts()).toEqual(['transforma_diet_v1_other_r1'])
    expect([...values.values()].join()).toContain('only-a-goal')
    values.delete('transforma_diet_v1_other_r1')
    expect([...values.values()].join()).not.toContain('only-a-goal')
  }
})
