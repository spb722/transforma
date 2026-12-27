// Whose page a request comes from: one way to the server, for the person of the page.
import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { standIn } from '../store/stand-in-server.js'

vi.mock('./format.js', async original => ({ ...await original(), localTZ: () => 'UTC' }))
vi.mock('./mobile.js', () => ({ MOBILE: false }))

const files = (dir, all = []) => { for (const one of readdirSync(dir, { withFileTypes: true })) { const path = `${dir}/${one.name}`; if (one.isDirectory()) files(path, all); else if (/\.jsx?$/.test(path) && !/\.test\.|stand-in/.test(path)) all.push(path) } return all }

describe('the source', () => {
  const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
  const sources = files(root).map(path => ({ path: path.slice(root.length + 1), text: readFileSync(path, 'utf8') }))
  const using = pattern => sources.filter(({ text }) => pattern.test(text)).map(({ path }) => path)

  it('has one way to the server', () => {
    expect(using(/\bfetch\b\s*(\(|\?\.|\.(call|apply|bind))|=\s*(window\.|globalThis\.)?fetch\b|sendBeacon|XMLHttpRequest|EventSource|WebSocket|\baxios\b/)).toEqual(['lib/request.js'])
    expect(using(/from '.*\/request\.js'/).sort()).toEqual(['lib/api.js', 'lib/coaching/api.js', 'store/useStore.js', 'views/CoachIntake.jsx'])
  })
  it('loads no picture or link from the account', () => {
    expect(using(/\b(src|href|action|poster|url)\s*[=(:]\s*[{"'`(]*[^"'`\s]{0,20}\/api\//)).toEqual([])
  })
  it('names what goes without a person, and nothing else does', () => {
    const { text } = sources.find(({ path }) => path === 'lib/request.js')
    expect([...text.matchAll(/^const (ANYBODY|NOBODY_YET) = (.*)$/gm)].map(found => found[2])).toEqual([
      String.raw`/^\/api\/(config|me|(login|register)\/(options|verify)|admin\/.+)$/`, String.raw`/^\/api\/coaching\/invitations\/preview$/`])
  })
  it('the service worker keeps out of it', () => {
    expect(readFileSync(root + '/../public/sw.js', 'utf8')).toMatch(/startsWith\('\/api\/'\)\) return /)
  })
})

describe('a page', () => {
  let server, disk, store, coaching, api, coachingApi, reload, listeners
  const now = () => store.getState()
  const tell = () => { for (const fn of listeners.storage || []) fn({ key: 'transforma_person', newValue: disk.get('transforma_person') }) }
  const settle = () => vi.advanceTimersByTimeAsync(20)
  const account = () => server.asked.filter(one => one.path !== '/api/me')
  // Another tab signed out, and somebody else signed in there. `heard`: this tab has been told.
  const benSignsIn = heard => { server.session.A = 'ben'; disk.set('transforma_person', JSON.stringify({ user: { id: 'ben', name: 'Ben' }, traced: true })); if (heard) tell() }
  beforeEach(async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-27T10:00:00Z') })
    server = standIn(true); disk = new Map(); listeners = {}; reload = vi.fn()
    server.states.ana = { workouts: [], routines: [], _ts: 5 }; server.states.ben = { workouts: [], routines: [], _ts: 5 }
    const methods = { getItem: key => disk.get(key) ?? null, setItem: (key, value) => { disk.set(key, String(value)) }, removeItem: key => { disk.delete(key) } }
    vi.stubGlobal('localStorage', new Proxy({}, { get: (_, key) => methods[key], ownKeys: () => [...disk.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }))
    const listen = (name, fn) => { (listeners[name] ||= []).push(fn) }
    vi.stubGlobal('document', { addEventListener: listen, removeEventListener() {}, visibilityState: 'visible', documentElement: {} })
    vi.stubGlobal('window', { addEventListener: listen, removeEventListener() {}, setInterval, clearInterval })
    vi.stubGlobal('location', { reload })
    vi.stubGlobal('fetch', vi.fn(async (path, options) => {
      const answer = (status, body) => new Response(JSON.stringify(body), { status })
      try { const data = { key: 'AAAA', ...await server.request('A', path, options) }; return answer(200, path.startsWith('/api/coaching') ? { data } : data) }
      catch (e) { if (!e.status) throw e; return answer(e.status, path.startsWith('/api/coaching') ? { error: { code: e.code, message: e.message } } : { error: e.message, code: e.code }) }
    }))
    vi.resetModules()
    store = (await import('../store/useStore.js')).useStore
    coaching = (await import('../store/useCoachingStore.js')).useCoachingStore
    api = (await import('./api.js')).api; coachingApi = (await import('./coaching/api.js')).coachingApi
    server.session.A = 'ana'; now().setUser({ id: 'ana', name: 'Ana' }); await now().sync(); coaching.getState().bindUser(now().user)
    server.asked.length = 0
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('says whose it is with every request for an account', async () => {
    await api('/api/coach/status'); await api('/api/push/test', { method: 'POST', body: '{}' }); await coachingApi('/bootstrap'); await now().sync()
    now().update(s => { s.unit = 'lb' }); await now().sync()
    expect(account().length).toBeGreaterThan(4); expect(account().every(one => one.person === 'ana')).toBe(true)
    expect(fetch.mock.calls.every(([, options]) => !options?.body || options.headers['Content-Type'] === 'application/json')).toBe(true)
  })

  for (const [heard, told] of [[true, 'has heard of it'], [false, 'has not heard of it yet']]) {
    it(`with a form open, somebody else signs in, and the page ${told}: nothing leaves it`, async () => {
      now().hold(); benSignsIn(heard); fetch.mockClear()
      const sent = [api('/api/coach/plan', { method: 'POST', body: '{"intake":{"limitations":"private"}}' }), api('/api/activity', { method: 'POST', body: '{}', keepalive: true }), coachingApi('/bootstrap'), coachingApi('/invitations/preview', { method: 'POST', body: { token: 't' } })]
      for (const one of sent) await expect(one).rejects.toMatchObject({ away: true, status: 409, message: expect.stringContaining('Somebody else') })
      await now().sync(); await coaching.getState().refreshOwnCoaching().catch(() => {})
      expect(fetch).not.toHaveBeenCalled(); expect(now()).toMatchObject({ closing: 'OTHER', user: { id: 'ana' } }); expect(reload).not.toHaveBeenCalled()
      expect(disk.has('coaching_v1_ana')).toBe(false)
    })
  }
  it('without a form it reloads, and nothing leaves it either', async () => {
    benSignsIn(false); fetch.mockClear(); await expect(api('/api/coach/status')).rejects.toMatchObject({ away: true })
    expect(reload).toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled()
  })
  it('somebody else signs in while the answer is on its way: it is not kept', async () => {
    now().hold()
    let answer; fetch.mockImplementationOnce(() => new Promise(done => { answer = () => done(new Response(JSON.stringify({ data: { relationships: [], secret: 'of Ben' } }))) }))
    const waiting = coachingApi('/bootstrap'); benSignsIn(false); answer()
    await expect(waiting).rejects.toMatchObject({ away: true })
  })
  it('nor when that happens while the answer is being read', async () => {
    now().hold()
    let read; fetch.mockImplementationOnce(async () => ({ ok: true, status: 200, headers: new Headers(), json: () => new Promise(done => { read = () => done({ secret: 'of Ben' }) }) }))
    const reading = api('/api/coach/status'); await settle(); benSignsIn(false); read()
    await expect(reading).rejects.toMatchObject({ away: true })
  })
  it('in the same tab the next person signs in while it is on its way: not kept, and no error of the first either', async () => {
    let fail; fetch.mockImplementationOnce(() => new Promise((_, no) => { fail = () => no(new TypeError('Failed to fetch')) }))
    const waiting = api('/api/coach/plan', { method: 'POST', body: '{}' })
    now().setUser(null); server.session.A = 'ben'; now().setUser({ id: 'ben', name: 'Ben' }); fail()
    await expect(waiting).rejects.toMatchObject({ away: true })
  })
  it('only the server knows that somebody else is signed in: a form stays, and says so', async () => {
    const release = now().hold(); server.session.A = 'ben'
    await expect(api('/api/coach/plan', { method: 'POST', body: '{}' })).rejects.toMatchObject({ away: true, status: 409 })
    expect(now()).toMatchObject({ closing: 'OTHER', user: { id: 'ana' } }); expect(server.asked).toEqual([])
    now().update(s => { s.unit = 'lb' }); expect(JSON.parse(disk.get('transforma_data_ana')).state.unit).toBe('lb')
    release(); await vi.advanceTimersByTimeAsync(1000); expect(now().user).toBeNull()
  })
  it('the same when it saves', async () => {
    now().hold(); server.session.A = 'ben'; now().update(s => { s.unit = 'lb' }); await now().sync()
    expect(now()).toMatchObject({ closing: 'OTHER', user: { id: 'ana' } }); expect(server.asked).toEqual([])
    expect(server.states.ben.unit).toBeUndefined()
  })
  it('the session has ended: any request finds that, a form stays, and nothing else leaves', async () => {
    now().hold(); server.session.A = null
    await expect(coachingApi('/bootstrap')).rejects.toMatchObject({ away: true, status: 401 })
    expect(now()).toMatchObject({ closing: 'ENDED', user: { id: 'ana' } })
    fetch.mockClear(); await expect(api('/api/coach/status')).rejects.toMatchObject({ away: true, status: 401 }); await now().sync(); expect(fetch).not.toHaveBeenCalled()
  })
  // The answer of the server to one request, given later.
  const late = path => { let give; const real = fetch.getMockImplementation(); fetch.mockImplementation((where, options) => (where === path && !give ? new Promise(done => { give = () => done(new Response('{}', { status: 401 })) }) : real(where, options))); return () => give() }
  for (const where of ['in another tab', 'on this page']) it(`"signed out" comes late, and the same person has signed in again ${where}: it is asked again`, async () => {
    now().hold(); const give = late('/api/coach/status'), waiting = api('/api/coach/status'); await settle()
    vi.advanceTimersByTime(9000)
    if (where === 'on this page') now().setUser({ id: 'ana', name: 'Ana' })
    else { disk.set('transforma_person', JSON.stringify({ user: { id: 'ana', name: 'Ana' }, traced: true, at: Date.now() })); tell() }
    give(); await expect(waiting).resolves.toMatchObject({ ok: true })
    expect(now()).toMatchObject({ closing: null, user: { id: 'ana' } }); expect(account().filter(one => one.path === '/api/coach/status')).toHaveLength(1)
  })
  it('the same while the page starts', async () => {
    const give = late('/api/me'), starting = now().boot(); await settle(); vi.advanceTimersByTime(9000)
    disk.set('transforma_person', JSON.stringify({ user: { id: 'ana', name: 'Ana' }, traced: true, at: Date.now() })); tell()
    give(); await starting; expect(now()).toMatchObject({ user: { id: 'ana' }, ready: true })
  })
  it('signing out is not asked again', async () => {
    const give = late('/api/logout'), leaving = now().signOut(); await settle(); await settle(); vi.advanceTimersByTime(9000); now().setUser({ id: 'ana', name: 'Ana' })
    give(); await leaving; expect(server.asked.some(one => one.path === '/api/logout')).toBe(false); expect(server.session.A).toBe('ana')
  })
  it('a save may be refused only because its version is of somebody else: the page goes on', async () => {
    now().update(s => { s.unit = 'lb' }); fetch.mockImplementationOnce(async () => new Response('{"code":"OTHER_ACCOUNT"}', { status: 409 }))
    await now().sync(); await now().sync()
    expect(now()).toMatchObject({ closing: null, synced: true, user: { id: 'ana' } }); expect(server.states.ana.unit).toBe('lb')
  })
  it('signing out somebody who has left does not touch the person of the page', async () => {
    now().hold(); await expect(api('/api/logout', { leaving: 'ben', method: 'POST', body: '{}' })).rejects.toMatchObject({ status: 409 })
    expect(now()).toMatchObject({ closing: null, user: { id: 'ana' } }); expect(server.session.A).toBe('ana')
  })
  it('the browser asks about notifications, and meanwhile somebody else signs in on the page: it is not for them', async () => {
    let allow; const subscribe = vi.fn(async () => ({ toJSON: () => ({ endpoint: 'e' }) }))
    vi.stubGlobal('Notification', { requestPermission: () => new Promise(done => { allow = done }) })
    vi.stubGlobal('navigator', { ...navigator, serviceWorker: { ready: Promise.resolve({ pushManager: { subscribe } }) } })
    Object.assign(window, { PushManager: {}, Notification })
    const { enablePush } = await import('./push.js'), asking = enablePush()
    now().setUser(null); server.session.A = 'ben'; now().setUser({ id: 'ben', name: 'Ben' }); server.asked.length = 0; allow('granted')
    await expect(asking).rejects.toMatchObject({ away: true }); expect(server.asked.some(one => one.path === '/api/push/subscribe')).toBe(false)
  })
  it('what a trainer types is not closed by that', async () => {
    coaching.setState({ trainerOverview: { clients: [] }, trainerWorkspace: { relationship: { id: 'r' } }, ownWorkspace: { relationship: { id: 'o' } } }); now().hold(); server.session.A = null
    await expect(coaching.getState().loadTrainerWorkspace('r')).rejects.toMatchObject({ away: true }); for (const load of ['refreshOwnCoaching', 'loadTrainerOverview', 'loadBootstrap']) await expect(coaching.getState()[load]()).rejects.toMatchObject({ away: true })
    expect(coaching.getState()).toMatchObject({ trainerOverview: { clients: [] }, trainerWorkspace: { relationship: { id: 'r' } }, ownWorkspace: { relationship: { id: 'o' } } })
  })
  it('the session has ended, and another request finds that while the page starts: it still starts', async () => {
    server.session.A = null; expect(now().ready).toBe(false)
    const starting = now().boot(); await coachingApi('/bootstrap').catch(() => {}); await starting
    expect(now()).toMatchObject({ user: null, ready: true })
  })
  it('nobody is signed in: only what is for everybody', async () => {
    await now().signOut(); server.asked.length = 0; fetch.mockClear()
    await expect(api('/api/coach/status')).rejects.toMatchObject({ away: true, status: 401 }); expect(fetch).not.toHaveBeenCalled()
    await api('/api/config'); await api('/api/login/options', { method: 'POST', body: '{}' }).catch(() => {}); await coachingApi('/invitations/preview', { method: 'POST', body: { token: 't' } }).catch(() => {})
    expect(fetch).toHaveBeenCalledTimes(3); expect(fetch.mock.calls.some(([, options]) => options?.headers?.['X-Transforma-Person'])).toBe(false)
  })
  it('signed out without a connection: that later signs out nobody else', async () => {
    server.offline = true; await now().signOut(); expect(now().user).toBeNull()
    server.offline = false; server.session.A = 'ben'; await now().boot()
    expect(server.session.A).toBe('ben'); expect(now().user.id).toBe('ben')
  })
  it('results for a trainer leave only for the person who logged them', async () => {
    const { assignedOutbox, sendResults } = { ...await import('./coaching/outbox.js'), ...await import('./coaching/api.js') }
    assignedOutbox.enqueue('ana', { sessionId: 's1' })
    now().setUser(null); server.session.A = 'ben'; now().setUser({ id: 'ben', name: 'Ben' }); server.asked.length = 0
    await expect(sendResults('ana')).rejects.toMatchObject({ away: true })
    expect(server.asked).toEqual([]); expect(assignedOutbox.pending('ana')).toHaveLength(1)
  })
  it('a kept coaching page of somebody else is not shown', () => {
    disk.set('coaching_v1_eve', JSON.stringify({ relationship: { id: 'r', clientId: 'ben' } })); coaching.getState().bindUser({ id: 'eve' })
    expect(coaching.getState().ownWorkspace).toBeNull(); expect(disk.has('coaching_v1_eve')).toBe(false)
  })
})
