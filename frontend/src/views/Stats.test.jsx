import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import Stats from './Stats.jsx'

const state = vi.hoisted(() => ({ S: {} }))
vi.mock('../store/useStore.js', () => ({ useStore: Object.assign(selector => selector({ S: state.S }), { getState: () => ({ S: state.S }) }) }))
vi.mock('../store/useUI.js', () => ({ useUI: Object.assign(() => null, { getState: () => ({}) }) }))
vi.mock('../store/useCoachingStore.js', () => ({ useCoachingStore: Object.assign(() => null, { getState: () => ({}) }) }))
const text = () => renderToStaticMarkup(<MemoryRouter><Stats /></MemoryRouter>).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')

it('opens with the progress of an exercise, counts whole sets and ends with the weight', () => {
  state.S = { unit: 'kg', routines: [], workouts: [], bodyweight: [], exWeights: {}, customEx: [] }
  expect(text()).toMatch(/^ Stats Exercise progress Finish your first workout .* Body weight Goal Log No entries yet/)
  const today = new Date().toLocaleDateString('sv')
  state.S.workouts = [{ id: 'w', d: today, start: Date.now(), end: Date.now(), name: 'Push', entries: [{ id: '0025', sets: [{ done: true, w: 40, r: 8 }] }] }]
  state.S.bodyweight = [{ d: today, w: 78.4, t: Date.now() }]
  expect(text()).toMatch(/^ Stats Exercise progress Exercise Barbell bench press .*Activity .*Body weight .*78.4 kg .*Recent workouts .*Push/)
  expect(text()).toContain(' 1 set '); expect(text()).not.toMatch(/\d\.\d sets|This month|Week streak/)
})
