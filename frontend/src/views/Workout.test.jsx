import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import Workout from './Workout.jsx'
import { Check } from '../components/ui.jsx'

const state = vi.hoisted(() => ({ S: {}, workspace: null }))
vi.mock('../store/useStore.js', () => ({ useStore: selector => selector({ S: state.S, update: () => {} }) }))
vi.mock('../store/useUI.js', () => ({ useUI: selector => selector ? selector({ work: null }) : {} }))
vi.mock('../store/useCoachingStore.js', () => ({ useCoachingStore: selector => selector({ ownWorkspace: state.workspace }) }))
vi.mock('../components/Media.jsx', () => ({ default: () => 'BIG PICTURE', Thumb: () => null }))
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
    expect(names).toHaveLength(2 * 10 + 1)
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
    for (const text of ['Add set', 'Remove set', 'Add exercise', 'Swap exercise', 'Remove exercise', 'Discard workout']) expect(html).not.toContain(text)
    expect(html).toContain('Set 1: Log set')
  })
  it('shows the target of the trainer once: in the row, and under it when the row was changed', () => {
    const target = { mode: 'reps', restSec: 90, sets: [{ weight: 40, reps: 8 }, { weight: 40, reps: 8 }] }, html = (sets, more) => { state.S.active = active('reps', [], { assignedSessionId: 's1', entries: [{ id: '0025', target: { ...target, ...more }, sets }] }); return render() }
    const same = { w: 40, r: 8, done: false }
    expect(html([same, same])).toContain('90 s rest'); expect(html([same, same])).not.toMatch(/Prescribed targets|Target:/)
    expect(html([{ ...same, w: 42.5 }, same]).match(/Target: [^<]*/g)).toEqual(['Target: 40 kg × 8 reps'])
    expect(html([same, same], { notes: 'Slowly' })).toContain('Slowly')
  })
  it('says how far it is: the time, one part for every set, and the number', () => {
    const of = (done, open) => { state.S.active = active('reps', [...Array(done).fill({ w: 50, r: 8, done: true }), ...Array(open).fill({ w: 50, r: 8, done: false })]); return render().match(/class="wprog">.*?<\/div>/)[0] }
    const html = of(3, 6)
    expect([html.match(/<i/g).length, html.match(/<i class="on"/g).length]).toEqual([9, 3]); expect(html).toContain('0:00'); expect(html).toContain('3 of 9 sets')
  })
  const wide = html => [...html.matchAll(/logset[^>]*aria-label="([^"]*)"/g)].map(match => match[1])
  it('gives the wide button to the next open set alone', () => {
    const [open, done] = [{ w: 50, r: 8, done: false }, { w: 50, r: 8, done: true }], entry = (sets, sg = 'x') => ({ id: '0025', sg, target: { mode: 'reps' }, sets })
    state.S.active = active('reps', [done, open, open]); expect(wide(render())).toEqual(['Set 2: Log set'])
    state.S.active = active('reps', [done]); expect(wide(render())).toEqual([])
    state.S.active = active('time', [{ sec: 45, w: 0, done: false }]); expect(wide(render())).toEqual(['Set 1: Start set'])
    const pair = (a, b) => { state.S.active = active('reps', [], { entries: [entry(a), entry(b)] }); const html = render(); return [wide(html).length, html.indexOf('logset') > html.indexOf('ss-amp')] }
    expect(pair([open, open], [open, open])).toEqual([1, false]); expect(pair([done, open], [open, open])).toEqual([1, true]); expect(pair([done, open], [done, open])).toEqual([1, false])
  })
  it('starts with the small picture, also where the old standard is stored, and remembers a big one', () => {
    state.S.active = active('reps', [{ w: 50, r: 8, done: false }])
    for (const [stored, big] of [['full', false], ['mini', false], ['big', true]]) { state.S.gifSize = stored; const html = render(); expect(html.includes('BIG PICTURE')).toBe(big); expect(html).toContain(`aria-expanded="${big}"`); expect(html).toContain(big ? 'Minimize' : 'Watch in 3D') }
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
  it('tells a client on a rest day what comes next', () => {
    const later = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10)
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, workout: { content: { days: [] } }, occurrences: [{ id: 'o', scheduledDate: later, originalDate: later, state: 'scheduled', prescription: { dayName: 'Push Day', exercises: [] } }] }
    const text = render().replace(/<[^>]*>/g, ' ')
    expect(text).toMatch(/Rest day\s+Next: \w{3}.* · Push Day/)
  })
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
    expect(html).toContain('Stop when you could do 3 more'); expect(html).toContain('The main lift of the day.'); expect(html).toContain('After set 1: how many more could you do?'); expect(html).not.toContain('Log set')
  })
  it('asks no such thing without a number to leave', () => {
    workout({ mode: 'reps', reps: 10 })
    const html = render()
    expect(html).not.toContain('Stop when'); expect(html).not.toContain('how many more could you do')
  })
})
