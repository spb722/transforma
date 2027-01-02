import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import file from '../lib/ready-plans.json'
import { swapDays } from '../lib/own-swap.js'
import { startProgram, startToday } from '../lib/ready-plans.js'
import Home from './Home.jsx'
import Plan from './Plan.jsx'
import { MyPlan } from './ReadyPlans.jsx'

const state = vi.hoisted(() => ({ S: {}, workspace: null, bootstrap: null, starting: null, error: null }))
vi.mock('../store/useStore.js', () => ({ useStore: Object.assign(selector => selector({ S: state.S, user: { id: 'a', name: 'Asha' }, config: null, update: () => {} }), { getState: () => ({ S: state.S }) }) }))
vi.mock('../store/useCoachingStore.js', () => ({ useCoachingStore: selector => selector({ ownWorkspace: state.workspace, bootstrap: state.bootstrap, error: state.error }) }))
vi.mock('../store/useUI.js', () => ({ useUI: Object.assign(selector => selector({ starting: state.starting }), { getState: () => ({ toast() {} }) }) }))
vi.mock('../lib/sync-badge.js', () => ({ useSyncBadge: () => '' }))
vi.mock('../lib/plans-file.js', async () => { const { default: { plans } } = await import('../lib/ready-plans.json'); return { usePlans: () => ({ plans }), loadPlans: () => {} } })
vi.mock('../sheets.jsx', () => new Proxy({ __esModule: true }, { get: (_, name) => name === 'then' ? undefined : () => {}, has: () => true }))
vi.mock('../components/LineChart.jsx', () => ({ default: () => null }))

const planOf = id => file.plans.find(plan => plan.id === id)
const FULL_BODY = 'beginner-gym-full-body-3'
const text = page => renderToStaticMarkup(<MemoryRouter>{page}</MemoryRouter>).replaceAll('&#x27;', "'").replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
const on = (y, m, d) => vi.setSystemTime(new Date(y, m - 1, d, 12))
const start = (id, days = [1, 3, 5], from = '2027-01-04') => startProgram(state.S, planOf(id), { days, start: from })
const did = (key, d) => state.S.workouts.push({ id: d, d, routineId: state.S.program.routines[key], name: 'x', start: 0, end: 1, entries: [{ id: '0025', sets: [{ done: true, w: 40, r: 8 }] }] })
const log = (d, done) => state.S.workouts.push({ id: d, d, name: 'x', start: 0, end: 1, entries: [{ id: '0025', sets: [{ done, w: 40, r: 8 }] }] })
const own = { id: 'mine', name: 'Swimming', ex: [] }

beforeEach(() => {
  vi.useFakeTimers()
  on(2026, 12, 30)
  state.workspace = state.bootstrap = state.starting = state.error = null
  state.S = { unit: 'kg', routines: [], week: {}, dayPlan: {}, workouts: [], exWeights: {}, bodyweight: [], customEx: [], active: null, program: null, planAnswers: null }
})

describe('Home without a plan', () => {
  it('offers the questions, the list, the trainer and training without a plan', () => {
    const html = text(<Home />)
    for (const words of ['What will you train?', 'Find my plan', 'See all plans', 'I have a trainer', 'Train without a plan']) expect(html).toContain(words)
    for (const words of ['Rest day', 'This week', 'so far', 'Body weight']) expect(html).not.toContain(words)
  })
  it('offers no plan of its own while nobody knows whether there is a trainer', () => {
    state.error = new TypeError('no connection')
    expect(text(<Home />)).not.toMatch(/Find my plan|I have a trainer/); expect(text(<Home />)).toMatch(/Train without a plan.*Ready-made plans/)
    state.error = { status: 404 }; expect(text(<Home />)).toContain('Find my plan')        // a server without coaching
  })
  it('shows a number, the weight and the week as soon as they say something', () => {
    state.S.bodyweight = [{ d: '2026-12-30', w: 80, t: 1 }]
    expect(text(<Home />)).toContain('Body weight'); expect(text(<Home />)).not.toContain('so far')
    log('2026-12-29', false); expect(text(<Home />)).not.toContain('so far')
    log('2026-12-30', true); for (const words of ['so far', 'This week']) expect(text(<Home />)).toContain(words)
  })
  it('ends with the weeks in a row, the workouts and the weight', () => {
    log('2026-12-30', true); state.S.bodyweight = [{ d: '2026-12-29', w: 78.4, t: 1 }]
    expect(text(<Home />)).toMatch(/1 workout so far Body weight 78.4 kg $/); expect(text(<Home />)).not.toContain('in a row')
    log('2026-12-22', true); state.S.targetW = 77
    expect(text(<Home />)).toMatch(/2 weeks in a row 2 workouts so far Body weight Goal 77 kg 78.4 kg $/)
    state.S.bodyweight = []; expect(text(<Home />)).toMatch(/Body weight Goal 77 kg Log $/)
  })
  it('shows no empty week during the very first workout', () => {
    state.S.active = { id: 'x', name: 'Push', d: '2026-12-30', entries: [{ id: '0025', sets: [{ done: true }, {}, {}] }] }
    expect(text(<Home />)).toMatch(/Push 1 of 3 sets Continue workout/); expect(text(<Home />)).not.toContain('This week')
  })
  it('puts the trainer first for a client who has no plan yet, and what they can do alone last', () => {
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, trainer: { displayName: 'Tara' }, detailsFilled: false }
    expect(text(<Home />)).toMatch(/From your trainer Tara needs a few details .*Fill in my details .*Diet .*Train without a plan .*Ready-made plans/)
    for (const words of ['What will you train?', 'Find my plan', 'I have a trainer', 'No plan yet', 'This week']) expect(text(<Home />)).not.toContain(words)
    state.workspace.detailsFilled = true
    expect(text(<Home />)).toMatch(/From your trainer Workout plan No plan yet Diet/); expect(text(<Home />)).not.toMatch(/Find my plan|few details/)
  })
  it('does not say that there is no plan before this trainer’s data is here', () => {
    state.bootstrap = { relationships: [{ id: 'r', status: 'active' }] }
    const old = { relationship: { id: 'old', status: 'ended', timeZone: 'UTC' }, detailsFilled: true }
    for (const workspace of [null, old]) {
      state.workspace = workspace
      expect(text(<Home />)).toMatch(/From your trainer Diet .*Train without a plan/); expect(text(<Home />)).not.toMatch(/No plan yet|Find my plan/)
    }
  })
  it('is as without a trainer when the coaching is paused or has ended', () => {
    state.workspace = { relationship: { id: 'r', status: 'paused', timeZone: 'UTC' }, detailsFilled: false }
    expect(text(<Home />)).toContain('Find my plan')
    state.workspace.relationship.status = 'active'; state.bootstrap = { relationships: [{ id: 'r', status: 'ended' }] }
    expect(text(<Home />)).toContain('Find my plan'); expect(text(<Home />)).not.toMatch(/From your trainer|few details/)
  })
  it('changes nothing for people with own workouts', () => {
    state.S.routines = [own]; state.S.week = { 3: 'mine' }
    const html = text(<Home />)
    expect(html).toContain('Swimming'); expect(html).not.toContain('What will you train?')
  })
})

describe('the card of today', () => {
  const html = () => renderToStaticMarkup(<MemoryRouter><Home /></MemoryRouter>)
  const button = words => html().match(/<button(?:(?!<\/button>).)*<\/button>/gs).find(one => one.includes(words)) || ''
  beforeEach(() => { state.S.routines = [own]; state.S.week = { 3: 'mine' } })
  it('starts and continues with a green button, and only with it', () => {
    expect(button('Start workout')).toContain('btn primary'); expect(button('<h2')).toBe('')
    state.S.active = { id: 'a', name: 'Swimming', entries: [] }
    expect(button('Continue workout')).toContain('btn primary'); expect(button('<h2')).toBe('')
  })
  it('stays one quiet button on a finished day and on a rest day', () => {
    state.S.workouts.push({ id: 'w', d: '2026-12-30', routineId: 'mine', name: 'Swimming', start: 0, end: 1, entries: [] })
    expect(button('See what you did')).toContain('Done.'); expect(html()).not.toContain('btn primary')
    state.S.workouts = []; state.S.week = {}
    expect(button('Rest day')).toContain('now-card'); expect(html()).not.toContain('btn primary')
  })
  it('has the exercises and the swap under the green button, and on a rest day the swap alone', () => {
    const quiet = () => (html().match(/<div class="trainer-quiet">.*?<\/div>/s)?.[0] || '').replace(/<svg.*?<\/svg>/gs, '').replace(/<\/button>/g, '|').replace(/<[^>]*>/g, '')
    expect(quiet()).toBe('See exercises|Swap day|'); expect(button('Swap day')).toContain('aria-label="Swap day, Swimming, Wed 30 Dec"')
    state.S.active = { id: 'a', name: 'Swimming', routineId: 'mine', entries: [] }; expect(quiet()).toBe('See exercises|Swap day|')
    state.S.active = { id: 'a', name: 'My workout', routineId: null, entries: [] }; expect(quiet()).toBe('')        // the card is about that one, and a swap would be about another
    state.S.week = {}; state.S.routines = [own, { ...own, id: 'b' }]; state.S.week = { 4: 'b' }; expect(quiet()).toBe('')                       // also on a rest day
    state.S.active = null; state.S.week = { 4: 'mine' }; expect(quiet()).toBe('Swap day|'); expect(button('Rest day')).toBe('')
    state.S.week = { 3: 'mine' }; state.S.workouts.push({ id: 'w', d: '2026-12-30', routineId: 'mine', name: 'Swimming', entries: [] }); expect(quiet()).toBe('')
  })
  it('shows that a trainer’s workout is being opened', () => {
    const occurrence = { id: 'o', state: 'scheduled', scheduledDate: '2026-12-30', prescription: { dayName: 'Legs', exercises: [] } }
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, workout: { content: { days: [] }, occurrences: [occurrence] }, occurrences: [occurrence] }
    expect(button('Start workout')).not.toContain('aria-busy')
    state.starting = 'o'
    expect(button('Start workout')).toContain('aria-busy="true"'); expect(button('Start workout')).not.toContain('disabled=""')
    state.starting = 'another'
    expect(button('Start workout')).toContain('disabled=""'); expect(button('Start workout')).not.toContain('aria-busy')
  })
})

describe('what comes next', () => {
  it('on a day without a workout, on a finished day and never before a workout', () => {
    start(FULL_BODY); did('a', '2027-01-04'); on(2027, 1, 4)
    expect(text(<Home />)).toMatch(/Done\. x · 1 set Next: Wed 6 Jan · Full body B/)
    on(2027, 1, 6); expect(text(<Home />)).not.toContain('Next:')
    on(2027, 1, 7); expect(text(<Home />)).toMatch(/Rest day Next: Fri 8 Jan · Full body A/); expect(text(<Home />)).not.toContain('Missed')
    state.S.dayPlan['2027-01-08'] = 'rest'
    expect(text(<Home />)).toContain('Next: Mon 11 Jan · Full body B')
  })
  it('one workout a week is seven days away, and nothing planned says nothing', () => {
    state.S.routines = [own]; state.S.week = { 3: 'mine' }
    state.S.workouts = [{ id: 'w', d: '2026-12-30', routineId: 'mine', name: 'Swimming', entries: [] }]
    expect(text(<Home />)).toContain('Next: Wed 6 Jan · Swimming')
    state.S.week = {}; state.S.workouts = []
    expect(text(<Home />)).toContain('Rest day'); expect(text(<Home />)).not.toContain('Next:')
  })
  it('the card of a workout from the trainer has the plate too, with one part for each set', () => {
    const exercises = [{ sets: [{}, {}] }, { sets: [{}] }], row = (d, state) => ({ id: d, scheduledDate: d, state, prescription: { dayName: 'Legs', exercises } })
    const parts = now => { state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, workout: { content: { days: [] }, occurrences: [row('2026-12-30', now)] } }; return (renderToStaticMarkup(<MemoryRouter><Home /></MemoryRouter>).match(/<div class="trainer-block.*?<\/h2>/s)[0].match(/<circle/g) || []).length }
    expect([parts('scheduled'), parts('completed')]).toEqual([3, 1])     // finished on another phone: its sets are not here
  })
  it('with a trainer it is an ordinary card', () => {
    const row = (d, extra) => ({ id: d, scheduledDate: d, state: 'scheduled', prescription: { dayName: 'Legs', exercises: [] }, ...extra })
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, workout: { content: { days: [] }, occurrences: [row('2027-01-04'), row('2026-12-28'), row('2027-01-01')] } }
    const block = () => renderToStaticMarkup(<MemoryRouter><Home /></MemoryRouter>).match(/<div class="trainer-block[^"]*"/)[0]
    expect(text(<Home />)).toContain('Today Rest day Next: Fri 1 Jan · Legs'); expect(block()).toContain('rest')
    state.workspace.workout.occurrences.push(row('2026-12-30', { state: 'canceled', cancellationReason: 'explicit' }))
    expect(text(<Home />)).toMatch(/Day off Next: Fri 1 Jan · Legs/); expect(block()).toContain('rest')
    state.workspace.workout.occurrences[3] = row('2026-12-30')
    expect(text(<Home />)).toContain('Today · given by your trainer Legs'); expect(text(<Home />)).not.toContain('Next:'); expect(block()).not.toContain('rest')
  })
  it('names the day once that today’s workout was moved to', () => {
    const row = (d, extra) => ({ id: d, scheduledDate: d, state: 'scheduled', prescription: { dayName: 'Legs', exercises: [] }, ...extra })
    const occurrences = [row('2027-01-01', { overrideDate: '2027-01-01', swap: { by: 'client', with: null, from: '2026-12-30' } })]
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, workout: { content: { days: [] }, occurrences } }
    expect(text(<Home />)).toContain('Rest day Legs is now on Fri 1 Jan'); expect(text(<Home />)).not.toContain('Next:')
    occurrences.push(row('2026-12-31')); expect(text(<Home />)).toContain('Next: Thu 31 Dec · Legs')
  })
  it('today is the trainer’s, in the header, the card and the week', () => {
    vi.setSystemTime(new Date(2026, 11, 30, 23))
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'Pacific/Kiritimati' }, workout: { content: { days: [] }, occurrences: [] } }
    const html = renderToStaticMarkup(<MemoryRouter><Home /></MemoryRouter>)
    expect(html).toContain('Thursday 31 December · Pacific/Kiritimati'); expect(html).toMatch(/daycell today selected" aria-label="Thu 31 Dec/)
  })
})

describe('Home with a plan', () => {
  it('says when it starts, and what comes first', () => {
    start(FULL_BODY)
    const html = text(<Home />)
    for (const words of ['Your plan is ready', 'Starts on Monday 4 January', 'Mo 4 A Tu 5 We 6 B', '4 – 10 January', 'Mon 4 Jan · Full body A 5 exercises, about 45 minutes', 'Start today instead', 'Look at my plan', '12 weeks, 3 days a week']) expect(html).toContain(words)
    expect(text(<MyPlan plans={file.plans} />)).toContain('you find your weights')          // how the first days go stands on the plan's own page
    for (const words of ['Rest day', 'so far', 'Body weight']) expect(html).not.toContain(words)
  })
  it('is ready until the first training day, also when it begins today', () => {
    start(FULL_BODY, [1, 3, 5], '2026-12-31'); on(2026, 12, 31)
    const html = text(<Home />)
    for (const words of ['Your plan is ready', 'Starts on Friday 1 January', 'This week', 'Fri 1 Jan · Full body A', 'Today Rest day Swap day']) expect(html).toContain(words)
    for (const words of ['Start today instead', 'Week 1 of 12']) expect(html).not.toContain(words)
    on(2027, 1, 1); expect(text(<Home />)).not.toContain('Your plan is ready'); expect(text(<Home />)).toContain('Week 1 of 12')
    // Moved away from today: then today can be swapped back.
    state.S.dayPlan = { '2027-01-01': 'rest', '2027-01-02': state.S.program.routines.a }; expect(text(<Home />)).toMatch(/Starts on Saturday 2 January Today Rest day Swap day/)
  })
  it('has the way back to today when it started today instead and today was traded away', () => {
    on(2027, 1, 2); start(FULL_BODY); startToday(state.S, '2027-01-02'); expect(text(<Home />)).toMatch(/Today Full body A/)
    swapDays(state.S, '2027-01-02', '2027-01-04'); expect(state.S.dayPlan).not.toHaveProperty('2027-01-02')     // rest, as the plan has it: nothing says that today was changed
    expect(text(<Home />)).toMatch(/Starts on Monday 4 January Today Rest day Swap day/)
  })
  it('stays on this week when something was finished in it', () => {
    start(FULL_BODY); did('own', '2026-12-28')
    expect(text(<Home />)).toMatch(/This week 1 Mo Tu 29 We 30/)
    expect(text(<Plan />)).toContain('4 – 10 January')
    did('own', '2026-12-30')
    expect(text(<Home />)).toContain('Done.'); expect(text(<Home />)).not.toContain('Next: ')          // the ready card says it
  })
  it('does not send somebody who does the plan again to look for weights', () => {
    start(FULL_BODY, undefined, '2026-12-21'); did('a', '2026-12-28'); start(FULL_BODY)
    const mine = () => text(<MyPlan plans={file.plans} />)
    expect(text(<Home />)).toContain('Starts on Monday 4 January'); expect(mine()).not.toContain('you find your weights')
    on(2027, 1, 4); expect(text(<Home />)).toContain('Week 1 of 12'); expect(mine()).not.toContain('you find your weights')
  })
  it('keeps showing the own workout of a day before the start', () => {
    state.S.routines = [own]; state.S.week = { 3: 'mine' }
    start(FULL_BODY)
    expect(text(<Home />)).toMatch(/Starts on Monday.*Swimming/)
    // One main button: that of today's workout.
    const main = () => renderToStaticMarkup(<MemoryRouter><Home /></MemoryRouter>).match(/btn primary.*?<\/button>/g).map(one => one.replace(/^[^>]*>|<[^>]*>/g, ''))
    expect(main()).toEqual(['Start workout']); state.S.program.before = {}; expect(main()).toEqual(['Start today instead'])
  })
  it('never says more workouts than planned', () => {
    start(FULL_BODY); for (const d of ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07']) did('a', d)
    on(2027, 1, 8); expect(text(<Home />)).toContain('This week 4 of 4')
  })
  it('shows the workout of the right week, and which week it is', () => {
    start(FULL_BODY); did('a', '2027-01-04'); on(2027, 1, 11)          // week 2 begins with the other workout
    const html = text(<Home />)
    expect(html).toContain('Full body B'); expect(html).toContain('Week 2 of 12'); expect(html).toMatch(/\d exercises, about 45 minutes/); expect(html).toContain('This week 0 of 3')
  })
  it('says that a week is a lighter one', () => {
    start('intermediate-gym-upper-lower-4', [1, 2, 4, 5])
    for (const d of ['04', '11', '18', '25']) did('a', `2027-01-${d}`)
    did('a', '2027-02-01'); on(2027, 2, 8)
    const html = text(<Home />)
    expect(html).toContain('Week 6 of 12'); expect(html).toContain('This is a lighter week'); expect(html).toContain('about 40 minutes')
  })
  it('ends with what comes next, and plans nothing more', () => {
    start('new-gym-full-body-2', [1, 4])
    for (let week = 0; week < 8; week++) for (const day of [4, 7]) did('a', new Date(Date.UTC(2027, 0, day + week * 7)).toISOString().slice(0, 10))
    on(2027, 3, 1)
    const html = text(<Home />)
    for (const words of ['You finished your plan', '16 of 16 workouts', 'What fits next', 'Learn the gym, 3 days', 'Do this plan again', 'Answer the questions again']) expect(html).toContain(words)
    expect(html).not.toContain('Rest day')
  })
  it('never counts more workouts than the plan has', () => {
    start('new-gym-full-body-2', [1, 4])
    for (let day = 0; day < 56; day += 2) did('a', new Date(Date.UTC(2027, 0, 4 + day)).toISOString().slice(0, 10))
    on(2027, 3, 1)
    const html = text(<Home />)
    expect(html).toContain('8 weeks, 28 workouts.'); expect(html).not.toContain('of 16')
  })
  it('does not say "rescheduled" to somebody who started today instead', () => {
    start(FULL_BODY); startToday(state.S, '2026-12-31'); on(2026, 12, 31)
    expect(text(<Home />)).toMatch(/Today Full body A/); expect(text(<Home />)).not.toMatch(/rescheduled/i)
    state.S.routines.push(own); state.S.dayPlan['2026-12-31'] = 'mine'
    expect(text(<Home />)).toContain('Swimming Rescheduled')
  })
  it('steps back while a trainer’s plan is active', () => {
    start(FULL_BODY); on(2027, 1, 4)
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, workout: { content: { name: 'Trainer', days: [] }, occurrences: [] } }
    const html = text(<Home />)
    expect(html).not.toContain('Week 1 of 12'); expect(html).not.toContain('Barbell basics')
  })
  it('opens whatever the data says about the plan', () => {
    start(FULL_BODY)
    const { program } = state.S
    for (const broken of ['x', 7, [], {}, { ...program, phases: 'x' }, { ...program, routines: null }, { ...program, before: null }, { ...program, start: 'soon' }, { ...program, minutes: null }, { ...program, next: ['gone'] }]) {
      state.S.program = broken
      for (const page of [<Home />, <Plan />]) expect(() => text(page)).not.toThrow()
    }
  })
})

describe('the days of the week', () => {
  const days = () => [...renderToStaticMarkup(<MemoryRouter><Home /></MemoryRouter>).matchAll(/class="daycell([^"]*)" aria-label="([^"]*)"/g)].map(([, look, name]) => (look.match(/has-\w+|missed/)?.[0] ?? '-') + ' ' + name.split(', ').slice(1).join(' '))
  it('are green when done, white when planned, and quiet when nothing was done', () => {
    state.S.routines = [own]; state.S.week = { 1: 'mine', 2: 'mine', 5: 'mine' }; log('2026-12-29', true)
    expect(days()).toEqual(['- Swimming', 'has-done Done', '- Rest', '- Rest', 'has-plan Swimming', '- Rest', '- Rest'])
  })
  it('of a client say what was missed, and a workout without a set is not a done one', () => {
    const row = (d, more) => ({ id: d, scheduledDate: d, state: 'scheduled', prescription: { dayName: 'Legs', exercises: [] }, ...more })
    state.workspace = { relationship: { id: 'r', status: 'active', timeZone: 'UTC' }, workout: { content: { name: 'Trainer', days: [] }, occurrences: [row('2026-12-28'), row('2026-12-29', { state: 'completed' }), row('2026-12-30', { state: 'completed', day: { state: 'zero' } }), row('2027-01-01'), row('2027-01-02', { state: 'canceled', cancellationReason: 'explicit' })] } }
    expect(days()).toEqual(['missed Missed', 'has-done Done', '- 0 sets', '- Rest', 'has-plan Train', '- Off', '- Rest'])
  })
})

describe('the Plan tab', () => {
  it('leads to the ready-made plans, once, also while one runs', () => {
    const ways = () => text(<Plan />).match(/Ready-made plans/g)
    expect(ways()).toHaveLength(1)
    state.S.routines = [own]; expect(ways()).toHaveLength(1)
    start(FULL_BODY); expect(ways()).toHaveLength(1)
  })
  it('shows one’s own week until the plan starts', () => {
    state.S.routines = [own]; state.S.week = { 6: 'mine' }
    start(FULL_BODY)
    expect(text(<Plan />)).toMatch(/This week 28 Dec – 3 Jan Mon 28 Rest .* Wed 30 Rest Today .* Fri 1 Rest Sat 2 Swimming 0 exercises Sun 3 Rest Change my training days/)
    state.S.program.before = {}
    expect(text(<Plan />)).toMatch(/Week 1 of 12 4 – 10 January Mon 4 Full body A 5 exercises Tue 5 Rest Wed 6 Full body B/)
  })
  it('a first workout that was swapped into the next week is in week 1, as Home says when it starts', () => {
    on(2027, 1, 8); start(FULL_BODY, [1, 3, 5], '2027-01-08'); swapDays(state.S, '2027-01-08', '2027-01-12')
    expect(text(<Home />)).toContain('Starts on Monday 11 January'); expect(text(<Plan />)).toMatch(/Week 1 of 12 11 – 17 January/)
    state.S.routines.push(own); state.S.week[6] = 'mine'; expect(text(<Plan />)).toMatch(/This week 4 – 10 January/)
  })
  it('leads to my plan, and shows this week instead of the first one', () => {
    start(FULL_BODY); did('a', '2027-01-04'); on(2027, 1, 11)
    const html = text(<Plan />)
    expect(html).toContain('Barbell basics, 3 days'); expect(html.match(/Week 2 of 12/g)).toHaveLength(1)
    expect(html).toMatch(/Mon 11 Full body B 5 exercises · Today Tue 12 Rest Wed 13 Full body A 5 exercises Thu 14 Rest Fri 15 Full body B/)
  })
  it('lists only what is one’s own, and says where that will be', () => {
    start(FULL_BODY)
    expect(text(<Plan />)).toMatch(/My own workouts New Workouts you make yourself appear here. Ready-made plans $/)
    state.S.routines.push(own)
    expect(text(<Plan />)).toMatch(/My own workouts New Swimming 0 exercises Ready-made plans $/)
  })
  it('keeps the week by weekdays without a plan, and after its end', () => {
    state.S.routines = [own]; state.S.week = { 6: 'mine' }
    expect(text(<Plan />)).toMatch(/Week schedule Monday Rest .* Saturday Swimming Sunday Rest My own workouts New Swimming/)
    start('beginner-gym-short-2', [1, 4]); on(2027, 3, 10)
    for (let week = 0; week < 8; week++) for (const [n, key] of [[0, 'a'], [3, 'b']]) did(key, new Date(Date.UTC(2027, 0, 4 + week * 7 + n)).toISOString().slice(0, 10))
    expect(text(<Plan />)).toMatch(/Finished .*Week schedule Monday Rest/)
  })
})
