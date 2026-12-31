import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import Workout from './Workout.jsx'
import { Check } from '../components/ui.jsx'

const state = vi.hoisted(() => ({ S: {}, workspace: null }))
vi.mock('../store/useStore.js', () => ({ useStore: selector => selector({ S: state.S, update: () => {} }) }))
vi.mock('../store/useUI.js', () => ({ useUI: selector => selector ? selector({ work: null }) : {} }))
vi.mock('../store/useCoachingStore.js', () => ({ useCoachingStore: selector => selector({ ownWorkspace: state.workspace }) }))
vi.mock('../components/Media.jsx', () => ({ default: () => null }))
vi.mock('../sheets.jsx', () => Object.fromEntries(['startFlow', 'beginAssignedWorkout', 'exercisePicker', 'exConfigSheet', 'exerciseDetailSheet', 'finishWorkout', 'confirmSheet'].map(name => [name, () => {}])))

const base = { unit: 'kg', routines: [], week: {}, dayPlan: {}, workouts: [], exWeights: {}, active: null }
const render = () => renderToStaticMarkup(<MemoryRouter><Workout /></MemoryRouter>)
const active = (mode, sets, extra = {}) => ({ id: 'a', name: 'Push day', start: 0, cur: 0, entries: [{ id: '0025', target: { mode }, sets }], ...extra })
const controls = html => [...html.matchAll(/<(?:button|input)[^>]*>/g)].map(match => match[0])

beforeEach(() => { state.S = { ...base }; state.workspace = null })

describe('set controls', () => {
  it('names every control with its set number and column', () => {
    state.S.effort = 'rir'
    state.S.active = active('reps', [{ w: 50, r: 8, done: false }, { w: 102.5, r: 8, done: true }])
    const html = render()
    for (const name of ['Set 1: Weight (kg)', 'Set 1: lower Weight (kg)', 'Set 2: raise Weight (kg)', 'Set 2: Reps', 'Set 1: lower Reps', 'Set 2: RIR', 'Set 2: raise RIR', 'Set 2 done']) {
      expect(html).toContain(`aria-label="${name}"`)
    }
    const names = controls(html).map(tag => tag.match(/aria-label="([^"]*)"/)?.[1]).filter(name => name?.startsWith('Set '))
    expect(names).toHaveLength(2 * 10)
    expect(new Set(names).size).toBe(names.length)
  })
  it('names the timed start button too', () => {
    state.S.active = active('time', [{ sec: 45, w: 0, done: false }])
    const html = render()
    expect(html).toContain('aria-label="Set 1: Seconds"')
    expect(html).toContain('aria-label="Set 1: raise Weight (kg)"')
    expect(html).toContain('aria-label="Set 1: Start set"')
  })
  it('keeps the set structure locked in a coached workout', () => {
    state.S.active = active('reps', [{ w: 50, r: 8, done: false }])
    expect(render()).toContain('Add set')
    state.S.active = active('reps', [{ w: 50, r: 8, done: false }], { assignedSessionId: 's1' })
    const html = render()
    for (const text of ['Add set', 'Remove set', 'Add exercise']) expect(html).not.toContain(text)
  })
})

describe('checkbox', () => {
  it('takes an accessible name', () => {
    expect(renderToStaticMarkup(<Check checked label="Set 1 done" onChange={() => {}} />)).toContain('aria-label="Set 1 done"')
  })
})

describe('the way on from an exercise', () => {
  const [open, done] = [false, true].map(done => ({ sets: [{ w: 50, r: 8, done }] })), way = (cur, ...entries) => {
    state.S.active = active('reps', [], { cur, entries: entries.map((entry, i) => ({ id: ['0025', '0043', '0027'][i], ...entry })) })
    const [foot] = render().match(/<div class="wfoot">.*?<\/div>/), buttons = [...foot.matchAll(/<button.*?<\/button>/g)].map(([one]) => [one.replace(/<[^>]*>/g, ''), /btn primary/.test(one) ? 'green' : 'grey', ...(/disabled/.test(one) ? ['off'] : [])].join(' '))
    return buttons[1]
  }
  it('is green once the exercise is done, also when only an earlier one is open', () => {
    expect(way(0, open, open)).toBe('Next grey'); expect(way(0, done, open)).toBe('Next green')
    expect(way(1, open, open)).toBe('Next grey off'); expect(way(1, open, done)).toBe('Next green')
  })
  it('waits for both halves of a superset', () => {
    expect(way(0, { ...done, sg: 'x' }, { ...open, sg: 'x' }, open)).toBe('Next grey'); expect(way(0, { ...done, sg: 'x' }, { ...done, sg: 'x' }, open)).toBe('Next green')
  })
  it('is the end when everything is done, and then the only green button', () => {
    expect(way(0, done, done)).toBe('Finish workout green'); expect(way(0, done)).toBe('Finish workout green')
    expect(render().match(/btn primary/g)).toHaveLength(1); expect(render()).not.toContain('early')
  })
})

describe('start screen', () => {
  const button = (html, text) => controls(html.slice(0, html.indexOf(text))).pop()
  it('leads with starting now when there is no plan', () => {
    const html = render()
    expect(button(html, 'Start without a plan')).toContain('btn primary')
    expect(html).toContain('Pick exercises as you go')
    expect(button(html, 'Make a weekly plan')).not.toContain('primary')
    expect(html.indexOf('Start without a plan')).toBeLessThan(html.indexOf('Make a weekly plan'))
    expect(html).not.toContain('Build a plan first')
  })
  it('keeps the plan first for people who have one', () => {
    state.S.routines = [{ id: 'r1', name: 'Push Day', ex: [] }]
    const html = render()
    expect(button(html, 'Start without a plan')).not.toContain('primary')
  })
})

describe('an exercise of a ready-made plan', () => {
  const target = { mode: 'reps', reps: 10, repsMin: 8, restSec: 90, left: 3, autoWeight: true, why: 'The main lift of the day.' }
  const workout = target => { state.S.active = { id: 'a', name: 'Full body A', start: 0, cur: 0, entries: [{ id: '0025', target, sets: [{ w: 40, r: 8, done: false }] }] } }
  it('says when to stop, and asks how many more were possible', () => {
    workout(target)
    const html = render()
    expect(html).toContain('Stop when you could do 3 more'); expect(html).toContain('The main lift of the day.'); expect(html).toContain('After set 1: how many more could you do?')
  })
  it('asks no such thing without a number to leave', () => {
    workout({ mode: 'reps', reps: 10 })
    const html = render()
    expect(html).not.toContain('Stop when'); expect(html).not.toContain('how many more could you do')
  })
})
