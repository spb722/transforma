import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import file from './lib/ready-plans.json'
import { startProgram } from './lib/ready-plans.js'
import { beginWorkout, dayOverrideSheet } from './sheets.jsx'

// beginWorkout and the sheet of a day, for somebody with a ready-made plan.
const state = vi.hoisted(() => ({ S: {}, sheet: null }))
vi.mock('./store/useStore.js', () => ({ useStore: Object.assign(selector => selector({ S: state.S }), { getState: () => ({ S: state.S, update: change => change(state.S) }) }) }))
vi.mock('./store/useUI.js', () => ({ useUI: Object.assign(() => null, { getState: () => ({ stopRest() {}, toast() {}, openSheet(render) { state.sheet = render } }) }) }))
vi.mock('./store/useCoachingStore.js', () => ({ useCoachingStore: () => null }))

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
