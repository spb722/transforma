// Copied from transforma_native 9b0359d with records.js, state.js and units.js. Replace all four together.
import { describe, expect, it } from 'vitest'
import { parseWorkoutCSV, mergeImport } from './import-csv.js'
import { addGuestWork, markEdits, mergeStates as merge, sameOnServer, unsentRecords, withoutRev } from './merge-states.js'
import { DEF, clean, clone, withDefaults } from './state.js'
import { changeDays, startProgram, startToday, stopProgram } from './ready-plans.js'
import ready from './ready-plans.json'
import { convertState } from './units.js'
import { saveWorkout } from './workout-edit.js'

const workout = (id, w = 60, over = {}) => ({ id, d: '2026-12-20', start: 1000, end: 2000, name: 'Push', routineId: null, bw: null, prs: [], vol: w * 8,
  entries: [{ id: '0025', topW: null, target: { sets: 1, reps: 8, weight: w }, sets: [{ w, r: 8, done: true }] }], ...over })
const plan = id => ({ id, name: id, ex: [] })
const S = (over = {}) => withDefaults({ _ts: 100, ...over })
const mergeStates = (...sides) => merge(...sides).state
const ids = list => list.map(item => item.id)
// Without the edit time and the record marks, which have tests of their own.
const withoutTime = ({ edited, prs, ...item }) => item
const weightOf = (state, id) => state.workouts.find(w => w.id === id)?.entries[0].sets[0].w

/* Every list behaves the same way, so one table covers all of them. `one` and `edited` are two
   versions of the same record, `other` a different record. The two numbers are when each side
   edited it. The last column says whether the version that lost is handed back. */
const LISTS = [
  { list: 'workouts', one: workout('a'), edited: workout('a', 65), edited2: workout('a', 70), other: workout('b') },
  { list: 'routines', one: { id: 'a', name: 'Push', ex: [] }, edited: { id: 'a', name: 'Push 2', ex: [] }, edited2: { id: 'a', name: 'Push 3', ex: [] }, other: { id: 'b', name: 'Pull', ex: [] } },
  { list: 'customEx', one: { id: 'a', n: 'Rope' }, edited: { id: 'a', n: 'Rope 2' }, edited2: { id: 'a', n: 'Rope 3' }, other: { id: 'b', n: 'Bar' } },
  { list: 'bodyweight', one: { d: '2026-12-01', w: 80 }, edited: { d: '2026-12-01', w: 81 }, edited2: { d: '2026-12-01', w: 82 }, other: { d: '2026-12-02', w: 79 } }
]
describe.each(LISTS)('$list, three ways', ({ list, one, edited, edited2, other }) => {
  const cases = [
    ['nobody changed it', [one], [one], [one], [one]],
    ['the phone added one', [one], [one, other], [one], [one, other]],
    ['the server added one', [one], [one], [one, other], [one, other]],
    ['each side added a different one', [], [one], [other], [one, other]],
    ['only the phone changed it', [one], [edited], [one], [edited]],
    ['only the server changed it', [one], [one], [edited], [edited]],
    ['both changed it, phone later', [one], [edited], [edited2], [edited], 200, 100],
    ['both changed it, server later', [one], [edited], [edited2], [edited2], 100, 200],
    ['both made the same change', [one], [edited], [edited], [edited]],
    ['the phone deleted an unchanged one', [one, other], [other], [one, other], [other]],
    ['the server deleted an unchanged one', [one, other], [one, other], [other], [other]],
    ['the phone deleted it, the server changed it', [one], [], [edited], [edited], 200, 100],
    ['the server deleted it, the phone changed it', [one], [edited], [], [edited], 100, 200],
    ['both deleted it', [one], [], [], []],
    ['no base: records from both sides stay', null, [one], [other], [one, other]],
    ['no base: missing on the server is not a deletion', null, [one, other], [one], [one, other]],
    ['no base: missing on the phone is not a deletion', null, [one], [one, other], [one, other]],
    ['no base: two versions, phone later', null, [edited], [edited2], [edited], 200, 100],
    ['no base: two versions, server later', null, [edited], [edited2], [edited2], 100, 200]
  ]
  it.each(cases)('%s', (_, base, local, remote, expected, lt = 0, rt = 0) => {
    const at = (items, t) => (t ? items.map(item => ({ ...item, edited: t })) : items)
    // The profile's own time says the opposite each time: it must not decide about records.
    const { state, clashes } = merge(base && S({ [list]: base }), S({ [list]: at(local, lt), _ts: rt }), S({ [list]: at(remote, rt), _ts: lt }))
    const got = state[list].map(withoutTime), want = expected.map(withoutTime)
    expect(got).toHaveLength(want.length)
    expect(got).toEqual(base ? want : expect.arrayContaining(want))
    const lost = lt && local.length && remote.length ? (lt > rt ? remote : local) : []
    expect(clashes.map(c => [c.list, withoutTime(c.other), withoutTime(c.kept)])).toEqual(lost.map(item => [list, item, expected[0]].map(x => (x.id || x.d ? withoutTime(x) : x))))
  })
})

describe('keyed maps, three ways', () => {
  const maps = [
    { key: 'week', a: 'push', b: 'pull', c: 'legs', k: '1', k2: '3' },
    { key: 'dayPlan', a: 'push', b: 'rest', c: 'legs', k: '2026-12-20', k2: '2026-12-21' },
    { key: 'exWeights', a: { w: 60, d: '2026-12-01' }, b: { w: 65, d: '2026-12-10' }, c: { w: 70, d: '2026-12-10' }, k: '0025', k2: '0043' }
  ]
  describe.each(maps)('$key', ({ key, a, b, c, k, k2 }) => {
    it.each([
      ['a change on each side, different keys', { [k]: a, [k2]: a }, { [k]: b, [k2]: a }, { [k]: a, [k2]: c }, { [k]: b, [k2]: c }],
      ['added on each side', {}, { [k]: a }, { [k2]: b }, { [k]: a, [k2]: b }],
      ['cleared on the phone', { [k]: a }, {}, { [k]: a }, {}],
      ['cleared on the server', { [k]: a }, { [k]: a }, {}, {}],
      ['cleared on the phone, changed on the server', { [k]: a }, {}, { [k]: b }, { [k]: b }],
      ['cleared on the server, changed on the phone', { [k]: a }, { [k]: b }, {}, { [k]: b }],
      ['changed on both, phone later', { [k]: a }, { [k]: b }, { [k]: c }, { [k]: b }, 200, 100],
      ['changed on both, server later', { [k]: a }, { [k]: b }, { [k]: c }, { [k]: c }, 100, 200],
      ['no base', null, { [k]: a }, { [k2]: b }, { [k]: a, [k2]: b }]
    ])('%s', (_, base, local, remote, expected, lt = 100, rt = 100) => {
      const routines = [plan('push'), plan('pull'), plan('legs')]
      const { state, clashes } = merge(base && S({ routines, [key]: base }), S({ routines, [key]: local, _ts: lt }), S({ routines, [key]: remote, _ts: rt }))
      expect(state[key]).toEqual(expected)
      const loser = lt !== rt && key !== 'exWeights' ? [{ list: key, id: k, kept: expected[k], other: lt > rt ? c : b }] : []
      expect(clashes).toEqual(loser)
    })
  })
  it('keeps the most recent working weight, whichever side was edited last', () => {
    const got = mergeStates(S(), S({ exWeights: { x: { w: 60, d: '2026-12-20' } }, _ts: 100 }), S({ exWeights: { x: { w: 80, d: '2026-12-01' } }, _ts: 900 }))
    expect(got.exWeights.x).toEqual({ w: 60, d: '2026-12-20' })
  })
})

describe('body weight on the same day', () => {
  it('keeps the later weigh-in, going by the time it was logged', () => {
    const phone = { d: '2026-12-20', w: 80, t: 5000 }, web = { d: '2026-12-20', w: 81, t: 4000 }
    expect(mergeStates(S(), S({ bodyweight: [phone], _ts: 1 }), S({ bodyweight: [web], _ts: 9 })).bodyweight).toEqual([phone])
    expect(mergeStates(S(), S({ bodyweight: [web], _ts: 9 }), S({ bodyweight: [phone], _ts: 1 })).bodyweight).toEqual([phone])
  })
  it('stays in date order', () => {
    const got = mergeStates(S(), S({ bodyweight: [{ d: '2026-12-03', w: 80 }] }), S({ bodyweight: [{ d: '2026-12-01', w: 81 }, { d: '2026-12-05', w: 79 }] }))
    expect(got.bodyweight.map(b => b.d)).toEqual(['2026-12-01', '2026-12-03', '2026-12-05'])
  })
  it('does not drop two entries an import left on one day', () => {
    const twice = [{ d: '2026-12-01', w: 80 }, { d: '2026-12-01', w: 80.5 }]
    expect(mergeStates(null, S({ bodyweight: twice }), S({ bodyweight: twice })).bodyweight).toEqual(twice)
  })
})

describe('settings', () => {
  it('takes each setting from the side that changed it', () => {
    const got = mergeStates(S(), S({ theme: 'light', _ts: 1 }), S({ restSec: 120, _ts: 9 }))
    expect(got).toMatchObject({ theme: 'light', restSec: 120, accent: 'lime' })
  })
  it('without a base, the profile edited last decides, and an empty value gives way', () => {
    expect(mergeStates(null, S({ theme: 'light', _ts: 9 }), S({ _ts: 1 })).theme).toBe('light')
    expect(mergeStates(null, S({ _ts: undefined }), S({ theme: 'light', lang: 'de', _ts: 1 }))).toMatchObject({ theme: 'light', lang: 'de' })
    expect(mergeStates(null, S({ targetW: null, coach: null, _ts: 9 }), S({ targetW: 75, coach: { cadence: 'off' }, _ts: 1 }))).toMatchObject({ targetW: 75, coach: { cadence: 'off' } })
  })
  it('a setting put back to its default is a change like any other', () => {
    expect(mergeStates(S({ theme: 'light', restSec: 120 }), S({ _ts: 1 }), S({ theme: 'light', restSec: 120, _ts: 9 }))).toMatchObject({ theme: 'dark', restSec: 90 })
  })
  it('merges the parts of the reminder', () => {
    const got = mergeStates(S(), S({ reminder: { on: true, time: '08:00', tz: null } }), S({ reminder: { on: false, time: '07:00', tz: null } }))
    expect(got.reminder).toEqual({ on: true, time: '07:00', tz: null })
  })
  it('keeps a key only one side knows about', () => {
    const { coach, ...older } = S()
    expect(mergeStates(S({ coach: { cadence: 'off' } }), S({ coach: { cadence: 'off' } }), older).coach).toEqual({ cadence: 'off' })
    expect(mergeStates(S(), S(), S({ coachSeen: { plan: 'r1' } })).coachSeen).toEqual({ plan: 'r1' })
  })
})

describe('the workout in progress', () => {
  it('is the phone’s own and never comes from the server', () => {
    expect(mergeStates(S(), S({ active: { id: 'now' } }), S({ active: { id: 'other' } })).active).toEqual({ id: 'now' })
    expect(mergeStates(S(), S(), S({ active: { id: 'other' } })).active).toBeNull()
  })
})

describe('workouts in history', () => {
  it('stay in date order, so "last time" is really the last time', () => {
    const got = mergeStates(S(), S({ workouts: [workout('new', 60, { d: '2026-12-22' })] }), S({ workouts: [workout('old', 60, { d: '2026-12-10' }), workout('mid', 60, { d: '2026-12-15' })] }))
    expect(ids(got.workouts)).toEqual(['old', 'mid', 'new'])
  })
  it('an assigned workout the server has received beats the copy waiting on the phone', () => {
    const waiting = workout('s1', 60, { assignedSessionId: 's1', assignedSync: 'waiting' })
    const received = { ...workout('s1', 60), assignedSessionId: 's1', assignedSync: 'synced', assignedReceivedAt: '2026-12-20T10:00:00Z' }
    expect(mergeStates(S(), S({ workouts: [waiting], _ts: 900 }), S({ workouts: [received], _ts: 1 })).workouts).toEqual([received])
  })
  it('keeps the order somebody gave their routines', () => {
    const r = id => ({ id, name: id, ex: [] })
    expect(ids(mergeStates(S({ routines: [r('a'), r('b')] }), S({ routines: [r('b'), r('a')] }), S({ routines: [r('a'), r('b'), r('c')] })).routines)).toEqual(['b', 'a', 'c'])
    expect(ids(mergeStates(S({ routines: [r('a'), r('b')] }), S({ routines: [r('a'), r('b'), r('c')] }), S({ routines: [r('b'), r('a')] })).routines)).toEqual(['b', 'a', 'c'])
  })
})

describe('switching between kg and lb on one side', () => {
  const both = S({ workouts: [workout('old', 60)], bodyweight: [{ d: '2026-12-01', w: 80 }], exWeights: { '0025': { w: 60, d: '2026-12-01' } } })
  it('puts a workout logged in kg elsewhere into lb, instead of reading 100 kg as 100 lb', () => {
    const phone = clone(both); convertState(phone, 'lb'); phone._ts = 200
    const web = clone(both); web.workouts.push(workout('web', 100)); web._ts = 300
    const got = mergeStates(both, phone, web)
    expect(got.unit).toBe('lb')
    expect(weightOf(got, 'web')).toBeCloseTo(220.46, 1)
    expect(withoutTime(got.workouts.find(w => w.id === 'old'))).toEqual(withoutTime(phone.workouts[0]))
    expect(got.bodyweight).toEqual(phone.bodyweight)
  })
  it('works the other way round too, including the workout in progress', () => {
    const web = clone(both); convertState(web, 'lb'); web._ts = 200
    const phone = clone(both); phone.workouts.push(workout('phone', 100)); phone._ts = 300
    phone.active = { id: 'now', bw: 80, entries: [{ id: '0025', target: { weight: 50 }, sets: [{ w: 50, r: 5, done: true }] }] }
    const got = mergeStates(both, phone, web)
    expect(got.unit).toBe('lb')
    expect(weightOf(got, 'phone')).toBeCloseTo(220.46, 1)
    expect(got.active.entries[0].sets[0].w).toBeCloseTo(110.23, 1)
    expect(phone.active.entries[0].sets[0].w).toBe(50)   // the copies handed in are left alone
  })
})

describe('the shape that comes out', () => {
  it('leaves its inputs untouched and settles: merging again changes nothing', () => {
    const base = S({ workouts: [workout('a')] }), local = S({ workouts: [workout('a', 65), workout('b')], _ts: 5 }), remote = S({ workouts: [workout('a'), workout('c')], theme: 'light', _ts: 9 })
    const before = clone([base, local, remote])
    const got = mergeStates(base, local, remote)
    expect([base, local, remote]).toEqual(before)
    expect(mergeStates(remote, got, got)).toEqual(got)
    expect(mergeStates(remote, got, remote)).toEqual(got)
    expect(got._ts).toBe(9)
  })
  it('is the phone’s copy when the server has none, even after an earlier sync', () => {
    const local = S({ workouts: [workout('a')] })
    expect(mergeStates(local, local, null)).toEqual(local)
  })
  it('compares with the server without minding the order of workouts, the workout in progress or the server’s number', () => {
    const a = S({ workouts: [workout('a'), workout('b')], active: { id: 'x' }, _ts: 1 }), b = S({ workouts: [workout('b'), workout('a')], _ts: 2, _rev: 7 })
    expect(sameOnServer(a, b)).toBe(true)
    expect(sameOnServer(a, S({ workouts: [workout('a')] }))).toBe(false)
  })
})

/* The cases below come from a review of the first version. Each is a short story with the exact
   numbers that must come out. */
const bench = (id, d, w, prs = [], over = {}) => workout(id, w, { d, prs, start: Date.parse(d + 'T10:00:00Z'), end: Date.parse(d + 'T11:00:00Z'),
  entries: [{ id: '0025', topW: w, target: null, sets: [{ w, r: 8, done: true }] }], ...over })
// An edit as the app makes it: the change, then the time on what changed.
const edit = (state, at, change) => {
  const next = clone(state)
  change(next)
  return { ...markEdits(state, next, at), _ts: at }
}
const correct = (id, w) => s => {
  const item = clone(s.workouts.find(x => x.id === id))
  item.entries[0].sets[0].w = w
  saveWorkout(s, item)
}
const remove = id => s => { s.workouts = s.workouts.filter(w => w.id !== id) }
const marks = state => Object.fromEntries(state.workouts.map(w => [w.id, w.prs]))

describe('what is worked out from the history', () => {
  const base = S({ workouts: [bench('x', '2026-12-01', 50, ['0025']), bench('y', '2026-12-02', 60, ['0025'])], exWeights: { '0025': { w: 60, d: '2026-12-02' } } })
  const phone = edit(base, 20, correct('x', 65)), web = edit(base, 10, correct('y', 70))

  it('two corrections to two workouts both stay, although one also moved the other’s record mark', () => {
    expect(marks(phone)).toEqual({ x: ['0025'], y: [] })                 // the trap: y differs, but nobody edited it
    for (const [local, remote] of [[phone, web], [web, phone]]) {
      const { state, clashes } = merge(base, local, remote)
      expect([weightOf(state, 'x'), weightOf(state, 'y')]).toEqual([65, 70])
      expect(state.workouts.map(w => w.vol)).toEqual([520, 560])
      expect(marks(state)).toEqual({ x: ['0025'], y: ['0025'] })
      expect(state.exWeights['0025']).toEqual({ w: 70, d: '2026-12-02' })
      expect(clashes).toEqual([])
    }
  })
  it('a moved record mark does not bring back a deleted workout', () => {
    const { state, clashes } = merge(base, phone, edit(base, 10, remove('y')))
    expect(ids(state.workouts)).toEqual(['x'])
    expect(weightOf(state, 'x')).toBe(65)
    expect(state.exWeights['0025']).toEqual({ w: 65, d: '2026-12-01' })
    expect(clashes).toEqual([])
  })
  it('counts records again when both sides logged the same exercise', () => {
    const a = edit(base, 20, s => { s.workouts.push(bench('a', '2026-12-03', 80, ['0025'])); s.exWeights['0025'] = { w: 80, d: '2026-12-03' } })
    const b = edit(base, 10, s => { s.workouts.push(bench('b', '2026-12-04', 75, ['0025'])); s.exWeights['0025'] = { w: 75, d: '2026-12-04' } })
    const { state } = merge(base, a, b)
    expect(marks(state)).toEqual({ x: ['0025'], y: ['0025'], a: ['0025'], b: [] })
    expect(state.exWeights['0025']).toEqual({ w: 80, d: '2026-12-03' })
  })
  it('takes the marks of the only side that touched the exercise as they are', () => {
    const imported = S({ workouts: [bench('i', '2026-11-01', 90)] })      // an import carries no marks
    const { state } = merge(imported, edit(imported, 9, s => { s.workouts.push(workout('squat', 100, { entries: [{ id: '0043', sets: [{ w: 100, r: 5, done: true }] }], prs: ['0043'] })) }), imported)
    expect(marks(state)).toEqual({ i: [], squat: ['0043'] })
  })
  it('keeps a starting weight set by hand above everything in the history', () => {
    const a = edit(base, 20, correct('x', 65)), b = edit(base, 10, s => { correct('y', 61)(s); s.exWeights['0025'] = { w: 85, d: '2026-12-05' } })
    expect(merge(base, a, b).state.exWeights['0025']).toEqual({ w: 85, d: '2026-12-05' })
  })
})

describe('starting weights after a correction or a deletion', () => {
  const at = (w, d) => ({ '0025': { w, d } })
  it('follow the workout that stayed, not the one that lost', () => {
    const base = S({ workouts: [bench('w', '2026-12-01', 60, ['0025'])], exWeights: at(60, '2026-12-01') })
    const phone = edit(edit(base, 10, correct('w', 100)), 30, s => { s.theme = 'light' }), web = edit(base, 20, correct('w', 50))
    for (const [local, remote] of [[phone, web], [web, phone]]) {
      const { state, clashes } = merge(base, local, remote)
      expect([weightOf(state, 'w'), state.exWeights]).toEqual([50, at(50, '2026-12-01')])
      expect(clashes.map(c => c.other.entries[0].sets[0].w)).toEqual([100])
    }
  })
  const two = S({ workouts: [bench('a', '2026-12-01', 50, ['0025']), bench('b', '2026-12-02', 80, ['0025'])], exWeights: at(80, '2026-12-02') })
  it('do not keep the weight of a deleted workout', () => {
    for (const phone of [edit(two, 20, correct('a', 55)), two]) {
      const web = edit(two, 10, remove('b')), best = phone === two ? 50 : 55
      for (const [local, remote] of [[phone, web], [web, phone]]) {
        const { state, clashes } = merge(two, local, remote)
        expect(state.workouts.map(w => [w.id, w.entries[0].sets[0].w, w.prs])).toEqual([['a', best, ['0025']]])
        expect([state.exWeights, clashes]).toEqual([at(best, '2026-12-01'), []])
      }
    }
  })
  it('keep what somebody set by hand, also when the other side’s own weight is newer', () => {
    const phone = edit(two, 10, s => { s.exWeights = at(85, '2026-12-05') })
    const web = edit(two, 20, s => { s.workouts.push(bench('c', '2026-12-06', 82, ['0025'])); s.exWeights = at(82, '2026-12-06') })
    expect(merge(two, phone, web).state.exWeights).toEqual(at(85, '2026-12-05'))
    expect(merge(two, phone, edit(two, 20, correct('b', 90))).state.exWeights).toEqual(at(90, '2026-12-02'))
  })
  it('and record marks are the same whichever side they are counted on, also for two workouts at one time', () => {
    const base = S({ workouts: [workout('m', 50)] })
    const a = { ...clone(base), workouts: [workout('m', 50), workout('z', 60)] }, b = { ...clone(base), workouts: [workout('m', 50), workout('b', 70)] }
    expect(mergeStates(base, a, b)).toEqual(mergeStates(base, b, a))
  })
  it('do not come from a trainer’s workout', () => {
    const web = edit(two, 20, s => { s.workouts.push(bench('s', '2026-12-03', 100, undefined, { assignedSessionId: 's', assignedSync: 'synced', assignedPrescription: { unit: 'kg' } })) })
    const { state } = merge(two, two, web)
    expect([state.exWeights, state.workouts.map(w => w.id)]).toEqual([at(80, '2026-12-02'), ['a', 'b', 's']])
  })
})

describe('both sides changed the same workout', () => {
  const base = S({ workouts: [bench('w', '2026-12-01', 60)] })
  const early = edit(base, 10, correct('w', 65)), late = edit(base, 20, correct('w', 70))
  it('keeps the later edit of that workout, not of the profile, and hands the other back', () => {
    const themed = edit(early, 30, s => { s.theme = 'light' })
    for (const [local, remote] of [[themed, late], [late, themed]]) {
      const { state, clashes } = merge(base, local, remote)
      expect(weightOf(state, 'w')).toBe(70)
      expect(state.theme).toBe('light')
      expect(clashes).toHaveLength(1)
      expect(clashes[0]).toMatchObject({ list: 'workouts', id: 'w', kept: { edited: 20 }, other: { edited: 10 } })
      expect(clashes[0].other.entries[0].sets).toEqual([{ w: 65, r: 8, done: true }])
    }
  })
  it('hands the loser back when a wrong clock picks the wrong one', () => {
    const fast = edit(base, 10 + 3600_000, correct('w', 65))
    const { state, clashes } = merge(base, fast, late)
    expect([weightOf(state, 'w'), clashes[0].other.entries[0].sets[0].w]).toEqual([65, 70])
  })
  it('does not trust a time that an older website handed on unchanged', () => {
    const before = edit(S(), 50, s => { s.workouts.push(bench('w', '2026-12-01', 60)) })
    const website = clone(before); correct('w', 72)(website)            // still says 50
    const { state, clashes } = merge(before, website, edit(before, 60, correct('w', 65)))
    expect([weightOf(state, 'w'), clashes[0].other.entries[0].sets[0].w]).toEqual([65, 72])
  })
  it('keeps the server’s copy when neither has a time, and still hands the other back', () => {
    const change = w => { const s = clone(base); correct('w', w)(s); return s }
    const { state, clashes } = merge(base, change(65), change(70))
    expect([weightOf(state, 'w'), clashes[0].other.entries[0].sets[0].w]).toEqual([70, 65])
  })
})

it('the same change made twice keeps the later time, so an edit in between does not win later', () => {
  const base = S({ workouts: [bench('w', '2026-12-01', 60)] })
  const a = edit(base, 10, correct('w', 65)), b = edit(base, 20, correct('w', 70)), c = edit(base, 30, correct('w', 65))
  const first = mergeStates(base, c, base), second = mergeStates(base, a, first)
  expect(second.workouts[0].edited).toBe(30)
  const { state, clashes } = merge(base, b, second)
  expect([weightOf(state, 'w'), clashes[0].other.entries[0].sets[0].w]).toEqual([65, 70])
})

describe('two different records with one ID', () => {
  it('both stay and the second gets an ID of its own, wherever they come from', () => {
    const twice = S({ workouts: [bench('i', '2026-01-12', 60), bench('i', '2026-01-13', 75)], routines: [plan('r'), { ...plan('r'), name: 'other' }] })
    for (const sides of [[null, twice, S()], [null, S(), twice], [twice, twice, twice], [null, twice, twice]]) {
      const { state, clashes } = merge(...sides)
      expect(state.workouts.map(w => [w.id, w.d, w.entries[0].sets[0].w])).toEqual([['i', '2026-01-12', 60], ['i#2', '2026-01-13', 75]])
      expect(ids(state.routines)).toEqual(['r', 'r#2'])
      expect(clashes).toEqual([])
      expect(edit(state, 9, s => { correct('i', 61)(s) }).workouts).toHaveLength(2)
    }
  })
  it('the very same record twice is one', () => {
    expect(mergeStates(null, S({ workouts: [bench('i', '2026-01-12', 60), bench('i', '2026-01-12', 60)] }), S()).workouts).toHaveLength(1)
  })
})

describe('the week and settings somebody would miss', () => {
  const [A, B, C] = ['A', 'B', 'C'].map(plan)
  it('a routine deleted here but still planned there stays', () => {
    const base = S({ routines: [A, B], week: { 1: 'A', 2: 'B' } })
    const phone = edit(base, 10, s => { s.routines = [A]; delete s.week[2] }), web = edit(base, 20, s => { s.week = { 1: 'B', 2: 'A' } })
    for (const [local, remote] of [[phone, web], [web, phone]]) {
      const got = mergeStates(base, local, remote)
      expect(got.week).toEqual({ 1: 'B', 2: 'A' })
      expect(ids(got.routines)).toEqual(['A', 'B'])
    }
    expect(mergeStates(base, phone, base)).toMatchObject({ routines: [A], week: { 1: 'A' } })
  })
  it('never points to a routine nobody has', () => {
    expect(mergeStates(S(), S(), S({ routines: [A], week: { 1: 'A', 2: 'gone' } })).week).toEqual({ 1: 'A' })
  })
  it('two choices for one day: the later profile wins and the other is handed back', () => {
    const base = S({ routines: [A, B, C], week: { 1: 'A' } })
    const phone = edit(edit(base, 10, s => { s.week[1] = 'B' }), 30, s => { s.theme = 'light' }), web = edit(base, 20, s => { s.week[1] = 'C' })
    const { state, clashes } = merge(base, phone, web)
    expect([state.week, clashes]).toEqual([{ 1: 'B' }, [{ list: 'week', id: '1', kept: 'B', other: 'C' }]])
  })
  it('two phones in two time zones is nothing to ask about', () => {
    const zone = (tz, _ts) => S({ reminder: { on: true, time: '08:00', tz }, _ts })
    const { state, clashes } = merge(zone('UTC', 1), zone('Asia/Kolkata', 9), zone('Europe/Paris', 5))
    expect([state.reminder.tz, clashes]).toEqual(['Asia/Kolkata', []])
  })
  it('the same for a setting that matters, not for the looks', () => {
    const change = (at, over) => edit(S(), at, s => { Object.assign(s, over); s.reminder.time = over.time; delete s.time })
    const { state, clashes } = merge(S(), change(10, { targetW: 75, theme: 'light', time: '07:00' }), change(20, { targetW: 78, theme: 'contrast', time: '06:00' }))
    expect(state).toMatchObject({ targetW: 78, theme: 'contrast', reminder: { time: '06:00' } })
    expect(clashes).toHaveLength(2)
    expect(clashes).toEqual(expect.arrayContaining([{ list: 'reminder', id: 'time', kept: '06:00', other: '07:00' }, { list: 'settings', id: 'targetW', kept: 78, other: 75 }]))
  })
})

describe('one file imported on two devices', () => {
  const csv = ['Date,Workout Name,Exercise Name,Set Order,Weight,Reps,Seconds,RPE',
    '2026-01-12 18:00:00,Push,Bench Press (Barbell),1,60,10,0,', '2026-01-12 18:00:00,Push,My Odd Machine,1,40,12,0,'].join('\n')
  const load = (text = csv, over = {}) => { const s = S(over); mergeImport(s, parseWorkoutCSV(text, { unit: s.unit })); return s }
  it('names every workout differently, and the same way each time', () => {
    const days = load([csv, '2026-01-13 18:00:00,Push,Bench Press (Barbell),1,60,10,0,', '2026-01-14 18:00:00,Pull,Bench Press (Barbell),1,60,10,0,'].join('\n'))
    expect(new Set(ids(days.workouts)).size).toBe(3)
    expect(ids(days.workouts).slice(0, 1)).toEqual(ids(load().workouts))
  })
  it('gives one workout and one new exercise', () => {
    const { state, clashes } = merge(S(), load(), load())
    expect(state.workouts).toHaveLength(1)
    expect(state.workouts[0].entries.map(e => e.sets)).toEqual([[{ w: 60, r: 10, done: true }], [{ w: 40, r: 12, done: true }]])
    expect(state.customEx).toHaveLength(1)
    expect(clashes).toEqual([])
  })
  it('imported again after a correction, it does not bring the old version back', () => {
    const s = load()
    const [w] = s.workouts, fixed = { ...clone(w), d: '2026-01-13' }
    fixed.entries[0].sets[0].w = 75
    saveWorkout(s, fixed)
    expect(mergeImport(s, parseWorkoutCSV(csv, { unit: 'kg' }))).toEqual({ added: 0, skipped: 1 })
    expect(s.workouts.map(x => [x.id, x.d, x.entries[0].sets[0].w])).toEqual([[w.id, '2026-01-13', 75]])
  })
  it('one row imported in kg here and in lb there is one workout without a clash', () => {
    const file = ['Date,Exercise,Category,Weight,Weight Unit,Reps', '2026-01-12,Bench Press (Barbell),Chest,60,kg,10', '2026-01-12,Bench Press (Barbell),Chest,135,lb,8'].join('\n')
    const kilos = load(file, { _ts: 9 }), pounds = load(file, { unit: 'lb', _ts: 1 })
    for (const base of [null, S()]) {
      const { state, clashes } = merge(base, kilos, pounds)
      expect([state.workouts.length, clashes]).toEqual([1, []])
      expect(state.unit).toBe('lb')
      expect(state.workouts[0].entries[0].sets.map(set => Math.round(set.w * 100) / 100)).toEqual([132.28, 135])
    }
  })
  it('keeps both when the files say something different about the same day', () => {
    const { state } = merge(S(), load(), load(csv.replace(',60,10,', ',62.5,10,')))
    expect(state.workouts.map(w => w.entries[0].sets[0].w).sort()).toEqual([60, 62.5])
  })
})

describe('units and the first sync', () => {
  const pounds = S({ unit: 'lb', workouts: [bench('w', '2026-12-01', 100)], _ts: 50 })
  const switched = clone(pounds); convertState(switched, 'kg'); switched._ts = 90
  it.each([['a switch to kg stays when it is known to be one', pounds, 'kg', 45.359], ['without the earlier copy the default gives way, and the weights are converted back', null, 'lb', 100]])('%s', (_, base, unit, w) => {
    const { state, clashes } = merge(base, switched, pounds)
    expect([state.unit, weightOf(state, 'w')]).toEqual([unit, w])
    expect(clashes).toEqual([])
  })
  it('a new browser does not turn an account from pounds and German into kilos and English', () => {
    const account = S({ unit: 'lb', lang: 'de', targetW: 170, restSec: 120, week: { 1: 'r' }, routines: [plan('r')], reminder: { on: true, time: '07:00', tz: 'UTC' }, _ts: 5 })
    const { state, clashes } = merge(null, S({ _ts: 900 }), account)
    expect({ ...state, _ts: 5 }).toEqual(account)
    expect(clashes).toEqual([])
  })
  it('switching there and back is not an edit: a deletion elsewhere counts', () => {
    const shared = S({ unit: 'lb', workouts: [workout('w', 35, { entries: [{ id: '0025', topW: 35, target: { weight: 35, inc: 2.5 }, sets: [{ w: 35, r: 8, done: true }, { w: 72.53, r: 8, done: true }] }] })] })
    const phone = clone(shared); convertState(phone, 'kg'); convertState(phone, 'lb')
    expect(phone.workouts[0].entries[0].target.weight).toBe(35.5)          // rounded to what a gym has
    for (const [local, remote] of [[phone, S({ unit: 'lb' })], [S({ unit: 'lb' }), phone]]) expect(merge(shared, local, remote).state.workouts).toEqual([])
    const corrected = edit(shared, 18, correct('w', 40))
    const { state, clashes } = merge(shared, { ...markEdits(shared, phone, 20), _ts: 20 }, corrected)
    expect([weightOf(state, 'w'), clashes]).toEqual([40, []])
  })
  it('switching units does not give every workout a new time', () => {
    const kilos = clone(pounds); convertState(kilos, 'kg')
    expect(markEdits(pounds, kilos, 500).workouts.map(w => w.edited)).toEqual([undefined])
  })
  it('the same weight twice is one record, in both units', () => {
    const a = S({ workouts: [bench('a', '2026-12-01', 50, ['0025'])], exWeights: { '0025': { w: 50, d: '2026-12-01' } }, _ts: 9 }); convertState(a, 'lb')
    const b = S({ workouts: [bench('b', '2026-12-02', 50, ['0025'])], exWeights: { '0025': { w: 50, d: '2026-12-02' } }, _ts: 1 })
    const { state } = merge(null, a, b)
    expect(marks(state)).toEqual({ a: ['0025'], b: [] })
    expect(state.exWeights['0025']).toEqual({ w: 110.231, d: '2026-12-01' })
  })
})

describe('an assigned workout open here and finished somewhere else', () => {
  const entries = w => [{ id: '0025', entryId: 'e1', sets: [{ w, r: 8, sec: 0, min: 0, speed: 0, done: true }] }]
  const active = { id: 's', assignedSessionId: 's', unit: 'kg', assignedPrescription: { unit: 'kg' }, entries: entries(65) }
  const finished = { id: 's', assignedSessionId: 's', assignedSync: 'synced', assignedReceivedAt: '2026-12-20T10:00:00Z', assignedPrescription: { unit: 'kg' }, d: '2026-12-20', name: 'Push', entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true }] }] }
  it('is closed here, counted once, and other sets are kept for review', () => {
    const { state, clashes } = merge(S(), S({ active }), S({ workouts: [finished] }))
    expect(state.active).toBeNull()
    expect(state.workouts).toEqual([finished])
    expect(clashes).toEqual([{ list: 'workouts', id: 's', kept: finished, other: active }])
  })
  it('says nothing when the sets are the same, or none were done here', () => {
    expect(merge(S(), S({ active: { ...active, entries: entries(60) } }), S({ workouts: [finished] })).clashes).toEqual([])
    const untouched = { ...active, entries: [{ id: '0025', sets: [{ w: 65, r: 8, done: false }] }] }
    expect(merge(S(), S({ active: untouched }), S({ workouts: [finished] }))).toMatchObject({ state: { active: null }, clashes: [] })
  })
  it('a finished copy still waiting here gives way too, with its sets kept for review', () => {
    const waiting = { ...finished, assignedSync: 'waiting', assignedReceivedAt: undefined, entries: entries(65) }
    const { state, clashes } = merge(S(), S({ workouts: [waiting] }), S({ workouts: [finished] }))
    expect(state.workouts).toEqual([finished])
    expect(clashes).toEqual([{ list: 'workouts', id: 's', kept: finished, other: waiting }])
  })
  it('compares set by set: the first of two equal sets here, the second there', () => {
    const two = (a, b) => [{ id: '0025', sets: [{ w: 60, r: 8, done: a }, { w: 60, r: 8, done: b }] }]
    const here = { ...active, entries: two(true, false) }, there = { ...finished, entries: two(false, true) }
    expect(merge(S(), S({ active: here }), S({ workouts: [there] })).clashes).toEqual([{ list: 'workouts', id: 's', kept: there, other: here }])
  })
  it('a waiting copy the server already knew gives way as well, and is listed', () => {
    const waiting = { ...finished, assignedSync: 'waiting', assignedReceivedAt: undefined, entries: entries(65) }
    const { state, clashes } = merge(S({ workouts: [waiting] }), S({ workouts: [waiting] }), S({ workouts: [finished] }))
    expect(state.workouts).toEqual([finished])
    expect(clashes).toEqual([{ list: 'workouts', id: 's', kept: finished, other: waiting }])
  })
  it('leaves other workouts in progress alone', () => {
    expect(merge(S(), S({ active }), S({ workouts: [workout('other')] })).state.active).toEqual(active)
  })
})

/* A server that numbers its versions and joins what it is sent with the version it started from.
   A device sends one copy at a time and sends that same copy again until it gets an answer. */
describe('whole stories, with a server that keeps its versions', () => {
  const server = () => {
    const versions = [S({ _rev: 0 })]
    const now = () => versions.at(-1)
    return {
      now,
      put(sent) {
        const { state, clashes } = merge(versions[sent._rev] || null, clone(sent), now())
        if (!sameOnServer(state, now())) versions.push({ ...state, _rev: versions.length })
        return { state: clone(now()), clashes }
      }
    }
  }
  const device = home => ({
    S: clone(home.now()), sent: null, clashes: [],
    edit(at, change) { this.S = edit(this.S, at, change) },
    send(lost = false) {
      this.sent ||= clone(this.S)
      const answer = home.put(this.sent)
      if (lost) return
      const own = merge(this.sent, this.S, answer.state)
      this.S = own.state
      this.clashes.push(...answer.clashes, ...own.clashes)
      this.sent = null
    },
    sync() { this.send(); if (!sameOnServer(this.S, home.now())) this.send() }
  })
  const settle = (home, ...devices) => {
    for (const d of [...devices, ...devices]) d.sync()
    const before = clone(home.now())
    for (const d of devices) { d.sync(); expect(sameOnServer(d.S, home.now())).toBe(true) }
    expect(home.now()).toEqual(before)                                    // a last look changes nothing
  }
  const add = (id, d, w) => s => { s.workouts.push(bench(id, d, w)) }

  it('an old tab that never saw a workout does not delete it', () => {
    const home = server(), web = device(home), phone = device(home), tab = device(home)
    web.edit(1, add('w', '2026-12-01', 60)); web.sync(); phone.sync()
    tab.edit(2, s => { s.theme = 'light' }); tab.sync()
    settle(home, web, phone, tab)
    expect(phone.S.workouts.map(w => [w.id, w.entries[0].sets[0].w])).toEqual([['w', 60]])
    expect(phone.S.theme).toBe('light')
  })
  it('an old tab does not undo a confirmed edit or a confirmed deletion', () => {
    const home = server(), phone = device(home)
    phone.edit(1, s => { add('a', '2026-12-01', 60)(s); add('b', '2026-12-02', 50)(s) }); phone.sync()
    const tab = device(home)
    phone.edit(2, correct('a', 70)); phone.sync()
    phone.edit(3, remove('b')); phone.sync()
    tab.edit(4, s => { s.restSec = 120 }); tab.sync()
    settle(home, phone, tab)
    expect(tab.S.workouts.map(w => [w.id, w.entries[0].sets[0].w])).toEqual([['a', 70]])
    expect([...phone.clashes, ...tab.clashes]).toEqual([])
  })
  it('a workout deleted after an answer got lost stays deleted', () => {
    const home = server(), phone = device(home)
    phone.edit(1, add('w', '2026-12-01', 60))
    phone.send(true)
    expect(ids(home.now().workouts)).toEqual(['w'])
    phone.edit(2, remove('w'))
    settle(home, phone)
    expect([phone.S.workouts, home.now().workouts]).toEqual([[], []])
  })
  it('an edit made while waiting for the answer is kept', () => {
    const home = server(), phone = device(home), web = device(home)
    phone.edit(1, add('w', '2026-12-01', 60))
    phone.send(true)
    web.sync(); web.edit(2, add('v', '2026-12-02', 80)); web.sync()
    phone.edit(3, correct('w', 65))
    settle(home, phone, web)
    expect(web.S.workouts.map(w => [w.id, w.entries[0].sets[0].w])).toEqual([['w', 65], ['v', 80]])
  })
  it('three devices settle on the same copy over 300 random stories, and nothing is lost in silence', () => {
    let seed = 11
    const random = n => (seed = (seed * 48271) % 2147483647) % n
    for (let round = 0; round < 300; round++) {
      const home = server(), all = [device(home), device(home), device(home)]
      const written = new Map(), gone = new Set()
      for (let step = 1; step < 14; step++) {
        const one = all[random(3)], mine = one.S.workouts
        const target = mine.length ? mine[random(mine.length)].id : null
        const what = random(5)
        if (what < 2 || !target) one.edit(step, add(`${round}-${step}`, `2026-12-0${1 + random(9)}`, 100 + step)), written.set(`${round}-${step}`, 100 + step)
        else if (what === 2) one.edit(step, correct(target, 100 + step)), written.set(target, 100 + step)
        else if (what === 3) one.edit(step, remove(target)), gone.add(target)
        else one.send(!random(3))
      }
      settle(home, ...all)
      const seen = all.flatMap(d => d.clashes).filter(c => c.list === 'workouts').flatMap(c => [c.kept, c.other])
      for (const [id, w] of written) {
        if (gone.has(id)) continue
        const found = [home.now().workouts.find(x => x.id === id), ...seen.filter(x => x.id === id)].map(x => x?.entries[0].sets[0].w)
        expect(found).toContain(w)
        expect(weightOf(home.now(), id)).toBe(w)                          // clocks agree here, so the last edit wins
      }
    }
  })
})

describe('odd data', () => {
  const deep = JSON.parse('['.repeat(3000) + ']'.repeat(3000))
  const odd = [undefined, null, 0, 'x', true, [], {}, [null, 1, 'x', []], { a: null }, { toString: 1, valueOf: 1 }, [{ toString: 1 }], [{ id: {}, d: {}, start: 'x', entries: 'x', prs: 3 }],
    [{ id: 'a', d: 5, edited: 'x', t: {}, prs: [{}], entries: [null, { id: {}, sets: 'x' }, { id: '0025', topW: { valueOf: 1 }, target: 5, sets: [null, { w: 'x', done: 1 }] }] }],
    JSON.parse('{"__proto__":{"polluted":1},"constructor":{"w":1,"d":"x"}}'), deep, { x: deep }]
  const keys = ['workouts', 'routines', 'customEx', 'bodyweight', 'week', 'exWeights', 'unit', 'reminder', 'active', '_ts', '_rev', 'other']
  it('never makes it throw, whichever side it is on', () => {
    const fine = S({ workouts: [workout('a')], routines: [{ id: 'r', name: 'R', ex: [{ id: '0025', weight: 5 }] }], bodyweight: [{ d: '2026-12-01', w: 80 }], exWeights: { '0025': { w: 60, d: '2026-12-01' } } })
    for (const unit of ['kg', 'lb']) for (const value of odd) {
      const sides = [value, ...keys.map(key => ({ ...fine, unit, workouts: [workout('a', 70)], [key]: value }))]
      for (const side of sides) for (const [b, l, r] of [[fine, fine, side], [fine, side, fine], [side, fine, S()], [null, side, side], [null, fine, side], [side, side, fine]]) {
        expect(() => merge(b, l, r)).not.toThrow()
      }
    }
    expect({}.polluted).toBeUndefined()
  })
  it('nor does it in any place of a full state, on any side', () => {
    const active = { id: 's', assignedSessionId: 's', entries: [{ id: '0025', target: { weight: 5 }, sets: [{ w: 5, r: 5, done: true }] }] }
    const full = S({ workouts: [workout('a', 60, { prs: ['0025'], assignedPrescription: undefined }), workout('s', 70, { assignedSessionId: 's', assignedSync: 'synced', assignedPrescription: { unit: 'lb' } })],
      routines: [{ id: 'r', name: 'R', ex: [{ id: '0025', weight: 5, inc: 1 }] }], customEx: [{ id: 'c', n: 'C' }], bodyweight: [{ d: '2026-12-01', w: 80, t: 5 }], week: { 1: 'r' }, exWeights: { '0025': { w: 60, d: '2026-12-01' } }, targetW: 70, active })
    const places = []
    const walk = (value, path) => { if (path.length) places.push(path); if (value && typeof value === 'object') for (const k of Object.keys(value)) walk(value[k], [...path, k]) }
    walk(full, [])
    const other = { ...full, _ts: 200, workouts: [workout('a', 65), workout('b', 50)], week: { 1: 'x' }, exWeights: {}, active: null }
    for (const path of places) for (const value of [undefined, null, 5, 'x', [], {}, [null], [{}], [null, {}]]) {
      const bad = clone(full)
      const last = path.at(-1), parent = path.slice(0, -1).reduce((at, k) => at[k], bad)
      if (value === undefined) delete parent[last]; else parent[last] = clone(value)
      for (const [b, l, r] of [[full, bad, other], [full, other, bad], [bad, full, other], [null, bad, { ...other, unit: 'lb' }], [bad, bad, { ...bad, unit: 'lb' }]]) {
        let got
        expect(() => { got = merge(b, l, r) }, `${path.join('.')} = ${JSON.stringify(value)}`).not.toThrow()
        expect(Object.keys(got.state.exWeights)).not.toContain('undefined')
        expect(() => { merge(l, got.state, r); sameOnServer(got.state, r); unsentRecords(l, got.state); markEdits(l, got.state, 9) }, path.join('.')).not.toThrow()
      }
    }
  })
  it('an empty place beside an exercise without an ID is no reason to throw', () => {
    const odd = S({ workouts: [workout('a', 60, { entries: [null, { sets: [{ w: 5, r: 5, done: true }] }] })] })
    expect(merge(S(), odd, S()).state).toMatchObject({ workouts: [{ id: 'a' }], exWeights: {} })
  })
  it('does not lose good records next to bad ones, or records without an ID', () => {
    const got = mergeStates(null, S({ workouts: [null, workout('a'), 5] }), S({ workouts: [workout('b')], routines: [{ name: 'A' }, { name: 'B' }] }))
    expect(ids(got.workouts).sort()).toEqual(['a', 'b'])
    expect(got.routines).toEqual([{ name: 'A' }, { name: 'B' }])
  })
  it('keeps the lists of the other side when one is missing or broken', () => {
    const base = S({ workouts: [workout('a')], routines: [plan('r')], week: { 1: 'r' } })
    for (const workouts of [undefined, null, 'x', {}]) expect(ids(mergeStates(base, base, { ...S(), workouts, week: null }).workouts)).toEqual(['a'])
    expect(mergeStates(base, base, S({ workouts: base.workouts, routines: base.routines, week: null })).week).toEqual({ 1: 'r' })
  })
  it('drops the keys that could reach into JavaScript, at every level, and keeps what is next to them', () => {
    const risky = JSON.parse('{"w":1,"__proto__":{"x":1},"constructor":{"x":1},"prototype":2}')
    const state = S({ exWeights: { ...JSON.parse('{"__proto__":{"w":9},"constructor":{"w":9}}'), '0025': risky }, workouts: [workout('a', 60, { entries: [risky, { id: '0025', sets: [risky] }] })], coach: { deep: [risky] } })
    for (const [l, r] of [[state, S()], [S(), state]]) {
      const got = JSON.stringify(mergeStates(null, l, r))
      expect(got).not.toMatch(/__proto__|constructor|prototype/)
      expect(got.match(/"w":1[,}]/g).length).toBeGreaterThanOrEqual(3)
    }
    const fine = S({ workouts: [workout('a')] })
    expect(clean(fine)).toBe(fine)
  })
})

describe('the server’s number', () => {
  it('stays with the copy it belongs to, and is not part of a backup', () => {
    expect(mergeStates(S({ _rev: 3 }), S({ _rev: 3, theme: 'light' }), S({ _rev: 5 }))._rev).toBe(5)
    expect(mergeStates(null, S({ _rev: 3 }), S())).not.toHaveProperty('_rev')
    expect(withoutRev(S({ _rev: 3 }))).toEqual(S())
  })
})

describe('the time of an edit', () => {
  it('goes on what was changed or added, and on nothing else', () => {
    const before = S({ workouts: [bench('x', '2026-12-01', 50, ['0025']), bench('y', '2026-12-02', 60, ['0025'])], routines: [{ id: 'r', name: 'R', ex: [] }] })
    const after = clone(before)
    correct('x', 65)(after)
    after.routines.push({ id: 'n', name: 'New', ex: [] })
    const got = markEdits(before, after, 500)
    expect(got.workouts.map(w => w.edited)).toEqual([500, undefined])      // y only lost its record mark
    expect(got.routines.map(r => r.edited)).toEqual([undefined, 500])
  })
  it('moves on even when the clock went back', () => {
    const before = S({ customEx: [{ id: 'a', n: 'A', edited: 900 }] })
    expect(markEdits(before, S({ customEx: [{ id: 'a', n: 'B', edited: 900 }] }), 500).customEx[0].edited).toBe(901)
  })
})

it('never loses a workout that either side added or changed, over 2,000 random histories', () => {
  let seed = 7
  const random = n => (seed = (seed * 48271) % 2147483647) % n
  const edit = (list, side) => {
    const out = clone(list).filter(() => random(4)), touched = []
    out.forEach(w => { if (!random(3)) { w.name = `${side} ${random(99)}`; touched.push(w.id) } })
    for (let i = random(3); i > 0; i--) { const w = workout(`${side}-${i}`); out.push(w); touched.push(w.id) }
    return { list: out, touched }
  }
  for (let round = 0; round < 2000; round++) {
    const shared = Array.from({ length: random(6) }, (_, i) => workout(`s${i}`))
    const phone = edit(shared, 'phone'), web = edit(shared, 'web')
    const base = random(4) ? S({ workouts: shared }) : null
    const got = mergeStates(base, S({ workouts: phone.list, _ts: random(9) }), S({ workouts: web.list, _ts: random(9) }))
    const kept = ids(got.workouts)
    for (const id of [...phone.touched, ...web.touched]) expect(kept).toContain(id)
    expect(new Set(kept).size).toBe(kept.length)
    for (const w of got.workouts) expect([...phone.list, ...web.list].map(withoutTime)).toContainEqual(withoutTime(w))
  }
})

describe('what has not been sent', () => {
  it('names new and changed workouts, and says whether anything else differs', () => {
    const base = S({ workouts: [workout('a'), workout('b')] })
    const local = S({ workouts: [workout('a', 99), workout('b'), workout('c')], active: { id: 'now' } })
    expect(unsentRecords(base, local)).toEqual({ workouts: [local.workouts[0], local.workouts[2]], active: { id: 'now' }, other: false })
    expect(unsentRecords(base, S({ workouts: base.workouts, theme: 'light' }))).toEqual({ workouts: [], active: null, other: true })
    expect(unsentRecords(base, S({ workouts: [workout('a')] }))).toEqual({ workouts: [], active: null, other: true })
    expect(unsentRecords(null, S({ workouts: [workout('a')], _ts: 9 }))).toEqual({ workouts: [workout('a')], active: null, other: false })
  })
})

describe('adding guest work to an account', () => {
  const account = S({ workouts: [workout('mine')], routines: [{ id: 'r', name: 'R', ex: [] }], week: { 1: 'r' }, theme: 'light', bodyweight: [{ d: '2026-12-20', w: 80, t: 9 }] })
  it('adds the records and leaves the account’s settings and week alone', () => {
    const guest = S({ workouts: [workout('guest')], routines: [{ id: 'g', name: 'G', ex: [] }], week: { 1: 'g', 2: 'g' }, accent: 'red', _ts: 999, bodyweight: [{ d: '2026-12-20', w: 90, t: 1 }, { d: '2026-12-21', w: 91, t: 2 }] })
    const { state: got } = addGuestWork(account, guest)
    expect(ids(got.workouts).sort()).toEqual(['guest', 'mine'])
    expect(ids(got.routines)).toEqual(['r', 'g'])
    expect(got).toMatchObject({ week: { 1: 'r' }, theme: 'light', accent: 'lime' })
    expect(got.bodyweight.map(b => b.w)).toEqual([80, 91])
  })
  it('converts to the account’s unit first', () => {
    const { state: got } = addGuestWork(account, S({ unit: 'lb', workouts: [workout('guest', 220.462)] }))
    expect(got.unit).toBe('kg')
    expect(weightOf(got, 'guest')).toBeCloseTo(100, 1)
  })
  it('brings the guest’s week when the account has none', () => {
    expect(addGuestWork(S(), S({ routines: [plan('g')], week: { 1: 'g' }, dayPlan: { '2026-12-20': 'rest' } })).state).toMatchObject({ week: { 1: 'g' }, dayPlan: { '2026-12-20': 'rest' } })
  })
  it('never replaces a workout in progress', () => {
    const guest = { id: 'g', entries: [] }, mine = { id: 'a', entries: [] }
    expect(addGuestWork(S(), S({ active: guest }))).toMatchObject({ state: { active: guest }, clashes: [] })
    const both = addGuestWork(S({ active: mine }), S({ active: guest }))
    expect(both.state.active).toEqual(mine)
    expect(both.clashes).toEqual([{ list: 'active', id: 'g', kept: mine, other: guest }])
  })
})

it('the defaults are the website’s', () => {
  expect(Object.keys(DEF).sort()).toEqual(['accent', 'active', 'body', 'bodyweight', 'coach', 'customEx', 'dayPlan', 'effort', 'exWeights', 'gifSize', 'keepAwake', 'lang', 'planAnswers', 'program', 'reminder', 'restSec', 'routines', 'sound', 'targetW', 'theme', 'unit', 'week', 'workouts'])
})

describe('a ready-made plan and its week', () => {
  const [A, B] = ['beginner-gym-full-body-3', 'intermediate-gym-upper-lower-4'].map(id => ready.plans.find(one => one.id === id))
  const was = S({ routines: [plan('own1'), plan('own2')], week: { 2: 'own1', 0: 'own2' } })
  const starts = (state, chosen, days, _ts = 200) => {
    const s = clone(state)
    startProgram(s, chosen, { days, start: '2027-01-04', ids: Object.fromEntries(chosen.routines.map(r => [r.id, `${chosen.level}-${r.id}`])) })
    return { ...s, _ts }
  }
  const stops = (state, _ts = 300) => { const s = clone(state); stopProgram(s); return { ...s, _ts } }
  const onA = starts(was, A, [1, 3, 5]), onB = starts(was, B, [1, 2, 4, 6], 250)
  const essence = ({ program, week, routines }) => ({ program, week, routines: ids(routines).sort() })

  it('keeps one whole plan when two devices start different ones', () => {
    for (const [mine, theirs, kept] of [[onA, onB, onB], [onB, onA, onB], [{ ...onA, _ts: 260 }, onB, onA], [onB, { ...onA, _ts: 260 }, onA]]) for (const base of [was, null]) {
      const { state, clashes } = merge(base, mine, theirs)
      expect(essence(state)).toEqual(essence(kept))
      expect(clashes).toEqual([])
    }
  })
  it('takes a start, a change and a stop from the other device, with what was trained here meanwhile', () => {
    const train = (state, routineId) => ({ ...state, workouts: [workout('offline', 60, { routineId })] })
    for (const [base, mine, theirs] of [[was, train(was, 'own1'), onA], [onA, train(onA, 'beginner-a'), starts(onA, B, [1, 2, 4, 6], 300)], [onA, train(onA, 'beginner-a'), stops(onA)]]) {
      for (const sides of [[mine, theirs], [theirs, mine]]) {
        const { state, clashes } = merge(base, ...sides)
        expect(essence(state)).toEqual(essence(theirs))
        expect(ids(state.workouts)).toEqual(['offline'])
        expect(clashes).toEqual([])
      }
    }
  })
  it('does not bring back a plan that was stopped while the other device changed its days or an exercise', () => {
    const changed = clone(onA)
    changed.week = { 2: 'beginner-a', 4: 'beginner-b', 6: 'beginner-a' }
    changed.routines.find(r => r.id === 'beginner-a').ex[0].id = '0739'
    for (const sides of [[changed, stops(onA)], [stops(onA), changed]]) {
      const { state } = merge(onA, ...sides)
      expect(essence(state)).toEqual({ program: null, week: was.week, routines: ['own1', 'own2'] })
    }
  })
  it('keeps a change of the own week for after the plan the other device started', () => {
    const mine = { ...was, week: { 3: 'own1', 0: 'own2' } }
    for (const _ts of [100, 900]) for (const sides of [[{ ...mine, _ts }, onA], [onA, { ...mine, _ts }]]) {
      const { state, clashes } = merge(was, ...sides)
      expect([state.week, state.program, clashes]).toEqual([onA.week, { ...onA.program, before: mine.week }, []])
      expect(stops(state).week).toEqual(mine.week)
    }
  })
  it('keeps own workouts on free days, whatever happened to the plan on the other device', () => {
    const with6 = { ...onA, week: { ...onA.week, 6: 'own1' } }
    const changedDays = days => { const s = clone(onA); changeDays(s, days, '2027-01-04'); return s }
    const cases = [
      [stops(onA), week => expect(week).toEqual({ ...was.week, 6: 'own1' })],
      [starts(onA, B, [1, 2, 4, 5]), week => expect(week[6]).toBe('own1')],
      [changedDays([2, 4, 0]), week => expect(week).toEqual({ 2: 'beginner-a', 4: 'beginner-b', 0: 'beginner-a', 6: 'own1' })],
      [starts(onA, B, [1, 2, 4, 6]), (week, state) => expect([week[6], state.program.before]).toEqual([state.program.routines[state.program.row[3]], { ...was.week, 6: 'own1' }])],
      [changedDays([2, 4, 6]), (week, state) => expect([week[6], state.program.before]).toEqual(['beginner-a', { ...was.week, 6: 'own1' }])]
    ]
    for (const [other, check] of cases) for (const [one, two] of [[300, 900], [900, 300]]) for (const sides of [[{ ...with6, _ts: one }, { ...other, _ts: two }], [{ ...other, _ts: two }, { ...with6, _ts: one }]]) {
      const { state, clashes } = merge(onA, ...sides)
      check(state.week, state)
      expect(clashes).toEqual([])
      expect(state.routines.filter(r => /^own/.test(r.id))).toHaveLength(2)
    }
    // Stopped on one device, started today on the other, which was later: an own workout stays where it was.
    const today = clone(with6); today.program.start = '2027-01-01'
    expect(merge(with6, stops(with6), { ...today, _ts: 900 }).state).toMatchObject({ week: with6.week, program: { start: '2027-01-01', before: was.week } })
  })
  it('finds no clash when a new account starts a plan on its only device', () => {
    const fresh = withDefaults({}), first = starts(fresh, A, [1, 3, 5])
    for (const base of [null, {}, fresh]) for (const other of [{}, fresh, { ...fresh, _ts: 900 }, { ...fresh, week: { 1: null }, _ts: 900 }]) {
      for (const sides of [[first, other], [other, first]]) {
        const { state, clashes } = merge(base, ...sides)
        expect(clashes).toEqual([])
        expect(essence(state)).toEqual(essence(first))
      }
    }
  })
  it('takes a first target weight without a clash, from either side', () => {
    const first = S({ targetW: 70 }), other = S({ _ts: 900 })
    for (const sides of [[first, other], [other, first]]) expect(merge(S(), ...sides)).toMatchObject({ state: { targetW: 70 }, clashes: [] })
  })
  it('leaves the plan alone when a page that does not know it saves', () => {
    const { program, planAnswers, ...old } = onA
    const { state } = merge(onA, { ...old, workouts: [workout('w')], week: { ...old.week, 6: 'own1' }, _ts: 400 }, onA)
    expect(state.program).toEqual(program)
    expect(state.week).toEqual({ ...onA.week, 6: 'own1' })
  })
  it('takes the training days of one plan from one side, the later one, without a question', () => {
    const on = (days, _ts) => { const s = clone(onA); changeDays(s, days, '2027-01-04'); return { ...s, _ts } }
    const mine = on([2, 4, 6], 300), theirs = on([1, 4, 7], 400)
    for (const base of [onA, null]) for (const sides of [[mine, theirs], [theirs, mine]]) {
      const { state, clashes } = merge(base, ...sides)
      expect(essence(state)).toEqual(essence(theirs))
      expect(clashes).toEqual([])
    }
    for (const sides of [[mine, { ...onA, _ts: 900 }], [{ ...onA, _ts: 900 }, mine]]) expect(essence(merge(onA, ...sides).state)).toEqual(essence(mine))
    // "Start today instead", another plan or a stop on the other one: whoever was later has the plan and its days.
    const today = clone(onA); startToday(today, '2027-01-01')
    for (const other of [today, starts(onA, B, [1, 2, 4, 6]), stops(onA)]) for (const _ts of [200, 400]) for (const sides of [[mine, { ...other, _ts }], [{ ...other, _ts }, mine]]) {
      const { state, clashes } = merge(onA, ...sides)
      expect(essence(state)).toEqual(essence(_ts > mine._ts ? other : mine))
      expect(clashes).toEqual([])
    }
  })
  it('keeps an own workout that stands on a day of the running week and of the week before the plan', () => {
    const both = { ...onA, week: { ...onA.week, 2: 'own1' } }
    for (const [one, two] of [[300, 900], [900, 300]]) for (const flip of [false, true]) {
      const sides = [stops(both, one), starts(both, B, [1, 3, 4, 6], two)], { state } = merge(both, ...(flip ? sides.reverse() : sides))
      expect(state.program ? state.program.before : state.week).toMatchObject({ 2: 'own1' })
    }
  })
  it('leaves no moved day to a workout that went with its plan, and asks nothing about it', () => {
    const [monday, friday] = ['2027-01-04', '2027-01-08'], moved = { ...onA, dayPlan: { [monday]: 'beginner-b', [friday]: 'beginner-b' } }
    const other = { ...starts(onA, B, [1, 2, 4, 6], 900) }; other.dayPlan = { [monday]: Object.values(other.program.routines)[1] }
    for (const sides of [[moved, other], [other, moved]]) expect(merge(onA, ...sides)).toMatchObject({ state: { dayPlan: other.dayPlan }, clashes: [] })
    for (const sides of [[moved, stops(onA, 900)], [stops(onA, 900), moved]]) expect(merge(onA, ...sides).state.dayPlan).toEqual({})
  })
  it('keeps a moved day of the own week when the start that had put it aside does not count', () => {
    const base = { ...onA, dayPlan: { '2027-01-02': 'own1' } }, today = clone(base), days = clone(base)
    startToday(today, '2027-01-01'); changeDays(days, [2, 4, 6], '2027-01-01')
    expect(today.dayPlan['2027-01-02']).not.toBe('own1')
    for (const sides of [[{ ...today, _ts: 300 }, { ...days, _ts: 400 }], [{ ...days, _ts: 400 }, { ...today, _ts: 300 }]]) expect(merge(base, ...sides).state.dayPlan).toMatchObject({ '2027-01-02': 'own1' })
  })
  it('adds nothing to data from before the plans', () => {
    const { program, planAnswers, ...old } = was
    expect(merge(old, old, { ...old, _ts: 300 }).state).not.toHaveProperty('program')
  })
  it('keeps the day of a workout that was deleted from the plan, and does not bring the workout back', () => {
    const less = { ...onA, routines: onA.routines.filter(r => r.id !== 'beginner-b'), _ts: 300 }
    const other = { ...onA, workouts: [workout('offline', 60, { routineId: 'beginner-a' })], _ts: 400 }
    for (const sides of [[less, other], [other, less], [less, less]]) {
      const { state, clashes } = merge(onA, ...sides)
      expect(essence(state)).toEqual({ program: onA.program, week: onA.week, routines: ['beginner-a', 'own1', 'own2'] })
      expect(clashes).toEqual([])
    }
  })
  it('still has the workouts of a plan that was started again while the other device chose another one', () => {
    const again = { ...starts(onA, A, [1, 3, 5], 900) }; again.program.start = '2027-02-01'
    for (const sides of [[again, starts(onA, B, [1, 2, 4, 6], 300)], [starts(onA, B, [1, 2, 4, 6], 300), again]]) {
      expect(essence(merge(onA, ...sides).state)).toEqual(essence(again))
    }
  })
  it('never mixes two sets of answers', () => {
    const answers = [{ level: 'new', place: 'gym', days: 2 }, { level: 'advanced', place: 'none', days: 4 }]
    expect(merge(S(), S({ planAnswers: answers[0], _ts: 300 }), S({ planAnswers: answers[1] }))).toMatchObject({ state: { planAnswers: answers[0] }, clashes: [] })
  })
  it('comes along with the work of a guest when the account has no week', () => {
    const empty = S(), dead = S({ program: onB.program })
    for (const account of [empty, dead]) expect(essence(addGuestWork(account, onA).state)).toEqual(essence(onA))
    const { state } = addGuestWork(was, starts(S(), A, [1, 3, 5]))
    expect([state.program, state.week]).toEqual([null, was.week])
  })
})
