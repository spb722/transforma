// docs/SYNC.md: what the website does with a server that keeps versions and merges.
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
const sets = state => Object.fromEntries(state.workouts.map(w => [w.id, w.entries[0].sets[0].w]))

let server, values, refuse, store, listeners
const now = () => store.getState()
const S = () => now().S
const DATA = 'transforma_data_a', SENDING = 'transforma_sending_a'
const at = key => JSON.parse(values.get(key) ?? 'null')
const bodies = () => server.bodies.map(body => JSON.parse(body))
const open = async () => { vi.resetModules(); store = (await import('./useStore.js')).useStore }
const reload = async () => { await open(); await now().boot() }
const signIn = async (id, more) => { server.session.A = id; now().setUser({ id, name: id }, more); await now().sync() }
const pass = ms => vi.advanceTimersByTimeAsync(ms)

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-27T10:00:00Z') })
  server = standIn(true); values = new Map(); refuse = null; listeners = {}
  api.mockReset(); api.mockImplementation((path, options) => server.request('A', path, options))
  const listen = (name, fn) => { listeners[name] = fn }
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null, removeItem: key => { values.delete(key) },
    setItem: (key, value) => { if (refuse?.test(key)) throw new Error('full'); values.set(key, String(value)) }
  }
  globalThis.document = { addEventListener: listen, visibilityState: 'visible' }
  globalThis.window = { addEventListener: listen }
  globalThis.location = { reload: vi.fn() }
  await open()
  await signIn('a')
  now().update(s => { log('one', 10)(s); log('two', 20)(s) }); await now().sync()
  server.bodies.length = 0
})
afterEach(() => {
  vi.useRealTimers()
  for (const name of ['localStorage', 'document', 'window', 'location']) delete globalThis[name]
})

describe('a save', () => {
  it('says what it is, whose, and what it was made from', async () => {
    const { rev } = await server.request('A', '/api/data')
    now().update(s => { log('three', 30)(s); s.active = { id: 'now', entries: [] } }); await now().sync()
    const [body] = bodies()
    expect(body).toMatchObject({ owner: 'a', base: rev })
    expect(body.op).toMatch(/^[\w-]{16,64}$/)
    expect(body).not.toHaveProperty('replace')
    expect(body.state).not.toHaveProperty('active')
    expect(body.state).not.toHaveProperty('_rev')
    expect(S()).not.toHaveProperty('_rev')
    now().update(log('four', 40)); await now().sync()
    expect(bodies()[1].op).not.toBe(body.op)
    expect(bodies()[1].base).not.toBe(rev)
  })
  it('is one request, on the address only a merging server has', async () => {
    server.calls.length = 0; now().update(log('three', 30)); await now().sync()
    expect(server.calls).toEqual(['PUT /api/data/merge'])
  })
  it('is sent again letter by letter after a lost answer, also after a reload and an edit', async () => {
    server.loseAnswer = true
    now().update(log('three', 30)); await now().sync()
    server.elsewhere('a', log('there', 5))
    now().update(remove('three')); now().update(log('four', 40))
    await reload()
    expect(server.bodies).toHaveLength(3)                   // the same again, then the edit
    expect(server.bodies[1]).toBe(server.bodies[0])
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5, four: 40 })
    expect(sets(S())).toEqual(sets(server.states.a))
    expect(now().clash).toBeNull()
    expect(values.has(SENDING)).toBe(false)
  })
  it('works without room to store it first', async () => {
    refuse = /sending/; server.loseAnswer = true
    now().update(log('three', 30)); await now().sync(); await now().sync()
    expect(server.bodies[1]).toBe(server.bodies[0])
    expect(now().synced).toBe(true)
  })
  it('deletes what was deleted here and keeps what another device added', async () => {
    server.elsewhere('a', log('there', 5))
    now().update(remove('one')); await now().sync()
    expect(sets(server.states.a)).toEqual({ two: 20, there: 5 })
    expect(sets(S())).toEqual({ two: 20, there: 5 })
  })
  it('deletes here what another device deleted, even with something unsent', async () => {
    server.elsewhere('a', remove('one'))
    now().update(log('three', 30)); await now().sync()
    expect(sets(S())).toEqual({ two: 20, three: 30 })
  })
  it('remembers its base while the owner is signed out', async () => {
    now().update(remove('one')); server.session.A = null; await now().sync()
    expect(now().user).toBeNull()
    server.elsewhere('a', log('there', 5))
    await signIn('a')
    expect(sets(server.states.a)).toEqual({ two: 20, there: 5 })
  })
  it('is repeated by its owner after the session ended in between', async () => {
    server.loseAnswer = true; now().update(log('three', 30)); await now().sync()
    server.session.A = null; await now().sync(); await signIn('a')
    expect(server.bodies[1]).toBe(server.bodies[0])
    expect(sets(S())).toEqual({ one: 10, two: 20, three: 30 })
  })
  it('has no base when this device cannot be sure of it', async () => {
    refuse = /data_a/; server.elsewhere('a', log('there', 5))
    now().update(log('three', 30)); await now().sync()        // the stored copy is now older than the answer
    refuse = null; await reload()
    expect(sets(S())).toEqual({ one: 10, two: 20, there: 5, three: 30 })
    values.set(DATA, '{"state": {"workouts": [')              // damaged
    values.delete(SENDING)
    await reload()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5, three: 30 })
    expect(sets(S())).toEqual({ one: 10, two: 20, there: 5, three: 30 })
  })
  it('keeps both when storage is full in one tab while another tab goes on', async () => {
    const tab = store
    refuse = /data_a/; now().update(log('full', 30)); refuse = null       // only in this tab's memory
    await open(); server.elsewhere('a', log('there', 5)); await now().sync()  // the other tab takes the new version
    expect(at(DATA).dirty).toBe(false)
    store = tab
    expect(now().unsent().changes).toBe(true)
    now().update(log('more', 40)); await now().sync()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5, full: 30, more: 40 })
    expect(sets(S())).toEqual({ one: 10, two: 20, there: 5, full: 30, more: 40 })
    expect(now().unsent()).toBeNull()
  })
  it('of another tab says nothing about what is only in this tab', async () => {
    const tab = store
    refuse = /data_a/; now().update(log('full', 30)); refuse = null
    await open(); server.elsewhere('a', log('there', 5)); await now().sync()
    server.loseAnswer = true; now().update(log('other tab', 6)); await now().sync()
    store = tab; await now().sync()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5, 'other tab': 6, full: 30 })
  })
  it('from two tabs is one save', async () => {
    now().update(log('three', 30))
    const first = now(), start = first.sync()
    await open(); await Promise.all([start, now().sync()])
    expect(new Set(bodies().map(body => body.op)).size).toBe(1)
    expect(sets(S())).toEqual({ one: 10, two: 20, three: 30 })
    expect(at(DATA).dirty).toBe(false)
  })
})

describe('reading', () => {
  it('looks again when the page becomes visible', async () => {
    await reload(); server.elsewhere('a', s => { log('there', 5)(s); remove('one')(s) })
    listeners.visibilitychange(); await pass(0)
    expect(sets(S())).toEqual({ two: 20, there: 5 })
    expect(server.bodies).toHaveLength(0)
  })
  it('does not take newer work for deleted after the owner restored an older backup', async () => {
    server.states.a = { ...server.states.a, workouts: [workout('one', 10)], _ts: 1 }      // without "two"
    await reload()
    expect(sets(S())).toEqual({ one: 10, two: 20 })
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20 })
    server.elsewhere('a', remove('two')); await now().sync()                                 // this is a deletion
    expect(sets(S())).toEqual({ one: 10 })
  })
  it('changes no setting of an account when somebody signs in on a new device', async () => {
    server.elsewhere('a', s => { s.lang = 'fr' }); await now().signOut()
    now().update(s => { s.lang = 'de' }); await signIn('a')
    expect(S().lang).toBe('fr')
    expect(server.states.a.lang).toBe('fr')
  })
  it('closes a workout in progress that was finished on another device', async () => {
    now().update(s => { s.active = { id: 'run', name: 'Legs', entries: [] } })
    server.elsewhere('a', log('run', 70)); await now().sync()
    expect(S().active).toBeNull()
    now().update(s => { s.active = { id: 'other', entries: [] } }); await now().sync()
    expect(S().active.id).toBe('other')
  })
  it('takes the work of a guest into an account that only has results for a trainer', async () => {
    await now().signOut(); now().update(log('guest', 1))
    server.results.b = [{ ...workout('s1', 80), assignedSessionId: 's1', assignedReceivedAt: '2026-12-26' }]
    await signIn('b')
    expect(sets(S())).toEqual({ s1: 80 }); expect(now().guestKept()).toBe(true)      // theirs only if they say so
    now().addGuest(); await now().sync()
    expect(now().guestKept()).toBe(false); expect(values.has('transforma_data_guest')).toBe(false)
    expect(sets(S())).toEqual({ guest: 1, s1: 80 })
    expect(sets(server.states.b)).toMatchObject({ guest: 1 })
  })
  it('takes no web page of a hotel for an answer', async () => {
    api.mockResolvedValue({}); now().update(log('three', 30)); await now().sync()
    expect(now().user.id).toBe('a'); expect(now().synced).toBe(false)
    api.mockImplementation((path, options) => options?.method === 'PUT' ? Promise.resolve({}) : server.request('A', path, options)); await now().sync()
    expect(now().synced).toBe(false)
    api.mockImplementation((path, options) => server.request('A', path, options)); await now().sync()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
  })
})

describe('a clash', () => {
  it('found by the server is shown and kept', async () => {
    server.elsewhere('a', weigh('one', 90)); await pass(1000); server.moreClashes = 3
    now().update(weigh('one', 15)); await now().sync()
    expect(sets(S()).one).toBe(15)
    expect(now().clash).toMatchObject({ more: 3, items: [{ list: 'workouts', id: 'one' }] })
    expect(at('transforma_clash_a').items[0].other.entries[0].sets[0].w).toBe(90)
  })
  it('is not one when only the time zone of the reminder differs', async () => {
    const reminder = tz => s => { s.reminder = { on: true, time: '08:00', tz } }
    server.elsewhere('a', reminder('Europe/Berlin')); now().update(reminder('Asia/Kolkata')); await now().sync()
    expect(now().clash).toBeNull()
  })
})

describe('when the server refuses', () => {
  const refused = async (answer, ms = 0) => { server.refusePut = answer; now().update(log('three', 30)); await now().sync(); server.refusePut = null; await pass(ms) }
  it.each([['TOO_MANY', 429, 60], ['BUSY', 503, 2], ['NOT_SAVED', 500, 0], ['UNCONFIRMED', 500, 0], ['DISK_FULL', 507, 0]])('%s: waits, then sends the same again', async (code, status, retryAfter) => {
    await refused({ status, code, retryAfter }, (retryAfter || 30) * 1000 - 1)
    expect(now().refused).toBe(code === 'DISK_FULL' ? code : null)
    expect(server.bodies).toHaveLength(1)
    await pass(1)
    expect(server.bodies.length).toBeGreaterThan(1)
    expect(server.bodies[1]).toBe(server.bodies[0])
    expect(now()).toMatchObject({ synced: true, refused: null })
  })
  it.each([['TOO_LARGE', 413, 'TOO_LARGE'], [undefined, 413, 'TOO_LARGE'], ['INVALID', 422, 'INVALID']])('%s: says so and does not repeat it', async (code, status, reason) => {
    await refused({ status, code }, 3_600_000)
    expect(server.bodies).toHaveLength(1)
    expect(now()).toMatchObject({ refused: reason, synced: false })
    expect(sets(S())).toEqual({ one: 10, two: 20, three: 30 })
    now().update(remove('one')); await pass(1500)
    expect(bodies()[1].op).not.toBe(bodies()[0].op)
    expect(now()).toMatchObject({ refused: null, synced: true })
    expect(sets(server.states.a)).toEqual({ two: 20, three: 30 })
  })
  it('an edit is no reason to come back before the server said so', async () => {
    await refused({ status: 429, code: 'TOO_MANY', retryAfter: 60 })
    now().update(log('meanwhile', 1)); await now().sync(); await pass(59_000)
    expect(server.bodies).toHaveLength(1)
    await pass(1000)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30, meanwhile: 1 })
  })
  it('INVALID: tries again only after a change', async () => {
    await refused({ status: 422, code: 'INVALID' })
    listeners.visibilitychange?.(); await now().sync()
    expect(server.bodies).toHaveLength(1)
    expect(now()).toMatchObject({ refused: 'INVALID', synced: false })
  })
  it('OP_REUSED: makes a new save', async () => {
    await refused({ status: 422, code: 'OP_REUSED' }, 30_000)
    expect(bodies()[1].op).not.toBe(bodies()[0].op)
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
  })
  it('OTHER_ACCOUNT: never sends that again, and nothing is lost', async () => {
    await refused({ status: 409, code: 'OTHER_ACCOUNT' }, 30_000)
    expect(bodies()[1].op).not.toBe(bodies()[0].op)
    expect(bodies()[1].base).toBeNull()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
  })
  it('OTHER_ACCOUNT while only reading: forgets that version and goes on', async () => {
    server.states.b = { workouts: [workout('of-b', 1)], _ts: 1 }
    const { rev } = await (server.session.A = 'b', server.request('A', '/api/data')); server.session.A = 'a'
    values.set(DATA, JSON.stringify({ ...at(DATA), base: rev })); await reload(); server.elsewhere('a', log('there', 5))
    server.calls.length = 0; await now().sync()
    expect(server.calls.length).toBeLessThan(5)
    expect(now().user.id).toBe('a')
    expect(sets(S())).toEqual({ one: 10, two: 20, there: 5 })
    expect(now().synced).toBe(true)
  })
  it('OTHER_ACCOUNT because somebody else is signed in: the save waits for its owner', async () => {
    now().update(log('three', 30)); server.session.A = 'b'; await now().sync()
    expect(now().user).toBeNull()
    expect(server.states.b).toBeUndefined()
    await signIn('a')
    expect(server.bodies[1]).toBe(server.bodies[0])
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
  })
})

describe('when stored data is damaged', () => {
  const damaged = async change => {
    server.elsewhere('a', log('there', 5))
    const { state } = at(DATA), text = change(state)
    values.set(DATA, text ? `{"dirty":true,"base":"rev-2","state":${text}` + (text.endsWith('}') ? '}' : '') : JSON.stringify({ ...at(DATA), dirty: true, state }))
    await reload()
    expect(now().ready).toBe(true)
    expect(sets(server.states.a)).toMatchObject({ one: 10, two: 20, there: 5 })
    expect(sets(S())).toMatchObject({ one: 10, two: 20, there: 5 })
    expect(S().workouts.flatMap(w => w.entries)).not.toContain(null)
  }
  it.each([
    ['cut off', state => JSON.stringify(state).slice(0, 40)], ['a list', () => '[]'], ['a text', () => '"x"'], ['a number', () => '1'],
    ['without workouts', state => { delete state.workouts }], ['with no list of workouts', state => { state.workouts = null }],
    ['with workouts of another shape', state => { state.workouts = { 0: state.workouts[0] } }], ['with an empty entry', state => { state.workouts = [null] }],
    ['with an empty place in a workout', state => { state.workouts[0].entries.unshift(null) }],
    ['with odd parts', state => { state.customEx = 'x'; state.week = []; state.bodyweight = {}; state.exWeights = null }]
  ])('%s: nothing counts as deleted, and the page starts', async (_, change) => { await damaged(change) })

  it.each(['{', '[]', '{"a":1}'])('the version is %s: nothing is lost, also when it is put away', async text => {
    now().update(log('three', 30)); values.set(DATA, values.get(DATA).replace(/"base":"[^"]*"/, () => '"base":' + (text === '{' ? '7' : text)))
    server.session.A = null; await now().sync(); await signIn('a')
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
    expect(now().synced).toBe(true)
  })
  it('keeps what cannot be read', async () => {
    const cut = values.get(DATA).slice(0, 60)
    values.set(DATA, cut); await reload()
    expect(sets(S())).toEqual({ one: 10, two: 20 })
    expect([...values].filter(([key]) => key.startsWith('transforma_damaged_a_')).map(([, text]) => text)).toEqual([cut])
  })
  it.each([['cut off', '{"op":'], ['of another shape', '[]'], ['without a state', '{"op":"0123456789abcdef"}']])('the save on its way is %s: makes a new one', async (_, sending) => {
    now().update(log('three', 30)); values.set(SENDING, sending)
    await reload()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
    expect(now().synced).toBe(true)
  })
  it.each(['{', '[]', '{"items":{}}', '{"items":[null]}'])('the clashes are %s: the page starts and saves', async text => {
    values.set('transforma_clash_a', text); server.elsewhere('a', weigh('one', 90)); await pass(1000)
    now().update(weigh('one', 15)); await reload()
    expect(now().synced).toBe(true)
    expect(now().clash.items).toHaveLength(1)
  })
  it.each(['{', '[]', '{"state":null,"base":"rev-2"}', '{"dirty":"1","base":"rev-2","state":{"workouts":null}}'])('put-away work is %s: nothing counts as deleted', async text => {
    server.session.A = null; await now().sync()
    values.set(DATA, text); await signIn('a')
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20 })
    expect(sets(S())).toEqual({ one: 10, two: 20 })
  })
  it.each(['{', '[]', '{}', '{"id":5}'])('the person is %s: asks the server who it is', async text => {
    values.set('transforma_person', text); await reload()
    expect(now().user.id).toBe('a')
    expect(sets(S())).toEqual({ one: 10, two: 20 })
  })
})

describe('the version of this device has become too old', () => {
  const away = async change => { server.elsewhere('a', change); server.forget('a'); await reload() }
  it('with nothing unsent it takes what the server has: what was deleted stays deleted', async () => {
    await away(remove('one'))
    expect(sets(S())).toEqual({ two: 20 }); expect(sets(server.states.a)).toEqual({ two: 20 }); expect(now().clash).toBeNull(); expect(bodies()).toEqual([])
  })
  it('a reset stays a reset, and the workout in progress stays here', async () => {
    now().update(s => { s.active = { id: 'run', name: 'Running', entries: [] } })
    await away(s => { s.workouts = []; s.exWeights = {} })
    expect(sets(S())).toEqual({}); expect(sets(server.states.a)).toEqual({}); expect(S().active?.id).toBe('run')
  })
  it('something unsent: nothing counts as deleted', async () => {
    server.offline = true; now().update(log('three', 30)); await pass(3000); server.offline = false
    await away(remove('one'))
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, three: 30 })
  })
  it('a server that does not say why it lacks the version: nothing counts as deleted', async () => {
    server.tellsAge = false; await away(remove('one'))
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20 })
  })
})

describe('when the person changes in the middle', () => {
  // Somebody else signs in while the request with this path is on its way.
  const during = path => {
    const matches = where => where.split('?')[0] === path
    const request = server.request
    let once = true
    server.request = async (name, where, options) => {
      const answer = await request(name, where, options)
      if (once && matches(where)) { once = false; server.session.A = 'b'; now().setUser({ id: 'b', name: 'b' }); await pass(0) }
      return answer
    }
  }
  beforeEach(() => { server.states.b = { workouts: [workout('of-b', 1)], routines: [], bodyweight: [], _ts: 1 } })
  const bIsFine = async () => {
    await now().sync(); await pass(5000)
    expect(now().user.id).toBe('b')
    expect(sets(server.states.b)).toEqual({ 'of-b': 1 })
    expect(sets(S())).toEqual({ 'of-b': 1 })
    expect(server.session.A).toBe('b')
  }
  it('a reset does not reach the other person', async () => {
    during('/api/data')
    expect(await now().replaceAll({ workouts: [], routines: [] })).toBe('unchanged')
    await bIsFine()
  })
  it.each([['signOut', '/api/data/merge'], ['signOut', '/api/logout'], ['signOutAll', '/api/data/merge']])('%s during %s does not sign out the other person', async (name, path) => {
    now().update(log('three', 30)); during(path)
    const request = server.request
    if (path === '/api/logout') server.request = (who, where, options) => (where === path ? request(who, where, options).then(answer => { server.session.A = 'b'; return answer }) : request(who, where, options))
    await now()[name]()
    await bIsFine()
    expect(server.calls.filter(call => call.includes('logout')).length).toBe(path === '/api/logout' ? 1 : 0)
  })
})

describe('replacing everything', () => {
  const EMPTY = { workouts: [], routines: [], bodyweight: [] }
  it('sends what is unsent first, then becomes exactly what was asked', async () => {
    now().update(log('unsent', 5)); server.elsewhere('a', log('there', 6))
    expect(await now().replaceAll({ ...EMPTY, workouts: [workout('backup', 50)], _rev: 'of somebody else' })).toBe('done')
    expect(bodies().map(body => [Object.keys(sets(body.state)).join(' '), body.replace])).toEqual([['one two unsent', undefined], ['backup', true]])
    expect(sets(server.states.a)).toEqual({ backup: 50 })
    expect(sets(S())).toEqual({ backup: 50 })
    expect(values.get(DATA)).not.toContain('of somebody else')
    expect(now().synced).toBe(true)
  })
  it('changes nothing without a connection', async () => {
    server.offline = true
    expect(await now().replaceAll(EMPTY)).toBe('unchanged')
    expect(sets(S())).toEqual({ one: 10, two: 20 })
  })
  it('changes nothing when the server does not accept it', async () => {
    const request = server.request
    server.request = (name, path, options) => { server.refusePut = options?.body?.includes('"replace":true') ? { status: 422, code: 'INVALID' } : null; return request(name, path, options) }
    expect(await now().replaceAll({ ...EMPTY, workouts: [workout('odd')] })).toBe('unchanged')
    expect(sets(S())).toEqual({ one: 10, two: 20 })
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20 })
    expect(now().refused).toBeNull()
  })
  it('holds after a lost answer, with what was logged since', async () => {
    const request = server.request
    server.request = (name, path, options) => { server.loseAnswer = !!options?.body?.includes('"replace":true'); return request(name, path, options) }
    await now().replaceAll(EMPTY)
    server.request = request; server.loseAnswer = false
    now().update(log('after', 7)); await reload()
    expect(sets(S())).toEqual({ after: 7 })
    expect(sets(server.states.a)).toEqual({ after: 7 })
  })

  describe('with results that wait to be sent', () => {
    const BOX = 'transforma_coaching_outbox_v1_a', result = { sessionId: 's1', state: 'finished', clientFinishedAt: 'x', actualWorkout: { id: 's1' } }
    const waiting = () => (at(BOX) || []).map(({ queuedAt, ...one }) => one), sent = []
    beforeEach(() => { sent.length = 0; vi.stubGlobal('fetch', vi.fn(async (path, { body }) => { if (!server.takes) throw new TypeError('Failed to fetch'); sent.push([path, JSON.parse(body)]); return new Response('{"data":{"sessionId":"s1"}}') })) })
    afterEach(() => { vi.unstubAllGlobals() })
    it('they go out again, and never with the profile', async () => {
      server.takes = true; expect(await now().replaceAll({ ...EMPTY, _backup: { owner: 'a', results: [result] } }, [result])).toBe('done'); await pass(0)
      expect(sent).toEqual([['/api/coaching/sessions/result', result]]); expect(waiting()).toEqual([])
      expect(server.bodies.join()).not.toMatch(/"s1\\?"|_backup/); expect(values.get(DATA)).not.toMatch(/"s1\\?"|_backup/)
    })
    it('they are stored in the same write as everything else, and wait there until that has arrived', async () => {
      const { request } = server; server.request = (name, path, options) => { server.offline = !!options?.body?.includes('"replace":true'); return request(name, path, options) }
      const kept = [], { setItem } = localStorage; localStorage.setItem = (key, value) => { setItem(key, value); if (key === DATA) kept.push([S().unit, JSON.parse(value).state.unit, value.includes('"s1"')]) }
      expect(await now().replaceAll({ ...EMPTY, unit: 'lb' }, [result])).toBe('waiting')
      expect(kept.every(([, unit, has]) => (unit === 'lb') === has)).toBe(true); expect(kept.some(([, , has]) => has)).toBe(true)
      expect(waiting()).toEqual([]); expect(now().unsent()).toMatchObject({ results: true }); expect(now().backup()._backup).toEqual({ owner: 'a', results: [result] })
      server.request = request; server.offline = false; await reload()
      expect(waiting()).toEqual([result]); expect(now().backup()._backup.results).toEqual([result]); expect(values.get(DATA)).not.toContain('"s1"')
    })
    it('if everything is refused, they are not there either', async () => {
      const { request } = server; server.request = (name, path, options) => { server.refusePut = options?.body?.includes('"replace":true') ? { status: 422, code: 'INVALID' } : null; return request(name, path, options) }
      expect(await now().replaceAll(EMPTY, [result])).toBe('unchanged'); expect(waiting()).toEqual([]); expect(values.get(DATA)).not.toContain('"s1"')
    })
    it('without room nothing is changed', async () => {
      refuse = /^transforma_data/; expect(await now().replaceAll(EMPTY, [result])).toBe('full'); refuse = null
      expect(sets(S())).toEqual({ one: 10, two: 20 }); expect(waiting()).toEqual([]); expect(now().unsent()).toBeNull()
    })
    it('another device saves meanwhile, and that is replaced as well: they still go out', async () => {
      const { request } = server; let once = true
      server.request = (name, path, options) => { if (once && options?.body?.includes('"replace":true')) { once = false; server.elsewhere('a', log('there', 5)) } return request(name, path, options) }
      expect(await now().replaceAll(EMPTY, [result])).toBe('asking'); expect(waiting()).toEqual([]); await reload()
      await now().sync(); await now().answerAsked(true); expect(waiting()).toEqual([result]); expect(sets(server.states.a)).toEqual({})
    })
    it('or that is kept: then they do not', async () => {
      const { request } = server; let once = true
      server.request = (name, path, options) => { if (once && options?.body?.includes('"replace":true')) { once = false; server.elsewhere('a', log('there', 5)) } return request(name, path, options) }
      await now().replaceAll(EMPTY, [result]); await now().answerAsked(false); expect(waiting()).toEqual([]); expect(sets(server.states.a)).toHaveProperty('there')
    })
    it('what the trainer has received by now is not sent again', async () => {
      server.results.a = [{ ...workout('s1'), assignedSessionId: 's1', assignedReceivedAt: 'x' }]
      expect(await now().replaceAll(EMPTY, [result, { ...result, sessionId: 's2' }])).toBe('done'); expect(waiting().map(one => one.sessionId)).toEqual(['s2'])
    })
    it('nor with the older server, which only says so before', async () => {
      server.merges = false; server.states.a = { ...EMPTY, workouts: [{ ...workout('s1'), assignedSessionId: 's1', assignedReceivedAt: 'x' }], _ts: 5 }; await reload()
      expect(await now().replaceAll(EMPTY, [result, { ...result, sessionId: 's2' }])).toBe('done'); expect(waiting().map(one => one.sessionId)).toEqual(['s2'])
    })
    it('no room for the list: the save that has arrived makes room for it', async () => {
      const { setItem } = localStorage; localStorage.setItem = (key, value) => { if (key === BOX && values.has(SENDING)) throw new Error('full'); setItem(key, value) }
      expect(await now().replaceAll(EMPTY, [result])).toBe('done'); expect(waiting()).toEqual([result])
    })
  })

  describe('while another device saves', () => {
    let done
    beforeEach(async () => {
      const request = server.request
      let once = true
      server.request = (name, path, options) => {
        if (once && options?.body?.includes('"replace":true')) { once = false; server.elsewhere('a', log('there', 5)) }
        return request(name, path, options)
      }
      done = await now().replaceAll({ ...EMPTY, unit: 'lb' })
    })
    it('asks, and sends nothing until there is an answer, also after a reload', async () => {
      expect(done).toBe('asking')                                // neither done nor refused
      expect(now().asking).toBe('CHANGED')
      expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5 })
      const sent = server.bodies.length
      now().update(log('after', 7)); await pass(60_000)
      expect(server.bodies).toHaveLength(sent)
      await reload()
      expect(now().asking).toBe('CHANGED')
      expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5 })
    })
    it('yes: replaces that too', async () => {
      const before = bodies().at(-1)
      now().update(log('after', 7)); await now().answerAsked(true)
      expect(bodies().at(-1)).toMatchObject({ replace: true })
      expect(bodies().at(-1).op).not.toBe(before.op)
      expect(sets(server.states.a)).toEqual({ after: 7 })
      expect(sets(S())).toEqual({ after: 7 })
      expect(now()).toMatchObject({ asking: null, synced: true })
    })
    it('no: everything is back, with what was logged since', async () => {
      now().update(log('after', 100)); await now().answerAsked(false)      // in lb, the unit of the backup
      expect(sets(S())).toEqual({ one: 10, two: 20, there: 5, after: 45.359 })
      expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5, after: 45.359 })
      expect(S().unit).toBe('kg')
      expect(now().synced).toBe(true)
    })
    it('the answer waits for a connection', async () => {
      server.offline = true; await now().answerAsked(true)
      server.offline = false; await pass(30_000)
      expect(sets(server.states.a)).toEqual({})
    })
  })
})

describe('when the server changes its version', () => {
  it('back to the older one: joins first, then forwards again', async () => {
    server.merges = false
    server.elsewhere('a', log('there', 5))
    now().update(log('three', 30)); await now().sync()
    expect(sets(server.states.a)).toEqual({ one: 10, two: 20, there: 5, three: 30 })
    expect(now().keepsCopies).toBe(false)
    now().update(remove('one')); await now().sync()           // nobody else saved: it is a deletion
    expect(sets(server.states.a)).toEqual({ two: 20, there: 5, three: 30 })
    server.merges = true
    now().update(log('four', 40)); await now().sync()
    expect(bodies().at(-1)).toMatchObject({ owner: 'a' })
    expect(bodies().at(-1).base).toMatch(/^rev-/)             // the same data, so its version is known
    expect(sets(server.states.a)).toEqual({ two: 20, there: 5, three: 30, four: 40 })
    expect(now().keepsCopies).toBe(true)
  })
  it('an older server does not lose the work of another device when storage is full', async () => {
    server.merges = false; await now().sync()
    server.elsewhere('a', log('there', 5))
    refuse = /data_a/; now().update(log('three', 30)); server.refusePut = { status: 500 }; await now().sync()
    refuse = null; server.refusePut = null
    await reload()
    expect(sets(server.states.a)).toMatchObject({ one: 10, two: 20, there: 5 })
  })
  it('does not replace everything when the promised copy would not be kept', async () => {
    server.merges = false
    expect(await now().replaceAll({ workouts: [], routines: [] })).toBe('unchanged')
    expect(sets(S())).toEqual({ one: 10, two: 20 })
    expect(await now().replaceAll({ workouts: [], routines: [] })).toBe('done')      // asked again, without the promise
    expect(sets(server.states.a)).toEqual({})
  })
})
