import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EXIDX } from './exercises.js'
import { effectiveRoutineId } from './history.js'
import { DEF, clone } from './state.js'
import file from './ready-plans.json'
import { FILTERS, changeDays, differences, exercisesFor, programRoutineId, programState, rank, soundProgram, startProgram, startToday, stopProgram, swapExercise, swapsFor } from './ready-plans.js'

const { plans } = file, by = id => plans.find(plan => plan.id === id)
const BARBELL = by('beginner-gym-full-body-3'), LIGHTER = by('intermediate-gym-upper-lower-4')     // two workouts in turn; lighter weeks 6 and 12
const day = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
const MONDAY = '2027-01-04'
const own = () => ({ ...clone(DEF), routines: [{ id: 'own1', name: 'Mine', ex: [] }, { id: 'own2', name: 'Also mine', ex: [] }], week: { 0: 'own2', 2: 'own1' } })
const started = (plan = BARBELL, days = [1, 3, 5], start = MONDAY, s = own()) => { startProgram(s, plan, { days, start, ids: Object.fromEntries(plan.routines.map(r => [r.id, `${plan.id}-${r.id}`])) }); return s }
const id = (s, key) => s.program.routines[key]
const train = (s, d, key = 'a') => s.workouts.push({ id: `w${s.workouts.length}`, d, routineId: s.program ? id(s, key) : key, entries: [{ id: '0043', sets: [{ w: 40, r: 5, done: true }] }] })
const trainWeek = (s, monday, days = [0, 2, 4]) => days.forEach(n => train(s, day(monday, n)))
const weekOf = (s, monday, today) => [0, 1, 2, 3, 4, 5, 6].map(n => Object.entries(s.program.routines).find(([, r]) => r === programRoutineId(s, day(monday, n), today))?.[0] || '-').join('')

describe('the file with the plans', () => {
  const run = (...args) => execFileSync('node', [fileURLToPath(new URL('../../../workout-plans/build.mjs', import.meta.url)), ...args])
  it('is what the folder gives, on the website and on the server', () => expect(() => run('--check')).not.toThrow())
  it('says how each exercise is logged, and lets the app find a weight only where there is one', () => {
    for (const e of plans.flatMap(plan => plan.routines.flatMap(r => r.ex))) {
      expect(['reps', 'time', 'cardio']).toContain(e.mode)
      expect(!!e.autoWeight).toBe(e.mode === 'reps' && EXIDX[e.id].eq !== 'body weight')
      if (e.mode === 'time') expect(e.most).toBe(2 * e.sec)
    }
  })
  it('has the same rules on the server', () => {
    const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
    expect(read('../../../api/state/ready-plans.js')).toBe(read('./ready-plans.js'))
  })
})

describe('choosing', () => {
  const best = (level, place, days, goal = 'fit') => rank(plans, { level, place, days, goal })[0]
  it('takes level and place first, then days and goal', () => {
    expect(best('new', 'gym', 2).id).toBe('new-gym-full-body-2')
    expect(best('beginner', 'gym', 3, 'lose').id).toBe('beginner-gym-lose-fat-3')
    expect(best('intermediate', 'dumbbells', 6)).toMatchObject({ level: 'intermediate', place: 'dumbbells' })
    for (const level of ['new', 'beginner', 'intermediate', 'advanced']) for (const place of ['gym', 'dumbbells', 'none']) for (const days of [2, 3, 4, 5, 6]) {
      const plan = best(level, place, days)
      if (place !== 'gym') expect(plan.place).not.toBe('gym')
    }
  })
  it('offers beginners full body before push, pull, legs', () => {
    const all = rank(plans, { level: 'beginner', place: 'gym', days: 3, goal: 'gain' }).map(plan => plan.id)
    expect(all.indexOf('beginner-gym-full-body-3')).toBeLessThan(all.indexOf('beginner-gym-push-pull-legs-3'))
  })
  it('says what is different', () => {
    expect(differences(BARBELL, { level: 'beginner', place: 'gym', days: 3, goal: 'fit' })).toEqual([])
    expect(differences(by('advanced-gym-strength-4'), { level: 'new', place: 'none', days: 2, goal: 'lose' })).toEqual([
      ['it’s made for the advanced level'], ['it needs a gym'], ['it has {0} days, not {1}', 4, 2], [expect.stringContaining('it’s made for “')]])
  })
  it('has something behind every filter', () => { for (const { fits } of FILTERS) expect(plans.some(fits)).toBe(true) })
  it('offers up to 4 exercises for the same muscle that are not in the workout yet', () => {
    const here = BARBELL.routines[0].ex.map(e => e.id)
    for (const ex of BARBELL.routines[0].ex) {
      const found = swapsFor(plans, BARBELL.id, ex, here, EXIDX)
      expect(found.length).toBeLessThanOrEqual(4)
      for (const one of found) { expect(here).not.toContain(one.id); expect(EXIDX[one.id].tg).toBe(EXIDX[ex.id].tg) }
    }
    expect(swapsFor(plans, BARBELL.id, BARBELL.routines[0].ex[1], here, EXIDX).length).toBeGreaterThan(0)
  })
  it('takes exercises of the own level and below first, then of one level higher, never of two', () => {
    const level = id => ['new', 'beginner', 'intermediate', 'advanced'].indexOf(id), count = { new: 0, beginner: 0, intermediate: 0 }
    for (const plan of plans) for (const { ex: all } of plan.routines) for (const ex of all) {
      const found = swapsFor(plans, plan.id, ex, all.map(e => e.id), EXIDX), own = level(plan.level)
      const lowest = found.map(({ id }) => Math.min(...plans.filter(p => p.place === plan.place && p.routines.some(r => r.ex.some(e => e.id === id))).map(p => level(p.level))))
      expect(Math.max(own, ...lowest)).toBeLessThanOrEqual(own + 1)
      const harder = lowest.map(one => one > own)
      expect(harder).toEqual([...harder].sort())
      // The harder ones say their level, the others do not.
      expect(found.map(one => one.level && level(one.level))).toEqual(lowest.map(one => (one > own ? one : undefined)))
      if (!found.length) count[plan.level]++
    }
    // Before, 31 of 47 for new people and 20 of 98 for beginners had none.
    expect(count).toEqual({ new: 11, beginner: 2, intermediate: 2 })
    const first = by('new-gym-full-body-3').routines[0].ex, press = first.find(e => EXIDX[e.id].n === 'lever chest press')
    expect(swapsFor(plans, 'new-gym-full-body-3', press, first.map(e => e.id), EXIDX).length).toBeGreaterThan(0)
  })
  it('never offers an exercise that is logged another way', () => {
    const bodyWeight = by('beginner-none-body-weight-3'), timed = plans.flatMap(p => p.routines.flatMap(r => r.ex)).filter(e => e.mode === 'time').map(e => e.id)
    for (const r of bodyWeight.routines) for (const ex of r.ex) for (const one of swapsFor(plans, bodyWeight.id, ex, [], EXIDX)) {
      if (ex.mode === 'reps') expect(timed).not.toContain(one.id)
      expect(one.autoWeight).toBeUndefined()
    }
  })
})

describe('starting and stopping', () => {
  it('leaves the own workouts and the own week as they were, also after a change of plan', () => {
    const s = own(), was = clone(s)
    started(BARBELL, [1, 3, 5], MONDAY, s)
    expect(s.week).toEqual({ 1: id(s, 'a'), 3: id(s, 'b'), 5: id(s, 'a') })
    expect(s.routines.slice(0, 2)).toEqual(was.routines)
    started(LIGHTER, [1, 2, 4, 7], MONDAY, s)
    expect(s.routines).toHaveLength(2 + LIGHTER.routines.length)
    expect(s.program.before).toEqual(was.week)
    stopProgram(s)
    expect(s).toEqual(was)
  })
  it('leaves a day of the old week empty when its workout was deleted meanwhile', () => {
    const s = started()
    s.routines = s.routines.filter(r => r.id !== 'own1')
    stopProgram(s)
    expect(s.week).toEqual({ 0: 'own2' })
  })
  it('brings back the days somebody had moved in the own week', () => {
    const s = own(); s.dayPlan = { [day(MONDAY, 1)]: 'rest', [day(MONDAY, 2)]: 'own1', '2026-12-30': 'own2' }
    const was = clone(s)
    started(BARBELL, [1, 3, 5], MONDAY, s)
    expect(effectiveRoutineId(s, day(MONDAY, 2), MONDAY)).toBe(id(s, 'b'))
    expect(effectiveRoutineId(s, '2026-12-30', '2026-12-30')).toBe('own2')
    s.dayPlan[day(MONDAY, 3)] = id(s, 'b'); s.dayPlan[day(MONDAY, 2)] = 'rest'; s.dayPlan[day(MONDAY, 4)] = 'rest'
    stopProgram(s)
    expect(s).toEqual(was)
  })
  it('brings them back also when Coach or an import had replaced the week', () => {
    const s = own(); s.dayPlan = { [day(MONDAY, 2)]: 'own1', [day(MONDAY, 3)]: 'own1' }
    started(BARBELL, [1, 3, 5], MONDAY, s)
    s.week = { 4: 'own1' }; s.dayPlan = { [day(MONDAY, 3)]: 'own2' }
    stopProgram(s)
    expect([s.week, s.dayPlan]).toEqual([{ 4: 'own1' }, { [day(MONDAY, 2)]: 'own1', [day(MONDAY, 3)]: 'own2' }])
  })
  it('keeps an own workout that was put on a free day meanwhile', () => {
    const s = started(); s.week[6] = 'own1'; s.week[2] = 'own2'
    const stopped = clone(s); stopProgram(stopped)
    expect(stopped.week).toEqual({ 0: 'own2', 2: 'own1', 6: 'own1' })    // Tuesday had one before
    started(LIGHTER, [1, 2, 4, 5], MONDAY, s)
    expect(s.week[6]).toBe('own1')
    expect(effectiveRoutineId(s, day(MONDAY, -2), '2026-12-30')).toBe('own1')
    expect(effectiveRoutineId(s, day(MONDAY, -3), '2026-12-30')).toBe(null)
    const removed = clone(s); delete removed.week[6]; stopProgram(removed)
    expect(removed.week).toEqual({ 0: 'own2', 2: 'own1' })
    // The new plan needs that day: it comes back when the plan stops.
    started(BARBELL, [2, 4, 6], MONDAY, s)
    expect(s.week).toEqual({ 2: id(s, 'a'), 4: id(s, 'b'), 6: id(s, 'a') })
    stopProgram(s)
    expect(s.week).toEqual({ 0: 'own2', 2: 'own1', 6: 'own1' })
    const gone = started(); gone.week[6] = 'own1'; gone.routines = gone.routines.filter(r => r.id !== 'own1'); stopProgram(gone)
    expect(gone.week).toEqual({ 0: 'own2' })
  })
  it('counts the week of now, when an old plan has already ended', () => {
    const s = started()
    s.week = { 4: 'own1' }                                             // Coach or an import replaced it
    expect(programState(s, MONDAY, MONDAY)).toBe(null)
    started(LIGHTER, [1, 2, 4, 5], MONDAY, s)
    expect(s.program.before).toEqual({ 4: 'own1' })
    expect(s.routines).toHaveLength(2 + LIGHTER.routines.length)
  })
  it('makes IDs of its own when none are given', () => {
    const s = own()
    startProgram(s, BARBELL, { days: [1, 3, 5], start: MONDAY })
    expect(new Set(Object.values(s.program.routines)).size).toBe(2)
    expect(soundProgram(JSON.parse(JSON.stringify(s.program)))).toBe(true)
  })
  it('starts every plan', () => {
    for (const plan of plans) {
      const s = started(plan, Object.keys(plan.week).map(Number))
      expect(programState(s, MONDAY, MONDAY)).toMatchObject({ state: 'on', week: 1, of: plan.weeks, planned: plan.days, total: plan.days * plan.weeks })
    }
  })
})

describe('the weeks', () => {
  it('has the workouts take turns', () => {
    const s = started()
    expect(weekOf(s, MONDAY, MONDAY)).toBe('a-b-a--')
    expect(weekOf(s, day(MONDAY, 7), MONDAY)).toBe('b-a-b--')
    trainWeek(s, MONDAY)
    expect(weekOf(s, day(MONDAY, 7), day(MONDAY, 7))).toBe('b-a-b--')
    expect(weekOf(s, day(MONDAY, 14), day(MONDAY, 7))).toBe('a-b-a--')
  })
  it('gives Sunday the last workout of the week', () => {
    const s = started(BARBELL, [7, 2, 4])
    expect(s.week).toEqual({ 2: id(s, 'a'), 4: id(s, 'b'), 0: id(s, 'a') })
    expect(weekOf(s, MONDAY, MONDAY)).toBe('-a-b--a')
    train(s, day(MONDAY, 6))
    expect(programState(s, day(MONDAY, 6), day(MONDAY, 6)).week).toBe(1)
    expect(programState(s, day(MONDAY, 7), day(MONDAY, 7)).week).toBe(2)
  })
  it('does not count weeks without training', () => {
    const s = started()
    trainWeek(s, MONDAY)
    for (const n of [7, 14, 21]) expect(programState(s, day(MONDAY, n), day(MONDAY, n)).week).toBe(2)
    expect(weekOf(s, day(MONDAY, 21), day(MONDAY, 21))).toBe('b-a-b--')
  })
  it('counts a workout on another day than planned, but none of somebody else’s and none without a set', () => {
    const s = started()
    train(s, day(MONDAY, 5))
    expect(programState(s, day(MONDAY, 7), day(MONDAY, 7)).week).toBe(2)
    const other = started()
    other.workouts.push({ d: MONDAY, routineId: 'own1', entries: [{ sets: [{ done: true }] }] }, { d: MONDAY, routineId: id(other, 'a'), entries: [{ sets: [{ done: false }] }] }, { d: day(MONDAY, -3), routineId: id(other, 'a'), entries: [{ sets: [{ done: true }] }] })
    expect(programState(other, day(MONDAY, 7), day(MONDAY, 7))).toMatchObject({ week: 1, workouts: 0 })
  })
  it('starts in the middle of a week, without the days that are gone', () => {
    const wednesday = '2026-12-30', s = started(BARBELL, [1, 3, 5], wednesday)
    expect(programState(s, wednesday, wednesday)).toMatchObject({ state: 'on', week: 1, planned: 2 })
    expect(programRoutineId(s, wednesday, wednesday)).toBe(id(s, 'a'))
    expect(programState(s, MONDAY, wednesday).week).toBe(2)
    train(s, wednesday)
    expect(programState(s, MONDAY, MONDAY).week).toBe(2)                // across the new year
    const saturday = started(BARBELL, [1, 3, 5], '2027-01-02')
    expect(programState(saturday, MONDAY, '2027-01-02').week).toBe(1)    // nothing can be trained this week
  })
  it('counts this week for the days ahead only while it can still be trained', () => {
    const s = started()
    expect(programState(s, day(MONDAY, 7), day(MONDAY, 4)).week).toBe(2)
    expect(programState(s, day(MONDAY, 7), day(MONDAY, 5)).week).toBe(1)
    train(s, MONDAY)
    expect(programState(s, day(MONDAY, 7), day(MONDAY, 5)).week).toBe(2)
  })
  it('is right in the weeks around a change of the clock', () => {
    const start = '2027-03-22', s = started(BARBELL, [1, 3, 7], start)
    train(s, '2027-03-28')
    expect(programState(s, '2027-03-28', '2027-03-28').week).toBe(1)
    expect(programState(s, '2027-03-29', '2027-03-29').week).toBe(2)
    expect(programState(s, '2027-04-05', '2027-03-29').week).toBe(3)
  })
  it('has the own week before the start', () => {
    const s = started()
    expect(programState(s, '2027-01-03', '2026-12-30')).toMatchObject({ state: 'soon', week: 1, done: 0, planned: 3 })
    expect(programRoutineId(s, '2027-01-03', '2026-12-30')).toBe('own2')
    expect(programRoutineId(s, '2027-01-02', '2026-12-30')).toBe(null)
  })
  it('leaves other days of the week to the person, also after the end', () => {
    const s = started()
    s.week[6] = 'own1'
    expect(programRoutineId(s, day(MONDAY, 5), MONDAY)).toBe(undefined)
    expect(effectiveRoutineId(s, day(MONDAY, 5), MONDAY)).toBe('own1')
    expect(effectiveRoutineId(s, day(MONDAY, 7 * 30 + 5), MONDAY)).toBe('own1')
    expect(effectiveRoutineId(s, day(MONDAY, 7 * 30), MONDAY)).toBe(null)
  })
  it('lets a moved day win', () => {
    const s = started()
    s.dayPlan = { [MONDAY]: 'rest', [day(MONDAY, 1)]: id(s, 'a') }
    expect([0, 1, 2].map(n => effectiveRoutineId(s, day(MONDAY, n), MONDAY))).toEqual([null, id(s, 'a'), id(s, 'b')])
  })
  it('rests on the day of a workout somebody deleted, and does not plan it', () => {
    const s = started()
    s.routines = s.routines.filter(r => r.id !== id(s, 'b'))
    delete s.week[3]
    expect(programState(s, MONDAY, MONDAY)).toMatchObject({ state: 'on', planned: 1 })
    expect(programRoutineId(s, MONDAY, MONDAY)).toBe(id(s, 'a'))
  })
  it('leaves the other workouts on their days when the day of a deleted one stays in the week', () => {
    const s = started()
    s.routines = s.routines.filter(r => r.id !== id(s, 'b'))
    expect(weekOf(s, MONDAY, MONDAY)).toBe('a---a--')
    train(s, MONDAY)
    expect(weekOf(s, day(MONDAY, 7), day(MONDAY, 7))).toBe('--a----')
    changeDays(s, [2, 4, 6], day(MONDAY, 7))
    expect(weekOf(s, day(MONDAY, 7), day(MONDAY, 7))).toBe('---a---')
    const was = own().week; stopProgram(s)
    expect(s.week).toEqual(was)
  })
  it('never stands still because the workouts of a week were deleted', () => {
    // An older app also takes the days out of the week.
    for (const [key, left, days] of [['a', 'b', { 3: 1 }], ['b', 'a', { 1: 1, 5: 1 }]]) for (const older of [false, true]) {
      const s = started()
      s.routines = s.routines.filter(r => r.id !== id(s, key))
      if (older) s.week = Object.fromEntries(Object.entries(s.week).filter(([day]) => days[day]))
      for (let week = 0; week < BARBELL.weeks; week++) {
        const monday = day(MONDAY, 7 * week), shown = weekOf(s, monday, monday)
        expect(programState(s, monday, monday)).toMatchObject({ state: 'on', week: week + 1 })
        expect(shown).toMatch(left)
        for (let n = 0; n < 7; n++) if (shown[n] !== '-') train(s, day(monday, n), left)
      }
      expect(programState(s, day(MONDAY, 7 * BARBELL.weeks), day(MONDAY, 7 * BARBELL.weeks)).state).toBe('done')
    }
    const one = started(); one.routines = one.routines.filter(r => r.id !== id(one, 'a')); one.week = { 3: id(one, 'b') }
    expect(weekOf(one, MONDAY, MONDAY)).toBe('--b----')
  })
  it('uses the date of the phone when none is given', () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 4, 23, 50) })
    const s = started()
    expect(programState(s, MONDAY)).toMatchObject({ state: 'on', week: 1 })
    expect(effectiveRoutineId(s, MONDAY)).toBe(id(s, 'a'))
    vi.useRealTimers()
  })
})

describe('the end', () => {
  const upTo = (weeks, s = started()) => { for (let n = 0; n < weeks; n++) trainWeek(s, day(MONDAY, 7 * n)); return s }
  const LAST = day(MONDAY, 7 * 11)
  it('comes with the last workout of the last week', () => {
    const s = upTo(11)
    trainWeek(s, LAST, [0, 2])
    expect(programState(s, day(LAST, 4), day(LAST, 4))).toMatchObject({ state: 'on', week: 12, done: 2, planned: 3 })
    train(s, day(LAST, 4))
    expect(programState(s, day(LAST, 4), day(LAST, 4))).toMatchObject({ state: 'done', week: 12, workouts: 36, total: 36 })
    expect(weekOf(s, day(LAST, 7), day(LAST, 4))).toBe('-------')
  })
  it('comes after the last week, also when workouts were missed', () => {
    const s = started()
    for (let n = 0; n < 12; n++) train(s, day(MONDAY, 7 * n))
    expect(programState(s, day(LAST, 6), day(LAST, 6)).state).toBe('on')
    expect(programState(s, day(LAST, 7), day(LAST, 7))).toMatchObject({ state: 'done', workouts: 12, total: 36 })
    expect(programRoutineId(s, day(LAST, 7), day(LAST, 7))).toBe(null)
  })
  it('starts again on the same day without counting that day twice, with the swapped exercises', () => {
    const s = upTo(12), friday = day(LAST, 4), ids = { ...s.program.routines }
    swapExercise(s, ids.a, 0, { id: '0739', autoWeight: true, level: 'intermediate' })
    startProgram(s, BARBELL, { days: [1, 3, 5], start: friday })
    expect(s.program).toMatchObject({ start: day(friday, 1), routines: ids, before: own().week })
    expect(s.routines.find(r => r.id === ids.a).ex[0].id).toBe('0739')
    expect(s.routines).toHaveLength(4)
    expect(s.workouts).toHaveLength(36)
    expect(programState(s, day(LAST, 7), day(LAST, 7))).toMatchObject({ state: 'on', week: 1, workouts: 0 })
    startProgram(s, BARBELL, { days: [1, 3, 5], start: day(LAST, 7) })
    expect(s.program.start).toBe(day(LAST, 7))
    stopProgram(s)
    expect([s.week, s.routines]).toEqual([own().week, own().routines])
  })
})

describe('changing it', () => {
  it('moves the workouts to other days and forgets what was moved from today on', () => {
    const s = started()
    s.week[6] = 'own1'
    s.dayPlan = { [day(MONDAY, -7)]: 'rest', [day(MONDAY, 2)]: 'rest', [day(MONDAY, 3)]: id(s, 'b') }
    changeDays(s, [7, 2, 4], MONDAY)
    expect(s.week).toEqual({ 2: id(s, 'a'), 4: id(s, 'b'), 0: id(s, 'a'), 6: 'own1' })
    expect(s.dayPlan).toEqual({ [day(MONDAY, -7)]: 'rest' })
  })
  it('starts today with a workout, also on a day without one', () => {
    const s = started()
    startToday(s, '2026-12-30')
    expect([s.program.start, s.dayPlan]).toEqual(['2026-12-30', {}])
    expect(effectiveRoutineId(s, '2026-12-30', '2026-12-30')).toBe(id(s, 'a'))
    const other = own(); other.dayPlan = { '2026-12-31': 'own1' }
    const was = clone(other)
    started(BARBELL, [1, 3, 5], MONDAY, other)
    startToday(other, '2026-12-31')
    expect(effectiveRoutineId(other, '2026-12-31', '2026-12-31')).toBe(id(other, 'a'))
    stopProgram(other)
    expect(other).toEqual(was)
  })
  // What is really trained in the days after the start, when nothing is missed: a letter for each day.
  const letters = (s, from, days = 16) => Array.from({ length: days }, (_, n) => {
    const today = day(from, n), routineId = effectiveRoutineId(s, today, today), key = Object.keys(s.program.routines).find(k => s.program.routines[k] === routineId)
    if (key) train(s, today, key)
    return key ? 'abcdefg'[Object.keys(s.program.routines).indexOf(key)] : '-'
  }).join('')
  it('never has the same workout two days running, on whatever day it starts', () => {
    for (const plan of plans) for (let n = 0; n < 7; n++) for (const now of [true, false]) {
      const today = day(MONDAY, n), s = started(plan, Object.keys(plan.week).map(Number), now ? day(MONDAY, 7) : today, { ...own(), week: {} })
      if (now) startToday(s, today)
      expect(s.week).toEqual(Object.fromEntries(Object.entries(plan.week).map(([d, key]) => [d % 7, id(s, key)])))   // for older apps
      const seen = letters(s, today), trained = seen.replaceAll('-', '')
      expect(seen, `${plan.id}, day ${n}`).not.toMatch(/([a-z])\1/)
      if (now) expect(seen[0]).not.toBe('-')
      if (plan.alternate) expect(trained).toBe('abababababab'.slice(0, trained.length))
    }
  })
  it('moves the next workout to today and keeps the free day after it', () => {
    const from = n => { const s = started(BARBELL, [1, 3, 5], day(MONDAY, 7)); startToday(s, day(MONDAY, n)); return s }
    expect([0, 1, 2, 3, 4, 5, 6].map(n => letters(from(n), day(MONDAY, n), 9))).toEqual(['a-b-a--b-', 'a--b--a-b', 'a-b--a-b-', 'a---b-a-b', 'a--b-a-b-', 'a---b-a--', 'a--b-a--b'])
    // Days and what was moved: a day of the plan that is a rest day already is not the next one.
    const s = started(BARBELL, [1, 3, 5]); s.dayPlan = { [MONDAY]: 'rest', [day(MONDAY, 1)]: id(s, 'a') }
    startToday(s, '2026-12-31')
    expect(s.dayPlan['2027-01-01']).toBe('rest')
    const days = started(BARBELL, [1, 3, 5], day(MONDAY, 2)); changeDays(days, [2, 4, 6], day(MONDAY, 2))
    expect(days.week).toEqual({ 2: id(days, 'a'), 4: id(days, 'b'), 6: id(days, 'a') })
    const was = own(), back = started(BARBELL, [1, 3, 5], MONDAY, clone(was)); startToday(back, '2027-01-02'); stopProgram(back)
    expect(back).toEqual(was)
  })
  it('swaps an exercise and keeps its sets, reps, rest and pair', () => {
    const s = started(), routine = s.routines.find(r => r.id === id(s, 'a'))
    routine.ex[1].sg = 'p'
    swapExercise(s, routine.id, 1, { id: '0662', why: 'On the floor.' })
    expect(routine.ex[1]).toEqual({ id: '0662', sets: 4, reps: 5, restSec: 150, left: 2, sg: 'p', mode: 'reps', prog: 'double', why: 'On the floor.' })
    swapExercise(s, routine.id, 99, { id: '0662' })
    expect(routine.ex).toHaveLength(5)
  })
})

describe('the sets of a week', () => {
  const inWeek = (plan, week, ex) => {
    const s = started(plan, Object.keys(plan.week).map(Number))
    if (ex) s.routines.at(-1).ex = ex
    for (let n = 1; n < week; n++) train(s, day(MONDAY, 7 * (n - 1)), plan.routines[0].id)
    const monday = day(MONDAY, 7 * (week - 1))
    expect(programState(s, monday, monday).week).toBe(week)
    return exercisesFor(s, s.routines.at(-1), monday, monday)
  }
  const EX = [{ id: '1', mode: 'reps', sets: 3, reps: 8, restSec: 180, left: 2 }, { id: '2', mode: 'reps', sets: 1, reps: 8, restSec: 60, left: 1 }, { id: '3', mode: 'time', sets: 3, sec: 20, most: 40, restSec: 60 }, { id: '4', mode: 'cardio', min: 15 }]
  it('are about half in a lighter week, with more left', () => {
    expect(inWeek(LIGHTER, 6, EX)).toEqual([{ ...EX[0], sets: 2, left: 4, light: true }, { ...EX[1], sets: 1, left: 4, light: true }, { ...EX[2], sets: 2, light: true }, EX[3]])
    expect(programState(started(LIGHTER, [1, 2, 4, 5]), MONDAY, MONDAY).light).toBe(false)
  })
  it('get the extra ones of a phase only for the main exercises', () => {
    const plan = by('advanced-gym-strength-4')
    expect(inWeek(plan, 2, EX).map(e => e.sets)).toEqual([3, 1, 3, undefined])
    expect(inWeek(plan, 7, EX).map(e => e.sets)).toEqual([4, 1, 3, undefined])
  })
  it('leave 3 or more in all exercises when the phase says so', () => {
    expect(inWeek(BARBELL, 1, EX).map(e => e.left)).toEqual([3, 3, undefined, undefined])
    expect(inWeek(BARBELL, 3, EX).map(e => e.left)).toEqual([2, 1, undefined, undefined])
  })
  it('keep a pair equal', () => {
    const pair = [{ ...EX[1], sets: 3, sg: 'p' }, { ...EX[0], sg: 'p' }, { ...EX[0], sg: 'q' }, { ...EX[1], sets: 3, sg: 'q' }]
    for (const week of [2, 6, 7]) { const sets = inWeek(by('advanced-gym-strength-4'), week, pair).map(e => e.sets); expect([sets[0], sets[2]]).toEqual([sets[1], sets[3]]) }
  })
  it('are the plain ones for any other workout', () => {
    const s = started(), mine = { id: 'own1', ex: EX }
    expect(exercisesFor(s, mine, MONDAY, MONDAY)).toBe(EX)
    expect(exercisesFor(own(), mine, MONDAY, MONDAY)).toBe(EX)
    expect(exercisesFor(own(), null, MONDAY, MONDAY)).toEqual([])
  })
})

describe('broken data', () => {
  const odd = [undefined, null, 0, 7, '', 'x', [], {}, [null], [[]], { a: 1 }, { a: null }, [{}], NaN, '2027-13-45', -1, 1e9, true]
  it('is the same as no plan, and never throws', () => {
    const good = started()
    for (const key of Object.keys(good.program)) for (const value of odd) {
      const s = clone(good); s.program[key] = value
      for (const iso of ['2026-12-30', MONDAY, day(MONDAY, 400)]) {
        const state = programState(s, iso, MONDAY)
        expect(state === null || soundProgram(s.program)).toBe(true)
        programRoutineId(s, iso, MONDAY); exercisesFor(s, s.routines[2], iso, MONDAY); effectiveRoutineId(s, iso, MONDAY)
      }
      changeDays(clone(s), [1, 2, 3]); startToday(clone(s), '2026-12-30'); stopProgram(clone(s)); started(LIGHTER, [1, 2, 4, 5], MONDAY, s)
      expect(programState(s, MONDAY, MONDAY)?.state).toBe('on')
    }
    for (const program of odd) expect(programState({ ...good, program }, MONDAY, MONDAY)).toBe(null)
    for (const key of ['routines', 'week', 'workouts']) for (const value of odd) expect(() => programState({ ...good, [key]: value }, MONDAY, MONDAY)).not.toThrow()
  })
})
