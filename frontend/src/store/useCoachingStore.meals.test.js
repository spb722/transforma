import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCoachingStore } from './useCoachingStore.js'
import { bindPage } from '../lib/request.js'

const nativeFetch = globalThis.fetch, store = () => useCoachingStore.getState()
const answer = (data, status = 200) => new Response(JSON.stringify(status < 400 ? { data } : { error: { code: 'X', message: 'x' } }), { status, headers: { 'Content-Type': 'application/json' } })
const KEY = 'transforma_meal_taps_v1_asha', DAY = '2026-12-29'
let disk, server, sent, full

// A server that keeps the later tap of each meal, as the real one does.
function online() {
  globalThis.fetch = vi.fn(async (url, { body } = {}) => {
    if (url.includes('/meal-marks')) {
      const { relationshipId, date, mealId, ...tap } = JSON.parse(body); sent.push({ relationshipId, date, mealId, ...tap })
      if (server.refuses) return answer(null, server.refuses)
      const before = server.marks.find(mark => mark.mealId === mealId)
      if (!before || before.at < tap.at) server.marks = [...server.marks.filter(mark => mark !== before), { date, mealId, ...tap }]
      const now = server.marks.find(mark => mark.mealId === mealId)
      return answer({ mark: now.kind ? now : null })
    }
    if (url.includes('/meal-reminder')) return answer({ reminder: JSON.parse(body).on })
    if (url.includes('/bootstrap')) return answer({ relationships: [{ id: 'rel', status: 'active' }] })
    return url.includes('/sessions') ? answer({ items: [] }) : answer(space())
  })
}
const offline = () => { globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch') }) }
const space = () => ({ relationship: { id: 'rel', status: 'active', timeZone: 'UTC' }, meals: { marks: server.marks.filter(mark => mark.kind), days: [], reminder: false } })
const marks = () => store().ownWorkspace.meals.marks.map(mark => `${mark.mealId} ${mark.kind}`)
const kept = () => JSON.parse(disk.get(KEY) || '{}')
const tap = (kind, mealId = 'dinner', more) => store().tapMeal('rel', { date: DAY, mealId, kind, ...more })
const soon = () => vi.advanceTimersByTimeAsync(1000)

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date(`${DAY}T20:00:00Z`))
  full = false; disk = new Map(); server = { marks: [], refuses: 0 }; sent = []
  globalThis.localStorage = { getItem: key => disk.get(key) ?? null, setItem: (key, value) => { if (full && value.length > (disk.get(key) || '').length) throw new Error('full'); disk.set(key, value) }, removeItem: key => disk.delete(key) }
  bindPage({ whose: () => ({ id: store().userId }), lost: () => {} })
  online(); store().bindUser(null); store().bindUser({ id: 'asha' })
  useCoachingStore.setState({ ownWorkspace: space(), ownViewedWorkspace: space() })
})
afterEach(() => { store().bindUser(null); vi.useRealTimers(); delete globalThis.localStorage; globalThis.fetch = nativeFetch })

describe('meals that are marked', () => {
  it('go to the server at once, and nothing stays behind', async () => {
    await tap('ate')
    expect(sent).toEqual([{ relationshipId: 'rel', date: DAY, mealId: 'dinner', kind: 'ate', note: '', items: [], at: `${DAY}T20:00:00.000Z` }])
    expect(marks()).toEqual(['dinner ate']); expect(store().ownViewedWorkspace.meals.marks).toHaveLength(1)
    expect(kept()).toEqual({}); expect(store().mealTrouble).toBeNull()
  })
  it('stay on the device without internet, also when the page is closed, and are sent later with the time of the tap', async () => {
    offline(); await tap('skip'); await soon(); await tap('ate', 'lunch')
    expect(store().mealTrouble).toBe('offline'); expect(kept().rel).toHaveLength(2)
    store().bindUser(null); expect(store().mealTaps).toEqual({})
    online(); store().bindUser({ id: 'asha' }); expect(store().mealTaps.rel).toHaveLength(2)
    await soon()
    expect(sent.map(({ mealId, at }) => [mealId, at])).toEqual([['dinner', `${DAY}T20:00:00.000Z`], ['lunch', `${DAY}T20:00:01.000Z`]])
    expect(kept()).toEqual({}); expect(store().mealTrouble).toBeNull()
  })
  it('belong to one person: somebody else on this device neither sees nor sends them', async () => {
    offline(); await tap('skip'); online()
    store().bindUser(null); store().bindUser({ id: 'ben' }); await soon()
    expect(store().mealTaps).toEqual({}); expect(sent).toEqual([]); expect(kept().rel).toHaveLength(1)
  })
  it('of two devices the later tap counts, also the one that takes a mark away', async () => {
    offline(); await tap('ate'); online()
    server.marks = [{ date: DAY, mealId: 'dinner', kind: null, note: '', items: [], at: `${DAY}T20:00:05.000Z` }]
    await store().refreshOwnCoaching(); await soon()
    expect(marks()).toEqual([]); expect(kept()).toEqual({})
  })
  it('a tap after a mark from a device with a fast clock still counts as the later one', async () => {
    server.marks = [{ date: DAY, mealId: 'dinner', kind: 'ate', note: '', items: [], at: `${DAY}T20:03:00.000Z` }]
    useCoachingStore.setState({ ownWorkspace: space(), ownViewedWorkspace: null })
    await tap('skip'); expect(marks()).toEqual(['dinner skip'])
    await tap(null); expect(marks()).toEqual([])
  })
  it('a tap that is replaced while it is being sent is not lost', async () => {
    const real = globalThis.fetch; let go
    globalThis.fetch = vi.fn((...all) => new Promise(done => { go = () => done(real(...all)) }))
    const first = tap('ate'); await vi.advanceTimersByTimeAsync(5); tap('skip')
    globalThis.fetch = real; go(); await first
    expect(sent.map(({ kind }) => kind)).toEqual(['ate', 'skip']); expect(marks()).toEqual(['dinner skip']); expect(kept()).toEqual({})
  })
  it('an answer that was on its way meanwhile does not bring the old mark back', async () => {
    const real = globalThis.fetch, old = space(); let go
    globalThis.fetch = vi.fn((url, options) => url.includes('/workspace') ? new Promise(done => { go = () => done(answer(old)) }) : real(url, options))
    const loading = store().loadOwnWorkspace('rel'); await vi.advanceTimersByTimeAsync(5); await tap('ate')
    go(); await loading
    expect(marks()).toEqual(['dinner ate']); expect(store().ownViewedWorkspace.meals.marks).toHaveLength(1)
  })
  it.each([400, 404, 409, 422])('what is refused for good (%i) goes away, and the page can say so', async status => {
    server.refuses = status; await tap('ate')
    expect(kept()).toEqual({}); expect(store().mealTrouble).toBe('refused'); expect(marks()).toEqual([])
    server.refuses = 0; await tap('ate'); expect(store().mealTrouble).toBeNull()
  })
  it.each([500, 503, 429, 403])('any other failure (%i) keeps it, and the others are still tried', async status => {
    server.refuses = status; await tap('ate'); await tap('ate', 'lunch')
    expect(kept().rel).toHaveLength(2); expect(store().mealTrouble).toBe('waiting'); expect(new Set(sent.map(({ mealId }) => mealId)).size).toBe(2)
  })
  it('with full storage they are sent all the same', async () => {
    full = true; await tap('ate')
    expect(marks()).toEqual(['dinner ate']); expect(store().mealTaps).toEqual({}); expect(store().mealTrouble).toBeNull()
  })
  it('what can neither be stored nor sent goes away, and the page says so; what was stored before stays', async () => {
    offline(); await tap('ate', 'lunch'); full = true; await soon(); await tap('ate')
    expect(store().mealTrouble).toBe('refused'); expect(store().mealTaps.rel.map(({ mealId }) => mealId)).toEqual(['lunch'])
    online(); await store().sendMeals(); expect(sent.map(({ mealId }) => mealId)).toEqual(['lunch']); expect(store().mealTaps).toEqual({})
  })
  it('a tap that is older than an Undo on another device is not saved, and the page says so', async () => {
    server.marks = [{ date: DAY, mealId: 'dinner', kind: null, note: '', items: [], at: `${DAY}T20:03:00.000Z` }]
    await tap('ate'); expect(marks()).toEqual([]); expect(store().mealTrouble).toBe('refused')
    server.marks = [{ date: DAY, mealId: 'lunch', kind: null, note: '', items: [], at: `${DAY}T20:03:00.000Z` }]
    await tap(null, 'lunch'); expect(store().mealTrouble).toBeNull()
  })
  it('nothing is said to wait after another tab has sent it, but a refusal stays', async () => {
    offline(); await tap('ate'); expect(store().mealTrouble).toBe('offline')
    disk.delete(KEY); online(); await store().refreshOwnCoaching(); await soon(); expect(store().mealTrouble).toBeNull()
    server.refuses = 422; await tap('ate'); await store().refreshOwnCoaching(); await soon(); expect(store().mealTrouble).toBe('refused')
  })
  it('a request without an answer ends after a while, and its tap waits like any other', async () => {
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { const end = new AbortController(); setTimeout(() => end.abort(new DOMException('', 'TimeoutError')), ms); return end.signal })
    globalThis.fetch = vi.fn((_, { signal } = {}) => new Promise((_, fail) => signal?.addEventListener('abort', () => fail(signal.reason))))
    const first = tap('ate'); tap('skip', 'lunch'); await vi.advanceTimersByTimeAsync(20_000); await first
    expect(store().mealTrouble).toBe('waiting'); expect(kept().rel).toHaveLength(2)
    online(); await store().sendMeals(); expect(marks().sort()).toEqual(['dinner ate', 'lunch skip']); expect(kept()).toEqual({})
    AbortSignal.timeout.mockRestore()
  })
})

it('the reminder is what the server says', async () => {
  await store().setMealReminder('rel', true)
  expect(store().ownWorkspace.meals.reminder).toBe(true); expect(store().ownViewedWorkspace.meals.reminder).toBe(true)
  offline(); await expect(store().setMealReminder('rel', false)).rejects.toThrow(); expect(store().ownWorkspace.meals.reminder).toBe(true)
})
