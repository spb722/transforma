// What a person sees of a result that the server refused, and what finishing the next one does.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'

const state = vi.hoisted(() => ({ user: { id: 'client' }, S: null, sheet: null, answer: null }))
const disk = vi.hoisted(() => { const map = new Map(); globalThis.localStorage = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key) }; return map })
vi.mock('../../store/useStore.js', () => { const useStore = pick => pick(useStore.getState()); useStore.getState = () => ({ ...state, isGuest: () => false, update: fn => fn(state.S), sync: async () => {} }); return { useStore } })
vi.mock('../../store/useCoachingStore.js', () => { const useCoachingStore = pick => pick(useCoachingStore.getState()); useCoachingStore.getState = () => ({ ownWorkspace: null, refreshOwnCoaching: async () => {} }); return { useCoachingStore } })
vi.mock('../../store/useUI.js', () => { const ui = { stopRest() {}, stopWork() {}, toast() {}, openSheet: make => { state.sheet = make(() => {}) } }; const useUI = pick => pick(ui); useUI.getState = () => ui; return { useUI } })
vi.mock('../sound.js', async original => ({ ...await original(), beep() {} }))
vi.mock('../request.js', () => ({ request: vi.fn(async () => state.answer) }))
vi.mock('../nav.js', () => ({ nav: vi.fn() }))
import { DEF } from '../state.js'
import { assignedOutbox } from './outbox.js'
import { finishWorkout, workoutDetailSheet, WorkoutRow } from '../../sheets.jsx'
import History from '../../views/History.jsx'

const REFUSED = 'The server did not accept this workout, so your trainer does not have it. It is safe on this device.'
const RETRY = 'Retry sync', html = element => renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)
const workout = (id, name) => ({ id, d: '2026-12-28', start: 0, end: 60000, name, entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true }] }], assignedSessionId: id, assignedSync: 'waiting' })
const waits = (...items) => disk.set('transforma_coaching_outbox_v1_client', JSON.stringify(items))
const refused = (sessionId, status = 422) => ({ sessionId, clientFinishedAt: '2026-12-28T10:00:00Z', attention: { status, code: 'NO', message: 'no' } })
beforeEach(() => { disk.clear(); state.S = { ...structuredClone(DEF), workouts: [workout('s1', 'Push'), workout('s2', 'Pull')] }; state.answer = { ok: true, status: 200, data: { data: {} } } })

describe('a refused result', () => {
  it('has its name and the reason above the history, apart from those that wait', () => {
    waits(refused('s1'), { sessionId: 's2' })
    const top = html(<History />).split('class="list"')[0]
    expect(top).toContain(REFUSED); expect(top).toMatch(/Push · [^<]*28/); expect(top).not.toContain('Pull')
    expect(top).toContain('1 assigned result(s) are waiting'); expect(top).toContain(RETRY)
  })
  it('alone does not wait, and can be sent again only if that may help', () => {
    waits(refused('s1')); expect(html(<History />)).toContain(REFUSED); expect(html(<History />)).not.toMatch(/waiting for a server receipt|Retry sync/)
    waits(refused('s1', 404)); expect(html(<History />)).toContain(RETRY)
  })
  it('is named by its day if the history does not have the workout', () => {
    waits(refused('gone')); expect(html(<History />)).toMatch(/From your trainer · [^<]*28/)
  })
  it('says so in the list and in the workout, until the server has one', () => {
    waits(refused('s1'), { sessionId: 's2' }); const [push, pull] = state.S.workouts
    const detail = w => { workoutDetailSheet(w); return html(state.sheet) }
    expect(html(<WorkoutRow w={push} />)).not.toMatch(/waiting.to.sync/); expect(html(<WorkoutRow w={pull} />)).toMatch(/waiting.to.sync/)
    expect(detail(push)).toContain(REFUSED); expect(detail(push)).not.toMatch(/was sent to your trainer|will send/)
    expect(detail(pull)).not.toContain(REFUSED)
    expect(detail({ ...push, assignedReceivedAt: '2026-12-28T11:00:00Z' })).not.toContain(REFUSED)
  })
  it.each([[200, 'synced'], [422, 'waiting']])('finishing a workout, answer %i: it is %s', async (status, sync) => {
    state.S.workouts = []; waits(refused('s0'))
    state.S.active = { ...workout('s1', 'Push'), unit: 'kg', bw: null, assignedSync: 'started', assignedPrescription: { unit: 'kg', exercises: [] } }
    if (status !== 200) state.answer = { ok: false, status, data: { error: { code: 'NO', message: 'no' } } }
    finishWorkout(); await new Promise(done => setTimeout(done, 20))
    expect(state.S.workouts).toMatchObject([{ id: 's1', assignedSync: sync }])
    expect(assignedOutbox.pending('client').map(item => item.sessionId)).toEqual(status === 200 ? ['s0'] : ['s0', 's1'])
  })
})
