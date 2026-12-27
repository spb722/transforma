// Work stays, and it stays with its owner: people, tabs, versions of the page and a full storage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { standIn } from './stand-in-server.js'

const { api } = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../lib/api.js', () => ({ api }))
vi.mock('../lib/format.js', () => ({ localTZ: () => 'UTC' }))
vi.mock('../lib/exercises.js', () => ({ registerCustom: vi.fn() }))
vi.mock('../lib/demo.js', () => ({ DEMO: false, DEMO_SEEDED: 'demo' }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false }))

const workout = (id, w = 60) => ({ id, d: '2026-12-20', start: 1, end: 2, name: 'Push ' + id, entries: [{ id: '0025', sets: [{ w, r: 8, done: true }] }] })
const log = (id, w) => s => { s.workouts.push(workout(id, w)) }
const remove = id => s => { s.workouts = s.workouts.filter(w => w.id !== id) }
const weigh = (id, w) => s => { const found = s.workouts.find(one => one.id === id); found.entries[0].sets[0].w = w; found.edited = Date.now() }
const sets = state => Object.fromEntries((state?.workouts || []).map(w => [w.id, w.entries[0].sets[0].w]))
const running = id => ({ id, name: 'Running ' + id, start: 1, entries: [{ id: '0025', sets: [{ w: 42.5, r: 5, done: true }] }] })
const profile = (...workouts) => ({ unit: 'kg', workouts, routines: [], bodyweight: [], week: {}, dayPlan: {}, exWeights: {}, customEx: [], active: null })
const EMPTY = profile()
const pass = ms => vi.advanceTimersByTimeAsync(ms)

/* One browser. `disk` is what is stored. A tab with `slow` still sees what was there before, and
   writes later, like two processes that have not heard of each other. */
let server, disk, room, tabs, tab, changes
const size = () => [...disk].reduce((n, [k, v]) => n + k.length + v.length, 0)
function storageOf(one) {
  const view = () => one.view || disk
  const change = (key, value) => {
    if (one.dead) return
    const old = view().get(key) ?? null
    if (one.view) { value === null ? one.view.delete(key) : one.view.set(key, value); one.late.push([key, value]); return }
    if (value === null) disk.delete(key); else disk.set(key, value)
    if (old !== value) { changes.push({ one, key, value }); after?.() }
  }
  const methods = {
    getItem: key => view().get(key) ?? null, removeItem: key => { if (view().has(key)) change(key, null) },
    setItem: (key, value) => {
      const grows = key.length + String(value).length - (disk.has(key) ? key.length + disk.get(key).length : 0)
      if (size() + grows > room) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
      change(key, String(value))
    }
  }
  return new Proxy({}, { get: (_, key) => methods[key], ownKeys: () => [...view().keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) })
}
let after
const use = one => { tab = one; globalThis.localStorage = one.storage; globalThis.location = one.location; return one.store.getState() }
const now = () => use(tab)
const S = (one = tab) => one.store.getState().S
async function open() {
  const one = { listeners: {}, late: [], location: { reload: vi.fn() } }
  one.storage = storageOf(one)
  const listen = (name, fn) => { (one.listeners[name] ||= []).push(fn) }
  globalThis.document = { addEventListener: listen, visibilityState: 'visible' }
  globalThis.window = { addEventListener: listen }
  globalThis.localStorage = one.storage; globalThis.location = one.location
  vi.resetModules()
  one.store = (await import('./useStore.js')).useStore
  tabs.push(one)
  tab = one
  return one
}
const close = one => { tabs = tabs.filter(other => other !== one) }
const reload = async () => { close(tab); await open(); await now().boot() }
// The other tabs hear of what was stored.
const hear = () => {
  const back = tab
  for (let n = 0; changes.length; n++) {
    if (n > 200) throw new Error('The tabs never agree')
    const { one, key, value } = changes.shift()
    for (const other of tabs) if (other !== one) { use(other); for (const fn of other.listeners.storage || []) fn({ key, newValue: value }) }
  }
  use(back)
}
const slow = one => { one.view = new Map(disk); one.late = [] }
const arrive = one => { const { late } = one; one.view = null; one.late = []; for (const [key, value] of late) { if (value === null) disk.delete(key); else disk.set(key, value); changes.push({ one, key, value }) } }
const signIn = async (id, more) => { server.session.A = id; now().setUser({ id, name: id }, more); await now().sync() }
const stored = text => [...disk.values()].join().includes(text)
// Without the network nobody hears of it.
const offline = is => { server.offline = is }
// What a page from before this one leaves behind.
const oldPage = (owner, state, more = {}) => {
  disk.set('gym_state_v1', JSON.stringify(state)); disk.set('gym_state_owner', owner); disk.set('gym_dirty', '1')
  for (const [key, value] of Object.entries(more)) disk.set(key, value)
}
// What pages from before this one do to the storage, as every open tab hears it.
const byOldPage = change => {
  const was = new Map(disk)
  change()
  for (const key of new Set([...was.keys(), ...disk.keys()])) if (was.get(key) !== disk.get(key)) changes.push({ one: null, key, value: disk.get(key) ?? null })
  hear()
}
const old = key => disk.get(key) ?? null
const REST = ['gym_dirty', 'gym_state_v1', 'gym_state_owner', 'gym_seen']
const oldPages = {
  'the page of the first version': {
    signIn: id => { disk.set('gym_user', JSON.stringify({ id, name: id })); disk.delete('gym_guest'); disk.set('gym_state_owner', id) },
    signOut: () => { for (const key of [...REST, 'gym_user', 'gym_guest']) disk.delete(key); disk.set('gym_state_v1', JSON.stringify(EMPTY)) }
  },
  'the page of pull request 24': {
    signIn: id => { disk.delete('gym_guest'); disk.set('gym_dirty', '0'); disk.set('gym_user', JSON.stringify({ id, name: id })); disk.set('gym_state_owner', id) },
    signOut: () => { for (const key of ['gym_guest', 'gym_user', ...REST]) disk.delete(key) }
  }
}
const dataKey = () => [...disk.keys()].find(key => /^gym_state_v1$|^transforma_data_(?!guest)/.test(key))

describe.each([['a server that merges', true], ['the older server', false]])('with %s', (_, merges) => {
beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-27T10:00:00Z') })
  server = standIn(merges); disk = new Map(); room = Infinity; tabs = []; changes = []; after = null
  api.mockReset(); api.mockImplementation((path, options) => server.request('A', path, options))
  await open()
})
afterEach(() => {
  vi.useRealTimers()
  for (const name of ['localStorage', 'document', 'window', 'location']) delete globalThis[name]
})

describe('whose work it is', () => {
  it('B is signed in and an old tab left work of A: B keeps only their own, and that of A waits for A', async () => {
    server.states.a = { ...profile(workout('a1', 100)), _ts: 5 }; server.states.b = { ...profile(workout('b1', 50)), _ts: 5 }
    server.session.A = 'b'
    oldPage('a', { ...profile(workout('a1', 100), workout('a2', 111)), _ts: 9 }, { gym_user: JSON.stringify({ id: 'b', name: 'b' }) })
    await open()
    expect(sets(S())).not.toHaveProperty('a2')
    await now().boot(); await pass(5000)
    expect(now().user.id).toBe('b')
    expect(sets(S())).toEqual({ b1: 50 })
    expect(sets(server.states.b)).toEqual({ b1: 50 }); expect(sets(server.states.a)).toEqual({ a1: 100 })
    await now().signOut(); await signIn('a')
    expect(sets(S())).toEqual({ a1: 100, a2: 111 })
    expect(sets(server.states.a)).toEqual({ a1: 100, a2: 111 }); expect(sets(server.states.b)).toEqual({ b1: 50 })
  })
  it('an old tab of A goes on writing while B uses the new page', async () => {
    await signIn('b'); now().update(log('b1', 50)); await now().sync()
    oldPage('a', { ...profile(workout('a2', 111)), _ts: Date.now() })
    now().update(log('b2', 51)); await pass(5000); await reload(); await pass(5000)
    expect(now().user.id).toBe('b')
    expect(sets(S())).toEqual({ b1: 50, b2: 51 }); expect(sets(server.states.b)).toEqual({ b1: 50, b2: 51 })
    await now().signOut(); await signIn('a')
    expect(sets(S())).toEqual({ a2: 111 })
  })
  it('an old tab of the same person: what it logged arrives once, with the workout in progress', async () => {
    await signIn('a'); now().update(log('one', 10)); await now().sync()
    const old = JSON.parse(JSON.stringify(S()))
    server.elsewhere('a', log('there', 5)); await now().sync()
    log('old tab', 72.5)(old); old.active = running('run')
    oldPage('a', old); changes.push({ one: null, key: 'gym_state_v1', value: disk.get('gym_state_v1') }); hear(); await pass(5000)
    expect(sets(S())).toEqual({ one: 10, there: 5, 'old tab': 72.5 })
    expect(sets(server.states.a)).toEqual({ one: 10, there: 5, 'old tab': 72.5 })
    expect(S().active).toEqual(running('run'))
    expect(disk.get('gym_dirty')).toBe('0')
  })
  it('a workout a guest has running stays with the guest', async () => {
    server.states.a = { ...profile(workout('mine')), _ts: 5 }
    now().setGuest(true); now().update(s => { log('guest', 1)(s); s.active = running('of-guest') })
    await signIn('a')
    expect(S().active).toBeNull(); expect(sets(S())).toEqual({ mine: 60 })
    await reload(); expect(S().active).toBeNull()
    await now().signOut()
    expect(S().active).toEqual(running('of-guest')); expect(sets(S())).toEqual({ guest: 1 })
    expect(sets(server.states.a)).toEqual({ mine: 60 })
  })
  it('until the person adds it; if they have one running themselves, it waits', async () => {
    server.states.a = { ...profile(workout('mine')), _ts: 5 }
    now().setGuest(true); now().update(s => { log('guest', 1)(s); s.active = running('of-guest') })
    await signIn('a'); now().update(s => { s.active = running('own') })
    expect(now().guestKept()).toBe(true)
    now().addGuest(); await now().sync()
    expect(S().active).toEqual(running('own')); expect(sets(S())).toEqual({ mine: 60, guest: 1 })
    expect(sets(server.states.a)).toEqual({ mine: 60, guest: 1 }); expect(now().guestKept()).toBe(true)
    now().update(s => { s.active = null }); now().addGuest()
    expect(S().active).toEqual(running('of-guest')); expect(now().guestKept()).toBe(false)
    expect([...disk.keys()].some(key => /^transforma_.*_guest/.test(key))).toBe(false)
  })
})

describe('signing out', () => {
  beforeEach(async () => { await signIn('a'); now().update(log('one', 10)); await now().sync() })

  it('without a connection: it holds, also when the server is back', async () => {
    offline(true); await now().signOut()
    expect(now().user).toBeNull()
    await reload(); expect(now().user).toBeNull()
    offline(false); await reload()
    expect(now().user).toBeNull()
    expect(server.session.A).toBeNull()                       // the server has heard of it by now
    await signIn('a'); await reload()
    expect(now().user.id).toBe('a')
  })
  it('a workout logged in another tab meanwhile is not thrown away', async () => {
    const other = tab; await open(); await now().boot(); const leaving = tab
    let answer
    const request = server.request
    server.request = (name, path, options) => path === '/api/logout' ? new Promise(done => { answer = () => done(request(name, path, options)) }) : request(name, path, options)
    const out = now().signOut(); await pass(0)
    use(other).update(log('meanwhile', 20)); use(leaving)
    answer()
    expect((await out)?.changes).toBe(true)
    expect(stored('Push meanwhile')).toBe(true)
  })
  it('nor when the person agreed to lose something else', async () => {
    const other = tab; await open(); await now().boot(); const leaving = tab
    offline(true); now().update(log('agreed', 15)); expect((await now().signOut()).changes).toBe(true)
    use(other).update(log('meanwhile', 20)); use(leaving)
    expect((await now().signOut(true))?.changes).toBe(true)
    expect(stored('Push meanwhile')).toBe(true)
    expect(await now().signOut(true)).toBeFalsy()             // now they have been asked about both
    expect(stored('Push')).toBe(false)
  })
})

describe.each(Object.entries(oldPages))('signing out in %s', (_, old) => {
  beforeEach(async () => { await signIn('a'); now().update(log('one', 10)); await now().sync(); hear() })
  const nobody = () => { expect(now().user).toBeNull(); expect(S().workouts).toEqual([]); expect(S().active).toBeNull() }

  it('without a connection: the next start shows nobody, also when the server is back', async () => {
    close(tab); offline(true); byOldPage(old.signOut)
    await reload(); nobody()
    expect(stored('Push one')).toBe(false)                    // the server has it, so it leaves the device
    await reload(); nobody()
    offline(false); await reload(); nobody()
    expect(server.session.A).toBeNull()
    await signIn('a'); expect(sets(S())).toEqual({ one: 10 })
    offline(true); await reload(); expect(now().user.id).toBe('a')
  })
  it('a page that is open closes the data, and what was not sent waits for its owner', async () => {
    offline(true); now().update(s => { log('unsent', 72.5)(s); s.active = running('run') })
    byOldPage(old.signOut); await pass(3000)
    nobody()
    await reload(); nobody()
    offline(false); await signIn('a')
    expect(sets(server.states.a)).toEqual({ one: 10, unsent: 72.5 }); expect(S().active).toEqual(running('run'))
  })
  it('only opening it signs nobody out', async () => {
    offline(true); byOldPage(() => old.signIn('a')); await pass(3000)
    expect(now().user.id).toBe('a')
    await reload(); expect(now().user.id).toBe('a'); expect(sets(S())).toEqual({ one: 10 })
    await reload(); expect(now().user.id).toBe('a')
    byOldPage(old.signOut); await pass(3000); nobody()
  })
  it('somebody else signed in there: the next start shows them, not the first person', async () => {
    close(tab); byOldPage(old.signOut); byOldPage(() => old.signIn('b')); server.session.A = 'b'; offline(true)
    await reload(); expect(now().user.id).toBe('b'); expect(S().workouts).toEqual([])
  })
  it('and if the data there is not theirs, nobody is shown', async () => {
    close(tab); byOldPage(old.signOut); byOldPage(() => { old.signIn('b'); disk.set('gym_state_owner', 'c') }); offline(true)
    await reload(); nobody()
  })
  it('a tab that slept meanwhile notices it when somebody looks at it', async () => {
    old.signOut(); offline(true)
    for (const fn of tab.listeners.visibilitychange) fn()
    nobody()
  })
  it('somebody else signed in here after it was opened: what it left does not bring the first person back', async () => {
    byOldPage(() => old.signIn('a')); await pass(3000)
    await now().signOut(); await signIn('b'); now().update(log('of b', 50)); await now().sync(); offline(true)
    await reload(); expect(now().user.id).toBe('b'); expect(sets(S())).toEqual({ 'of b': 50 })
    byOldPage(old.signOut); await reload(); nobody()
  })
  it('nor does it when there was no room to notice that', async () => {
    disk.delete('gym_guest'); room = size() + 5; offline(true)      // room for everything but that key
    now().setUser({ id: 'a', name: 'a' }); expect(disk.has('gym_guest')).toBe(false)
    await reload(); expect(now().user.id).toBe('a')
  })
})

// What the live page (3fcf661) leaves: `clean` means that the server has confirmed exactly this state.
const livePage = (state, { clean = true, seen = state._ts, ...more } = {}) => {
  oldPage('a', state, { gym_user: JSON.stringify({ id: 'a', name: 'a' }), gym_dirty: clean ? '0' : '1', gym_seen: String(seen), ...more })
}

describe('the first visit after the update', () => {
  const synced = () => ({ ...profile(workout('one', 10), workout('two', 20)), _ts: 5 })
  beforeEach(() => { server.session.A = 'a'; disk.clear(); server.states.a = synced() })

  it('with nothing unsent: what another device deleted stays deleted, and nobody is asked', async () => {
    livePage({ ...synced(), active: running('run') })
    server.elsewhere('a', s => { remove('one')(s); weigh('two', 25)(s) })
    await reload(); await pass(5000)
    expect(sets(S())).toEqual({ two: 25 }); expect(sets(server.states.a)).toEqual({ two: 25 })
    expect(now().clash).toBeNull(); expect(S().active).toEqual(running('run'))
  })
  it('with nothing unsent: a reset on another device stays a reset', async () => {
    livePage(synced()); server.elsewhere('a', s => { s.workouts = []; s.exWeights = {} })
    await reload(); await pass(5000)
    expect(sets(S())).toEqual({}); expect(sets(server.states.a)).toEqual({})
  })
  it('the same when the page is first used with the older server, which is updated later', async () => {
    if (merges) server.merges = false
    livePage(synced()); await reload(); await pass(5000)
    server.elsewhere('a', remove('one')); if (merges) server.merges = true
    await reload(); await pass(5000)
    expect(sets(S())).toEqual({ two: 20 }); expect(sets(server.states.a)).toEqual({ two: 20 })
  })
  it('something unsent: it arrives', async () => {
    const mine = synced(); log('three', 30)(mine); mine._ts = 6
    livePage(mine, { clean: false, seen: 5 }); await reload(); await pass(5000)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
  })
  it('a tab of the first version writes without touching the mark: that is not proven to be sent', async () => {
    const mine = synced(); log('three', 30)(mine); mine._ts = 6
    livePage(mine, { seen: 5 }); server.elsewhere('a', log('there', 7)); await reload(); await pass(5000)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30, there: 7 })
  })
  it('an older copy was put back on the server: nothing counts as deleted', async () => {
    livePage({ ...synced(), _ts: 50 }); server.states.a = { ...profile(workout('one', 10)), _ts: 4 }
    await reload(); await pass(5000)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20 })
  })

  it('an old tab that is still open is left alone: its keys stay, and it is not reloaded', async () => {
    livePage(synced()); const text = old('gym_state_v1')
    await reload(); await pass(5000)
    expect(old('gym_state_owner')).toBe('a'); expect(old('gym_state_v1')).toBe(text)
  })
  it('what was taken over is not taken over again', async () => {
    const mine = synced(); log('three', 30)(mine); mine._ts = 6
    livePage(mine, { clean: false, seen: 5 }); await reload(); await pass(5000)
    now().update(remove('three')); await now().sync(); await reload(); await pass(5000)
    expect(sets(S())).toEqual({ one: 10, two: 20 }); expect(sets(server.states.a)).toEqual({ one: 10, two: 20 })
    expect(old('gym_dirty')).toBe('0')                        // or the old page, if it comes back, would send it again
  })
  it('until the old tab writes again', async () => {
    livePage(synced()); await reload(); await pass(5000)
    const more = synced(); log('later', 40)(more); more._ts = Date.now()
    byOldPage(() => { disk.set('gym_dirty', '1'); disk.set('gym_state_v1', JSON.stringify(more)) }); await pass(5000)
    expect(sets(S())).toEqual({ one: 10, two: 20, later: 40 }); expect(sets(server.states.a)).toEqual({ one: 10, two: 20, later: 40 })
  })
  it.each([5, 87.5])('the first version corrects a workout without saying when (%s kg): both versions are kept, and the person is asked once', async w => {
    const one = synced(); one.workouts[0].edited = 3; one.exWeights = { '0025': { w: 20, d: '2026-12-20' } }
    for (const each of one.workouts) each.prs = ['0025']                  // complete, so nothing else changes in the join
    server.states.a = one
    livePage(one); await reload(); await pass(5000)
    const more = JSON.parse(JSON.stringify(one)); more.workouts[0].entries[0].sets[0].w = w; more._ts = Date.now()
    byOldPage(() => disk.set('gym_state_v1', JSON.stringify(more))); await pass(5000)
    expect(JSON.stringify(now().clash)).toContain(`"w":${w},`); expect(sets(S())).toHaveProperty('two')
    now().clashTold(); await reload(); await pass(5000); expect(now().clash).toBeNull()
  })
  it('the old keys go after a day, at a sign-out, and when their room is needed', async () => {
    const gone = () => [...disk.keys()].filter(key => /^gym_(?!guest$)/.test(key))
    livePage(synced()); await reload(); await pass(5000); expect(gone()).not.toEqual([])
    await pass(25 * 3600_000); await reload(); expect(gone()).toEqual([])

    disk.clear(); livePage(synced()); await reload(); await pass(5000)
    expect(await now().signOut()).toBeFalsy(); expect(gone()).toEqual([])

    disk.clear(); server.session.A = 'a'; livePage(synced()); await reload(); await pass(5000)
    room = size(); now().update(s => { log('big', 30)(s); s.workouts.at(-1).name = 'x'.repeat(300) })
    expect(now().full).toBe(false); expect(gone()).toEqual([])
  })
  it('somebody logs without an account in the old page, which finds an owner and no data', async () => {
    disk.set('gym_state_owner', 'a'); disk.set('gym_guest', '1'); disk.set('gym_state_v1', JSON.stringify({ ...profile(workout('guest', 1)), _ts: 9 }))
    await reload(); await pass(5000)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20 }); expect(sets(S())).toEqual({ one: 10, two: 20 })
    expect(now().guestKept()).toBe(true)
  })

  it('an old tab of a guest stays a guest as long as the other old keys are there', async () => {
    disk.set('gym_guest', '1'); disk.set('gym_state_v1', JSON.stringify({ ...profile(workout('guest', 1)), _ts: 9 })); server.session.A = null
    for (let n = 0; n < 3; n++) { await reload(); await pass(5000); expect(disk.get('gym_guest')).toBe('1'); expect(now().isGuest()).toBe(true); expect(sets(S())).toEqual({ guest: 1 }) }
    await pass(25 * 3600_000); await reload()
    expect([...disk.keys()].filter(key => key.startsWith('gym_'))).toEqual([]); expect(now().isGuest()).toBe(true); expect(sets(S())).toEqual({ guest: 1 })
  })
  it('the same with nothing logged yet', async () => {
    disk.set('gym_guest', '1'); server.session.A = null; await reload(); await reload()
    expect(disk.get('gym_guest')).toBe('1'); expect(now().isGuest()).toBe(true)
  })
  it('without room, an old tab goes on writing: all of it arrives', async () => {
    const one = synced(); log('three', 30)(one); one._ts = 6
    livePage(one, { clean: false, seen: 5 }); room = size() + 200; offline(true)
    await reload(); expect(sets(S())).toHaveProperty('three'); expect(now().full).toBe(true)
    const two = JSON.parse(JSON.stringify(one)); log('four', 40)(two); two._ts = Date.now(); room += 200
    byOldPage(() => disk.set('gym_state_v1', JSON.stringify(two))); room = size() + 100
    await pass(5000); offline(false); await now().sync(); await pass(5000)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30, four: 40 }); expect(sets(S())).toEqual(sets(server.states.a))
  })
  it('without room, the clock is set back, and an old tab goes on writing: it is not taken for known', async () => {
    const one = synced(); log('three', 30)(one); one._ts = 6
    livePage(one, { clean: false, seen: 5 }); room = size() + 200; offline(true); await reload(); expect(now().full).toBe(true)
    vi.setSystemTime(Date.now() - 3600_000)
    const two = JSON.parse(JSON.stringify(one)); log('four', 40)(two); two._ts = Date.now(); room = Infinity
    byOldPage(() => disk.set('gym_state_v1', JSON.stringify(two))); await pass(5000); offline(false); await now().sync(); await reload(); await pass(5000)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30, four: 40 })
  })
  it('without room, what is deleted here is not taken from the old copy again', async () => {
    const one = synced(); log('three', 30)(one); one._ts = 6
    livePage(one, { clean: false, seen: 5 }); room = size() + 200; offline(true); await reload()
    now().update(remove('three')); await now().sync(); await pass(60_000)
    expect(sets(S())).toEqual({ one: 10, two: 20 })
  })
  it('an old tab writes when there is no room: it is shown, the person is told, and it is stored once there is', async () => {
    await signIn('a'); const more = synced(); log('later', 40)(more); more._ts = Date.now(); offline(true)
    disk.set('gym_state_owner', 'a'); byOldPage(() => { disk.set('gym_dirty', '1'); disk.set('gym_state_v1', JSON.stringify(more)); room = size() }); await pass(3000)
    expect(sets(S())).toHaveProperty('later'); expect(now().full).toBe(true)
    room = Infinity; now().update(log('here', 1)); expect(now().full).toBe(false); expect(disk.get('gym_dirty')).toBe('0')
    offline(false); await pass(5000); expect(sets(server.states.a)).toEqual({ one: 10, two: 20, later: 40, here: 1 })
  })
  it('what an old tab has just written is not removed to make room', async () => {
    livePage(synced()); await reload(); await pass(5000)
    const more = synced(); log('later', 40)(more); more._ts = Date.now(); disk.set('gym_state_v1', JSON.stringify(more))
    room = size(); now().update(log('big', 30)); expect(stored('Push later')).toBe(true)
    room = Infinity; await reload(); await pass(5000); expect(sets(server.states.a)).toMatchObject({ one: 10, two: 20, later: 40 })
  })
  it('when the session ends, nothing of what was sent stays in the old copy either', async () => {
    livePage(synced()); await reload(); await pass(5000)
    server.session.A = null; await now().sync(); expect(now().user).toBeNull(); expect(stored('Push one')).toBe(false)
  })
  it.each([100, 1500])('without room (%s) for what another device added: the workout in progress stays on the device', async free => {
    livePage({ ...synced(), active: running('run') })
    server.elsewhere('a', s => { for (let i = 0; i < 30; i++) log('there' + i, 5)(s) })
    room = size() + free; await reload(); await pass(5000)
    expect(S().active).toEqual(running('run')); expect(stored('Running run')).toBe(true)
    room = Infinity; await reload(); await pass(5000)
    expect(S().active).toEqual(running('run')); expect(Object.keys(sets(S()))).toHaveLength(32)
  })
})

describe('the session has ended and there was no room', () => {
  it('what another tab stored since is read before the next save', async () => {
    await signIn('a'); now().update(log('one', 10)); await now().sync()
    const first = tab; room = size() + 50; now().update(s => { log('two', 20)(s); s.workouts.at(-1).name = 'Push two' + 'x'.repeat(3000) })
    server.session.A = null; await now().sync(); expect(now().ended).toBe(true)
    room = Infinity; await open(); now().setUser(null); await signIn('a'); offline(true); now().update(log('three', 30)); await pass(70_000)
    close(tab); await open(); await now().boot(); close(tab); changes = []            // what was noted twice is gone
    use(first); now().update(log('four', 40)); close(first); offline(false)
    await reload(); await pass(5000); expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30, four: 40 })
  })
})

describe('while something is typed that is not saved yet', () => {
  let release
  beforeEach(async () => { await signIn('a'); now().update(log('one', 10)); await now().sync(); release = now().hold() })

  it('a session that has ended waits for it, and says so', async () => {
    server.session.A = null; await now().sync()
    expect(now()).toMatchObject({ user: { id: 'a' }, closing: 'ENDED' })
    now().update(log('typed', 87.5)); await pass(5000)
    expect(sets(S())).toEqual({ one: 10, typed: 87.5 }); expect(stored('Push typed')).toBe(true)
    release(); await pass(1000)
    expect(now()).toMatchObject({ user: null, closing: null }); expect(S().workouts).toEqual([])
    await signIn('a'); expect(sets(server.states.a)).toEqual({ one: 10, typed: 87.5 })
  })
  it('one form that opens as another closes is still waited for', async () => {
    server.session.A = null; await now().sync()
    release(); release = now().hold(); await pass(5000)
    expect(now().user.id).toBe('a')
    release(); release(); await pass(1000); expect(now().user).toBeNull()
  })
  it('somebody else signs in in another tab: it is kept for the first person', async () => {
    const one = tab; await open(); await now().boot(); changes = []
    await now().signOut(); server.session.A = 'b'; now().setUser({ id: 'b', name: 'b' }); await now().sync()
    use(one); hear(); use(one)
    expect(one.location.reload).not.toHaveBeenCalled(); expect(now().closing).toBe('OTHER')
    now().update(log('typed', 87.5)); await pass(3000); expect(one.location.reload).not.toHaveBeenCalled()
    release(); await pass(1000); expect(one.location.reload).toHaveBeenCalled()
    expect(sets(server.states.b)).toEqual({})
    await reload(); expect(now().user.id).toBe('b'); expect(sets(S())).toEqual({})
    await now().signOut(); await signIn('a'); expect(sets(server.states.a)).toEqual({ one: 10, typed: 87.5 })
  })
  it('the page has just been opened, and the server knows somebody else', async () => {
    release(); close(tab); server.session.A = 'b'; await open()
    release = now().hold(); await now().boot()
    expect(now()).toMatchObject({ user: { id: 'a' }, closing: 'OTHER' })
    release(); await pass(1000); expect(tab.location.reload).toHaveBeenCalled()
    await reload(); expect(now().user.id).toBe('b')
  })
  it.each([['has ended', null], ['goes on', 'a']])('the session %s, and somebody else signs in on this page: it stays, and then the page is theirs', async (_, session) => {
    server.session.A = session; await now().sync(); await signIn('b')
    expect(now()).toMatchObject({ user: { id: 'a' }, closing: 'OTHER' }); expect(sets(S())).toEqual({ one: 10 })
    now().update(log('typed', 87.5)); await pass(3000)
    expect(tab.location.reload).not.toHaveBeenCalled(); expect(server.states.b).toBeUndefined()
    release(); await pass(1000); expect(tab.location.reload).toHaveBeenCalled()
    await reload(); expect(now().user.id).toBe('b'); expect(sets(S())).toEqual({})
    await now().signOut(); await signIn('a'); expect(sets(server.states.a)).toEqual({ one: 10, typed: 87.5 })
  })
  it('somebody else signs in on this page, then the first person again: it goes on', async () => {
    server.session.A = null; await now().sync(); await signIn('b'); await signIn('a')
    expect(now()).toMatchObject({ user: { id: 'a' }, closing: null })
    now().update(log('typed', 87.5)); await now().sync(); release(); await pass(1000)
    expect(now().user.id).toBe('a'); expect(tab.location.reload).not.toHaveBeenCalled(); expect(sets(server.states.a)).toEqual({ one: 10, typed: 87.5 })
  })
  it('without room for who signed in: it stays all the same', async () => {
    server.session.A = null; await now().sync(); room = 0; await signIn('b'.repeat(200))
    expect(now()).toMatchObject({ user: { id: 'a' }, closing: 'OTHER' }); room = Infinity
    now().update(log('typed', 87.5)); release(); await pass(1000); expect(tab.location.reload).toHaveBeenCalled()
    await reload(); expect(now().user.id).toBe('b'.repeat(200))
  })
  it.each([false, true])('it is opened while the page signs out (offline: %s): the page waits for it', async is => {
    release(); await pass(1000); const { request } = server
    server.request = async (name, path, options) => { if (path === '/api/logout') { release = now().hold(); offline(is) } return request(name, path, options) }
    await now().signOut(); server.request = request
    expect(now()).toMatchObject({ user: { id: 'a' }, closing: 'ENDED' })
    now().update(log('typed', 87.5)); release(); await pass(1000); expect(now().user).toBeNull()
    offline(false); await reload(); expect(now().user).toBeNull(); expect(server.session.A).toBeNull()
    await signIn('a'); expect(sets(server.states.a)).toEqual({ one: 10, typed: 87.5 })
  })
  it('a guest signs in: the form goes on', async () => {
    release(); await pass(1000); await now().signOut(); now().setGuest(true); release = now().hold()
    await signIn('a'); expect(now()).toMatchObject({ user: { id: 'a' }, closing: null })
  })
  it('the same person signs in again: it is still there, and everything is sent', async () => {
    server.session.A = null; await now().sync(); now().update(log('two', 20))
    await signIn('a'); expect(now().closing).toBeNull(); expect(sets(server.states.a)).toEqual({ one: 10, two: 20 })
    release(); await pass(1000); expect(now().user.id).toBe('a')
  })
  it('the same person signs in again in another tab: this one goes on', async () => {
    server.session.A = null; await now().sync(); const one = tab; now().update(log('two', 20)); changes = []
    await open(); await now().boot(); await signIn('a'); hear(); await pass(3000)
    expect(use(one)).toMatchObject({ user: { id: 'a' }, closing: null })
    now().update(log('typed', 87.5)); release(); hear(); await pass(3000)
    for (const each of tabs) expect(use(each).user.id).toBe('a')
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, typed: 87.5 })
  })
  it('another tab is only opened: that is no sign-in, so this one goes on saying it', async () => {
    server.session.A = null; await now().sync(); const one = tab; changes = []; await pass(1000)
    await open(); hear(); expect(use(one).closing).toBe('ENDED')
  })
  it('nothing is lost when it is given up', async () => {
    server.session.A = null; await now().sync(); release(); await pass(1000)
    expect(now().user).toBeNull(); await signIn('a'); expect(sets(S())).toEqual({ one: 10 })
  })
})

describe('at every moment there is a copy', () => {
  // Whatever happens to the page after any single change of the storage, the work is still there.
  const always = async (text, job) => {
    const gone = []
    after = () => { if (!stored(text)) gone.push(changes.at(-1).key) }
    await job()
    after = null
    expect(gone).toEqual([])
    expect(stored(text)).toBe(true)
  }
  it('when the session ends and its owner comes back', async () => {
    await signIn('a'); now().update(log('one', 10)); await now().sync()
    offline(true); now().update(log('unsent', 72.5)); await now().sync(); offline(false)
    server.session.A = null
    await always('Push unsent', async () => { await now().sync(); await signIn('b'); await now().signOut(); server.refusePut = { status: 500 }; await signIn('a') })
    expect(sets(S())).toEqual({ one: 10, unsent: 72.5 })
  })
  it('when a guest creates a profile', async () => {
    now().setGuest(true); now().update(log('guest', 1))
    await always('Push guest', () => signIn('a', { created: true }))
    expect(sets(server.states.a)).toEqual({ guest: 1 })
  })
  it('when the page is updated', async () => {
    oldPage('a', { ...profile(workout('old', 1)), _ts: 9 }, { gym_user: JSON.stringify({ id: 'a', name: 'a' }), gym_vault_b: JSON.stringify({ dirty: '1', state: profile(workout('of-b', 2)) }) })
    server.session.A = 'a'
    await always('Push old', () => reload())
    expect(stored('Push of-b')).toBe(true)
  })
  it('without room for it: the page stays as it is and says so', async () => {
    await signIn('a'); now().update(log('one', 10)); await now().sync()
    room = size() + 50
    now().update(s => { log('big', 42)(s); s.workouts.at(-1).name = 'Push big '.repeat(200) })
    expect(now().full).toBe(true)
    server.session.A = null; await now().sync()
    expect(sets(S())).toEqual({ one: 10, big: 42 })            // still there, to be exported
    expect(now().full).toBe(true)
    server.session.A = 'b'; expect(() => now().setUser({ id: 'b', name: 'b' })).toThrow()
    expect(sets(S())).toEqual({ one: 10, big: 42 })
    await signIn('a')
    expect(sets(server.states.a)).toEqual({ one: 10, big: 42 })
    expect(server.states.b).toBeUndefined()
  })
  it('damaged data does not hide the save that was on its way', async () => {
    await signIn('a'); now().update(log('one', 10)); await now().sync()
    server.refusePut = { status: 500 }; now().update(log('unsent', 72.5)); await now().sync(); server.refusePut = null
    const cut = disk.get(dataKey()).slice(0, 60)
    disk.set(dataKey(), cut)
    offline(true); await reload()
    expect(sets(S())).toEqual({ one: 10, unsent: 72.5 })
    expect(stored(cut)).toBe(true)
    offline(false); await reload()
    expect(sets(server.states.a)).toEqual({ one: 10, unsent: 72.5 })
  })
})

describe('the page is closed after any single change of the storage', () => {
  // Plays `job` again and again, each time stopped one change later, then opens the page again.
  const everywhere = async (prepare, job, check) => {
    for (let stop = 1, whole = false; !whole; stop++) {
      server = standIn(merges); disk = new Map(); tabs = []; changes = []; after = null
      await open(); await prepare()
      let n = 0
      const mine = tab
      const request = server.request
      const dies = () => { mine.dead = true; server.request = async () => { throw new TypeError('Failed to fetch') } }
      after = () => { if (++n === stop) dies() }
      await job().catch(() => {})
      after = null; whole = !mine.dead
      vi.clearAllTimers(); await pass(0)                       // nothing of the closed page goes on
      server.request = request; close(mine)
      await open(); await now().boot(); await pass(100_000)
      try { check() } catch (error) { error.message = `closed after change ${stop}: ${error.message}`; throw error }
      expect(stop).toBeLessThan(100)
    }
  }
  const start = async () => { await signIn('a'); now().update(log('one', 10)); await now().sync() }

  it('a save, with something new from another device', () => everywhere(async () => { await start(); server.elsewhere('a', log('there', 5)) },
    async () => { now().update(s => { remove('one')(s); log('two', 20)(s) }); await now().sync() },
    () => {
      expect(sets(S())).toEqual(sets(server.states.a))
      expect([{ one: 10, there: 5 }, { two: 20, there: 5 }, ...(merges ? [] : [{ one: 10, two: 20, there: 5 }])]).toContainEqual(sets(S()))
    }))
  it('a restored backup: all of it or nothing, and the workout in progress with it', () => everywhere(async () => { await start(); now().update(s => { s.active = running('run') }) },
    () => now().replaceAll(profile(workout('backup', 50))),
    () => {
      expect(now().asking).toBeNull(); expect(sets(S())).toEqual(sets(server.states.a))
      if (sets(S()).backup) { expect(sets(S())).toEqual({ backup: 50 }); expect(S().active).toBeNull() }
      else { expect(sets(S())).toEqual({ one: 10 }); expect(S().active).toEqual(running('run')) }
    }))
  it('the update of the page', () => everywhere(async () => {
    disk.clear(); server.session.A = 'a'; server.states.a = { ...profile(workout('sent', 1)), _ts: 5 }
    oldPage('a', { ...profile(workout('sent', 1), workout('unsent', 2)), active: running('run'), _ts: 9 }, { gym_user: JSON.stringify({ id: 'a', name: 'a' }), gym_vault_b: JSON.stringify({ dirty: '1', state: profile(workout('of-b', 3)) }) })
    changes = []
  }, reload, () => {
    expect(now().user.id).toBe('a'); expect(S().active).toEqual(running('run'))
    expect(sets(S())).toEqual({ sent: 1, unsent: 2 }); expect(sets(server.states.a)).toEqual({ sent: 1, unsent: 2 })
    expect(stored('Push of-b')).toBe(true); expect(old('gym_vault_b')).toBeNull(); expect(old('gym_dirty')).toBe('0')
  }))
  it('a guest who creates a profile', () => everywhere(async () => { now().setGuest(true); now().update(s => { log('guest', 1)(s); s.active = running('run') }) },
    async () => { server.session.A = 'a'; now().setUser({ id: 'a', name: 'a' }, { created: true }); await now().sync() },
    () => {
      if (now().guestKept()) now().addGuest()
      expect(sets(S())).toEqual({ guest: 1 }); expect(S().active).toEqual(running('run'))
    }))
  it('signing out: signed in with everything, or signed out', () => everywhere(start, () => now().signOut(), () => {
    if (now().user) expect(sets(S())).toEqual({ one: 10 })
    else expect(sets(S())).toEqual({})
    expect(sets(server.states.a)).toEqual({ one: 10 })
  }))
})

describe('two tabs that start from the same state', () => {
  let one, two
  beforeEach(async () => {
    await signIn('a'); now().update(s => { log('start', 10)(s); log('old', 11)(s) }); await now().sync()
    one = tab; two = await open(); await now().boot(); changes = []
    offline(true)
  })
  const both = wanted => {
    for (let i = 0; i < 5; i++) hear()
    expect(sets(S(one))).toEqual(wanted); expect(sets(S(two))).toEqual(wanted)
  }
  it('both keep what each of them logged, also when nobody is online', async () => {
    slow(one); slow(two)
    use(one).update(log('X', 20)); use(two).update(log('Y', 30))
    arrive(one); arrive(two)
    both({ start: 10, old: 11, X: 20, Y: 30 })
    offline(false); await use(one).sync(); await use(two).sync()
    expect(sets(server.states.a)).toEqual({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it('and what one deleted stays deleted', async () => {
    slow(one); slow(two)
    use(one).update(remove('old')); use(two).update(log('Y', 30))
    arrive(two); arrive(one)
    both({ start: 10, Y: 30 })
  })
  it('also when one is closed at once', async () => {
    slow(one); slow(two)
    use(one).update(log('X', 20)); use(two).update(log('Y', 30))
    arrive(one); arrive(two); close(one)
    use(two); hear()
    expect(sets(S(two))).toEqual({ start: 10, old: 11, X: 20, Y: 30 })
    await reload()
    expect(sets(S())).toEqual({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it('a third tab does not make anything look deleted', async () => {
    const three = await open(); await now().boot(); changes = []
    slow(three)
    use(one).update(log('X', 20)); hear(); use(two).update(log('Y', 30)); hear()
    use(three).update(log('Z', 40)); arrive(three)
    both({ start: 10, old: 11, X: 20, Y: 30, Z: 40 })
  })
  it('sets ticked in one stay when the other saves a setting', async () => {
    use(one).update(s => { s.active = running('run') }); hear()
    slow(one); slow(two)
    use(one).update(s => { s.active.entries[0].sets.push({ w: 50, r: 5, done: true }) }); use(two).update(s => { s.restSec = 120 })
    arrive(one); arrive(two)
    for (let i = 0; i < 5; i++) hear()
    for (const each of [one, two]) { expect(S(each).active.entries[0].sets).toHaveLength(2); expect(S(each).restSec).toBe(120) }
  })
})

describe('two tabs that save at the same moment and close before they hear of each other', () => {
  let one, two
  beforeEach(async () => {
    await signIn('a'); now().update(s => { log('start', 10)(s); log('old', 11)(s); s.active = running('run') }); await now().sync()
    one = tab; two = await open(); await now().boot(); await pass(100_000); changes = []
  })
  const race = async (first, second, last = 'two') => {
    offline(true); slow(one); slow(two)
    use(one).update(first); use(two).update(second)
    for (const each of last === 'two' ? [one, two] : [two, one]) arrive(each)
    close(one); close(two); vi.clearAllTimers(); changes = []; offline(false)
    await pass(1000)
  }
  const starts = async () => { await open(); await now().boot(); await pass(5000) }
  const wanted = all => { expect(sets(S())).toEqual(all); expect(sets(server.states.a)).toEqual(all) }

  it.each(['one', 'two'])('the next start has both workouts, once (tab %s wrote last)', async last => {
    await race(log('X', 20), log('Y', 30), last)
    await starts(); wanted({ start: 10, old: 11, X: 20, Y: 30 })
    expect(now().clash).toBeNull()
    await starts(); wanted({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it.each(['one', 'two'])('what one deleted stays deleted (tab %s wrote last)', async last => {
    await race(remove('old'), log('Y', 30), last)
    await starts(); wanted({ start: 10, Y: 30 })
  })
  it.each(['one', 'two'])('sets, settings and weights are all there (tab %s wrote last)', async last => {
    await race(s => { s.active.entries[0].sets.push({ w: 50, r: 5, done: true }) }, s => { s.restSec = 120; s.bodyweight.push({ d: '2026-12-27', w: 80, t: 1 }) }, last)
    await starts()
    expect(S().active.entries[0].sets).toHaveLength(2); expect(S().restSec).toBe(120); expect(S().bodyweight).toHaveLength(1)
    expect(server.states.a.restSec).toBe(120)
  })
  it('several edits of one tab, in their order', async () => {
    await race(s => { log('X', 20)(s) }, log('Y', 30))
    await open(); await now().boot(); one = tab; two = await open(); await now().boot(); changes = []
    offline(true); slow(one); slow(two)
    use(one).update(log('Z', 40)); use(one).update(remove('X')); use(one).update(weigh('Z', 41)); use(two).update(log('V', 50))
    arrive(one); arrive(two); close(one); close(two); vi.clearAllTimers(); changes = []; offline(false)
    await starts(); wanted({ start: 10, old: 11, Y: 30, Z: 41, V: 50 })
  })
  it('both changed the same workout: one is shown, the other is offered', async () => {
    await race(weigh('old', 91), weigh('old', 92))
    await starts()
    expect([91, 92]).toContain(sets(S()).old)
    expect(now().clash.items).toHaveLength(1); expect(stored('"w":91,') && stored('"w":92,')).toBe(true)
  })
  // One gets the answer that everything is sent, and writes that over what two has logged meanwhile.
  const sentOver = async () => {
    await use(one).update(s => { log('X', 20)(s); s.active = null })
    slow(one); slow(two)
    use(two).update(log('Y', 30)); await use(one).sync()
    arrive(two); arrive(one); close(one); close(two); vi.clearAllTimers(); changes = []
    expect(JSON.parse(disk.get('transforma_data_a')).dirty).toBe(false)
  }
  it('one had its answer from the server and thinks that everything is sent', async () => {
    await sentOver(); await starts(); wanted({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it('and then the next start finds that somebody signed out', async () => {
    await sentOver(); disk.set('transforma_leaving', '1')
    await starts(); expect(now().user).toBeNull()
    await signIn('a'); wanted({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it('and then a third tab signs out: it asks first', async () => {
    const three = await open(); await now().boot(); await sentOver()
    use(three); server.offline = true
    expect((await now().signOut())?.changes).toBe(true)
    server.offline = false; expect(await now().signOut()).toBeFalsy()
    expect(sets(server.states.a)).toEqual({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it('one was taking over what an older page left', async () => {
    oldPage('a', { ...profile(workout('start', 10), workout('old', 11), workout('there', 72.5)), _ts: Date.now() })
    offline(true); slow(one); slow(two)
    await use(one).sync(); use(two).update(log('Y', 30))
    arrive(one); arrive(two); close(one); close(two); vi.clearAllTimers(); changes = []; offline(false)
    await starts(); wanted({ start: 10, old: 11, there: 72.5, Y: 30 })
  })
  it('one had something that did not fit before', async () => {
    use(two).update(log('W', 1)); hear(); await pass(100_000); changes = []
    const before = room
    disk.forEach((_, key) => { if (/edits/.test(key)) disk.delete(key) })
    use(one); room = size(); now().update(log('X', 20)); expect(now().full).toBe(true); room = before
    await race(log('Z', 40), log('Y', 30))
    await starts(); wanted({ start: 10, old: 11, W: 1, X: 20, Y: 30, Z: 40 })
  })
  it('the next start and a tab that is still open come to the same', async () => {
    offline(true); slow(one); slow(two)
    use(one).update(s => { s.restSec = 100 }); use(two).update(s => { s.restSec = 120 })
    arrive(one); arrive(two); close(two)
    const heard = changes; changes = []
    const three = await open(); changes = [...heard, ...changes]; hear()
    expect(S(one).restSec).toBe(S(three).restSec)
    expect(JSON.parse(disk.get('transforma_data_a')).state.restSec).toBe(S(one).restSec)
  })
  it('without an account', async () => {
    await now().signOut(); await now().signOut(true); hear()
    tabs = []; await open(); now().setGuest(true); now().update(log('start', 1)); one = tab
    two = await open(); await now().boot(); await pass(100_000); changes = []
    await race(log('X', 20), log('Y', 30))
    await open(); await now().boot()
    expect(sets(S())).toEqual({ start: 1, X: 20, Y: 30 })
    await signIn('b', { created: true }); expect(sets(server.states.b)).toEqual({ start: 1, X: 20, Y: 30 })
    await now().signOut(); expect(S().workouts).toEqual([])
    expect(stored('Push')).toBe(false)                        // and does not come back
  })
  it('without an account, while one restores a backup', async () => {
    await now().signOut(); await now().signOut(true); hear()
    tabs = []; await open(); now().setGuest(true); now().update(log('start', 1)); one = tab
    two = await open(); await now().boot(); await pass(100_000); changes = []
    slow(one); slow(two)
    expect(await use(one).replaceAll(profile(workout('backup', 50)))).toBe('done'); use(two).update(log('Y', 30))
    arrive(one); arrive(two); tabs = []; vi.clearAllTimers(); changes = []
    await open(); expect(sets(S())).toEqual({ backup: 50, Y: 30 })
  })
  it('somebody else signs in first: it waits for its owner', async () => {
    await race(log('X', 20), log('Y', 30))
    server.session.A = 'b'; await starts()
    expect(now().user.id).toBe('b'); expect(sets(S())).toEqual({})
    await now().signOut(); await signIn('a'); await pass(5000)
    wanted({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it('without room at the next start nothing is thrown away', async () => {
    await race(log('X', 20), s => { log('Y', 30)(s); s.workouts.at(-1).name = 'Push Y '.repeat(50) }, 'one')
    room = size(); offline(true); await starts()
    expect(sets(S())).toEqual({ start: 10, old: 11, X: 20, Y: 30 })
    offline(false); room = Infinity; await starts(); wanted({ start: 10, old: 11, X: 20, Y: 30 })
  })
  it('nothing of it is left later, nor after a sign-out', async () => {
    await race(log('X', 20), log('Y', 30)); await starts(); await pass(100_000); await starts()
    expect([...disk.keys()].filter(key => /tab/.test(key))).toEqual([])
    now().update(log('Z', 40)); await now().sync(); now().update(s => { s.active = null })
    expect(await now().signOut()).toBeFalsy()
    expect(stored('Push')).toBe(false)
  })
})

describe('replacing everything while a workout is running', () => {
  beforeEach(async () => { await signIn('a'); now().update(log('one', 10)); await now().sync(); now().update(s => { s.active = running('run') }) })
  const backup = profile(workout('backup', 50))

  it('the server does not take it: the workout goes on', async () => {
    const request = server.request
    server.request = (name, path, options) => { server.refusePut = options?.body?.includes('Push backup') ? { status: 413, code: 'TOO_LARGE' } : null; return request(name, path, options) }
    expect(await now().replaceAll(backup)).toBe('unchanged')
    expect(S().active).toEqual(running('run')); expect(sets(S())).toEqual({ one: 10 })
    expect(sets(server.states.a)).toEqual({ one: 10 })
    await reload(); expect(S().active).toEqual(running('run'))
  })
  it('another device saved something, and the person keeps that: the workout goes on', async () => {
    const request = server.request
    let once = true
    server.request = (name, path, options) => { const answer = request(name, path, options); if (once && server.calls.at(-1).startsWith('GET')) { once = false; server.elsewhere('a', log('there', 5)) } return answer }
    if (merges) { once = false; server.request = (name, path, options) => { if (options?.body?.includes('"replace":true')) { server.request = request; server.elsewhere('a', log('there', 5)) } return request(name, path, options) } }
    expect(await now().replaceAll(backup)).toBe('asking')
    await reload(); expect(now().asking).toBeTruthy()
    await now().answerAsked(false)
    expect(sets(S())).toEqual({ one: 10, there: 5 }); expect(sets(server.states.a)).toEqual({ one: 10, there: 5 })
    expect(S().active).toEqual(running('run'))
  })
  it('without an answer it is waiting, not done; then it is asked again', async () => {
    const request = server.request
    server.request = async (name, path, options) => { if (options?.body?.includes('Push backup')) throw new TypeError('Failed to fetch'); return request(name, path, options) }
    expect(await now().replaceAll(backup)).toBe('waiting')
    server.request = request; now().update(log('after', 7)); await reload()
    expect(sets(server.states.a)).toEqual({ backup: 50, after: 7 }); expect(sets(S())).toEqual({ backup: 50, after: 7 })
  })
  it('without room for it nothing changes', async () => {
    room = size() + 100
    expect(await now().replaceAll(profile(...Array.from({ length: 30 }, (_, i) => workout('big' + i))))).toBe('full')
    expect(sets(S())).toEqual({ one: 10 }); expect(S().active).toEqual(running('run'))
    room = Infinity; await reload()
    expect(sets(S())).toEqual({ one: 10 }); expect(sets(server.states.a)).toEqual({ one: 10 }); expect(S().active).toEqual(running('run'))
  })
})

describe('two versions of a workout', () => {
  const clash = async (mine, theirs) => {
    offline(true); now().update(weigh('one', mine)); await now().sync(); await pass(1000)
    offline(false); server.elsewhere('a', weigh('one', theirs)); await now().sync()
  }
  beforeEach(async () => { await signIn('a'); now().update(log('one', 10)); await now().sync() })
  it('leave the storage once the person has seen them', async () => {
    await clash(15, 91.5)
    expect(now().clash.items).toHaveLength(1); expect(stored('91.5')).toBe(true); expect(stored('"w":15,')).toBe(true)
    now().clashTold(); await now().sync()
    expect([...disk.keys()].filter(key => /clash/.test(key))).toEqual([])
    expect(await now().signOut()).toBeFalsy()
  })
  it('do not stop saving for good when there is no room for them', async () => {
    room = 0
    await clash(15, 91.5)
    expect(now().clash.items).toHaveLength(1); expect(now().synced).toBe(false)
    now().clashTold(); await now().sync()
    expect(now().synced).toBe(true); expect(now().clash).toBeNull()
    expect(sets(server.states.a)).toEqual(sets(S()))
  })
})
})

describe('when the server is changed in the middle', () => {
  // `before(call)` is asked before every request.
  const switchWhen = when => {
    const request = server.request
    let once = true
    server.request = (name, path, options = {}) => { if (once && when(options.method || 'GET', path, options.body)) { once = false; server.merges = !server.merges } return request(name, path, options) }
  }
  const start = async merges => {
    vi.useFakeTimers({ now: Date.parse('2026-12-27T10:00:00Z') })
    server = standIn(merges); disk = new Map(); room = Infinity; tabs = []; changes = []; after = null
    api.mockReset(); api.mockImplementation((path, options) => server.request('A', path, options))
    await open(); await signIn('a'); now().update(log('one', 10)); await now().sync()
  }
  afterEach(() => { vi.useRealTimers(); for (const name of ['localStorage', 'document', 'window', 'location']) delete globalThis[name] })

  it('to the older one after a lost answer: equal times are not taken for equal data', async () => {
    await start(true)
    server.elsewhere('a', log('Y', 5)); await pass(1000)
    server.loseAnswer = true; now().update(log('X', 20)); await now().sync()
    server.merges = false; await now().sync(); await pass(60_000)
    expect(sets(server.states.a)).toEqual({ one: 10, X: 20, Y: 5 }); expect(sets(S())).toEqual({ one: 10, X: 20, Y: 5 })
  })
  it('to the newer one: a save starts again from a read', async () => {
    await start(false)
    now().update(remove('one')); now().update(log('two', 20))
    switchWhen(method => method === 'PUT'); await now().sync()
    expect(sets(server.states.a)).toEqual({ two: 20 }); expect(sets(S())).toEqual({ two: 20 })
    expect(now()).toMatchObject({ synced: true, outdated: false })
  })
  it.each([['newer', false, method => method === 'PUT'], ['older', true, (_, __, body) => body?.includes('"replace":true')]])('to the %s one during a reset: asks, and never says that it is done', async (_, merges, when) => {
    await start(merges)
    switchWhen(when)
    expect(await now().replaceAll(EMPTY)).toBe('asking')
    await pass(60_000); await reload(); await pass(60_000)
    expect(now().asking).toBeTruthy(); expect(sets(server.states.a)).toEqual({ one: 10 })
    await now().answerAsked(true)
    expect(sets(server.states.a)).toEqual({}); expect(sets(S())).toEqual({})
    await reload(); expect(sets(S())).toEqual({}); expect(now()).toMatchObject({ asking: null, synced: true })
  })
  it('or keeps everything, when that is the answer', async () => {
    await start(false)
    switchWhen(method => method === 'PUT'); await now().replaceAll(EMPTY); await now().answerAsked(false)
    expect(sets(S())).toEqual({ one: 10 }); expect(sets(server.states.a)).toEqual({ one: 10 })
  })

  it('so much that this page is too old: says so, keeps everything, and never reloads by itself', async () => {
    await start(true)
    server.refusePut = { status: 426, code: 'RELOAD' }
    now().update(log('two', 20)); await now().sync()
    expect(now()).toMatchObject({ outdated: true, synced: false })
    const calls = server.calls.length
    now().update(s => { s.active = running('run') }); now().update(log('three', 30)); await pass(3_600_000)
    expect(server.calls).toHaveLength(calls); expect(tab.location.reload).not.toHaveBeenCalled()
    server.refusePut = null; await reload()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 }); expect(S().active).toEqual(running('run'))
    expect(now().outdated).toBe(false)
  })
})
