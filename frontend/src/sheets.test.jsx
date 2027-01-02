import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import file from './lib/ready-plans.json'
import { startProgram } from './lib/ready-plans.js'
import { beginWorkout, bwSheet, calendarSheet, dayAssignSheet, dayOverrideSheet, exConfigSheet, finishWorkout, goalSheet, lowReps } from './sheets.jsx'

// beginWorkout and the sheet of a day, for somebody with a ready-made plan.
const state = vi.hoisted(() => ({ S: {}, sheet: null }))
vi.mock('./store/useStore.js', () => ({ useStore: Object.assign(selector => selector({ S: state.S }), { getState: () => ({ S: state.S, update: change => change(state.S) }) }) }))
vi.mock('./store/useUI.js', () => ({ useUI: Object.assign(() => null, { getState: () => ({ stopRest() {}, stopWork() {}, toast() {}, openSheet(render) { state.sheet = render } }) }) }))
vi.mock('./store/useCoachingStore.js', () => ({ useCoachingStore: Object.assign(() => null, { getState: () => ({}) }) }))

const start = (id, days) => startProgram(state.S, file.plans.find(plan => plan.id === id), { days, start: '2027-01-04' })
const did = (key, d, entries) => state.S.workouts.push({ id: d, d, routineId: state.S.program.routines[key], entries: entries || [{ id: '0043', sets: [{ done: true, w: 40, r: 8 }] }] })
const on = (month, day) => vi.setSystemTime(new Date(2027, month - 1, day, 12))
const begin = key => { beginWorkout(state.S.program.routines[key], null); return state.S.active.entries }

beforeEach(() => {
  vi.useFakeTimers(); on(1, 4)
  state.S = { unit: 'kg', restSec: 90, routines: [], week: {}, dayPlan: {}, workouts: [], exWeights: {}, bodyweight: [], customEx: [], active: null, program: null }
})

it('asks for no weight in the first workout, and says how to find it', () => {
  start('beginner-gym-full-body-3', [1, 3, 5])
  const first = begin('a').find(entry => entry.target.autoWeight)
  expect(first.sets.every(set => set.w === 0)).toBe(true)
  expect(first.plan.why).toEqual(['First time: pick a weight you can lift easily.'])
})
it('finds the first weight from the last time', () => {
  start('beginner-gym-full-body-3', [1, 3, 5])
  const { id, target } = begin('a').find(entry => entry.target.autoWeight)
  did('a', '2027-01-04', [{ id, target, sets: Array.from({ length: target.sets }, () => ({ done: true, w: 40, r: target.reps, rir: 4 })) }]); on(1, 8)
  const [set] = begin('a').find(entry => entry.id === id).sets
  expect(set.w).toBeGreaterThan(40)
})
it('gives half the sets in a lighter week, and keeps pairs together', () => {
  start('intermediate-gym-upper-lower-4', [1, 2, 4, 5])
  const usual = begin('a').map(entry => entry.sets.length)
  for (const day of ['01-04', '01-11', '01-18', '01-25', '02-01']) did('a', `2027-${day}`)
  on(2, 8)
  const light = begin('a')
  expect(light.map(entry => entry.sets.length)).toEqual(state.S.routines[0].ex.map(ex => Math.ceil(ex.sets / 2)))
  expect(light.length).toBe(usual.length); expect(light[0].target.left).toBe(4)
  expect(light.map(entry => entry.sg)).toEqual(state.S.routines[0].ex.map(ex => ex.sg))
})
it('starts with the weight that was typed when there is no last time', () => {
  start('beginner-gym-full-body-3', [1, 3, 5])
  const typed = state.S.routines[0].ex[0]; typed.weight = 60
  const [first, second] = begin('a')
  expect(first.sets.map(set => set.w)).toEqual([60, 0, 0]); expect(first.plan.why[0]).not.toContain('pick a weight')
  expect(second.sets[0].w).toBe(0)
  did('a', '2027-01-04', [{ id: typed.id, target: first.target, sets: first.sets.map(set => ({ ...set, done: true, w: 40, rir: 3 })) }]); on(1, 8)
  expect(begin('a')[0].sets[0].w).toBeLessThan(50)
})
it('the sheet of a day has buttons for the keyboard, each with one thing to do', () => {
  state.S.routines = [{ id: 'mine', name: 'Mine', ex: [] }]; state.S.dayPlan['2027-01-04'] = 'mine'; dayOverrideSheet('2027-01-04')
  const html = renderToStaticMarkup(state.sheet(() => {})); expect(html.match(/<button type="button" class="item"/g)).toHaveLength(3); expect(html).not.toMatch(/<div class="item"/)
})
it('an exercise can be swapped before its picture, and a note stands over Save', () => {
  exConfigSheet({ id: '0739', n: 'leg press', gif: 'x', bp: 'upper legs', tg: 'quads', eq: 'barbell' }, { id: '0739', sets: 3, reps: 8, mode: 'reps' }, () => {}, null, null, undefined, () => {}, ({ sets }) => `note ${sets}`)
  const html = renderToStaticMarkup(state.sheet(() => {})); expect(html.indexOf('Swap exercise')).toBeGreaterThan(0); expect(html.indexOf('Swap exercise')).toBeLessThan(html.indexOf('exmedia')); expect(html).toMatch(/note 3<\/p><button[^>]*>.*Save/)
})
it('leaves the weights of own workouts alone', () => {
  state.S.routines = [{ id: 'mine', name: 'Mine', ex: [{ id: '0025', sets: 3, reps: 8, weight: 60 }] }]
  beginWorkout('mine', null)
  expect(state.S.active.entries[0].sets.map(set => set.w)).toEqual([60, 60, 60])
  expect(state.S.active.entries[0].plan.kind).toBe('first')
})
it('names the workout of the right week in the sheet of a day', () => {
  start('beginner-gym-full-body-3', [1, 3, 5]); did('a', '2027-01-04'); on(1, 11)
  dayOverrideSheet('2027-01-11')
  expect(renderToStaticMarkup(state.sheet(() => {})).replace(/<[^>]*>/g, ' ')).toMatch(/Weekly plan:\s+Full body B/)
})
const sheet = () => renderToStaticMarkup(state.sheet(() => {})).replace(/<[^>]*>/g, ' ')
it('a day of the week offers no workout of the plan, but the way to its days', () => {
  state.S.routines = [{ id: 'mine', name: 'Mine', ex: [] }]
  dayAssignSheet(2); expect(sheet()).toContain('Mine'); expect(sheet()).not.toContain('Change my days')
  start('beginner-gym-full-body-3', [1, 3, 5])
  dayAssignSheet(2); expect(sheet()).toContain('Mine'); expect(sheet()).not.toContain('Full body'); expect(sheet()).toContain('Change my days')
})
it('adds no lower number of reps to an exercise of a plan that has none', () => {
  expect(lowReps({ reps: 5, left: 2 })).toBe(null)
  expect(lowReps({ reps: 5, left: 2, repsMin: 3 })).toBe(3)
  expect(lowReps({ reps: 10 })).toBe(8)
  expect(lowReps({ reps: 2 })).toBe(1)
})
// `lists`: the sets of each exercise as [weight, reps, open]. Gives what the summary says, and the workout that was kept.
const finish = (lists, more) => {
  state.S.active = { id: 'w' + state.S.workouts.length, d: '2027-01-04', start: Date.now(), name: 'Push', cur: 0, entries: lists.map(([id, ...sets]) => ({ id, topW: 500, asked: true, sets: sets.map(([w, r, open]) => ({ w, r, done: !open })), ...more })) }
  finishWorkout(); if (state.S.active) renderToStaticMarkup(state.sheet(() => {}))
  return state.S.active ? null : [renderToStaticMarkup(state.sheet(() => {})).replace(/<svg.*?<\/svg>/g, svg => /<textPath[^>]*>(.*?)</.exec(svg)?.[1] || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), state.S.workouts.at(-1)]
}
it('a record in the summary beat something, and an exercise has one line, not two', () => {
  const [first, kept] = finish([['0025', [57.5, 8]], ['0027', [40, 8]], ['0043', [60, 15]]])
  expect(first).toMatch(/3 SETS Workout complete! .*3 of 3 sets .*What you/); expect(first).not.toContain('Before:'); expect(kept.prs).toEqual(['0025', '0027', '0043'])
  const [next, then] = finish([['0025', [57.5, 9]], ['0025', [62.5, 8]], ['0025', [60, 8]], ['0027', [40, 10]], ['0043', [60, 8]]])
  expect(next).toMatch(/62.5 KG Workout complete! 62.5 kg Your best barbell bench press. Before: 57.5 kg .*barbell bent over row Estimated 1RM · Before: 50.7 kg 53.3 kg What you/); expect(then.prs).toEqual(['0025', '0025'])
})
it('an estimate is said as one, and never stands on the plate', () => {
  finish([['0025', [60, 8]]])
  expect(finish([['0025', [60, 9]]])[0]).toMatch(/1 SET Workout complete! 78 kg Estimated 1RM · barbell bench press. Before: 76 kg/)
})
it('a workout keeps how many sets it had, also those of exercises left out', () => {
  finish([['0025', [50, 8], [50, 8, true]], ['0027', [40, 8, true]]]); state.sheet(() => {}).props.onConfirm()
  const kept = state.S.workouts.at(-1)
  expect(kept.entries).toHaveLength(1); expect(kept.total).toBe(3)
})
it('the next starting weight is the heaviest set lifted, not one confirmed before the update', () => {
  const [, { entries: [entry] }] = finish([['0025', [50, 8], [52.5, 6]]])
  expect(entry.topW).toBe(null); expect(state.S.exWeights['0025'].w).toBe(52.5)
})
it('minus and plus wait until a weight is known, so that nobody saves one that is not theirs', () => {
  const off = () => [() => bwSheet({ required: true }), goalSheet].map(open => { open(); return (renderToStaticMarkup(state.sheet(() => {})).match(/class="bw-pm" disabled/g) || []).length })
  expect(off()).toEqual([2, 2])
  state.S.bodyweight = [{ d: '2026-12-20', w: 80, t: 1 }]; expect(off()).toEqual([0, 0])
})
it('the calendar opens in a month with a workout, and sums it up', () => {
  state.S.workouts.push({ id: 'w', d: '2027-01-04', entries: [] }); Object.assign(state.S.workouts[0], { start: 0, end: 48 * 6e4, vol: 2868 })
  calendarSheet('2027-01-04')
  expect(renderToStaticMarkup(state.sheet(() => {}))).toContain('1 workout · 48 min')
})
