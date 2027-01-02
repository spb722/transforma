import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import file from '../lib/ready-plans.json'
import { deleteRoutine } from '../lib/own-week.js'
import { startProgram, startToday } from '../lib/ready-plans.js'
import { AllPlans, Match, MyPlan, OnePlan, Other, Questions, StartPlan } from './ReadyPlans.jsx'

const state = vi.hoisted(() => ({ S: {}, guest: true }))
vi.mock('../store/useStore.js', () => ({ useStore: selector => selector({ S: state.S, user: null, isGuest: () => state.guest, update: () => {} }) }))
vi.mock('../sheets.jsx', () => ({ confirmSheet: () => {} }))

const { plans } = file, planOf = id => plans.find(plan => plan.id === id)
const base = () => ({ unit: 'kg', routines: [], week: {}, dayPlan: {}, workouts: [], exWeights: {}, active: null, program: null, planAnswers: null })
const at = (address, page) => renderToStaticMarkup(<MemoryRouter initialEntries={[address]}>{page}</MemoryRouter>)
  .replaceAll('&#x27;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&')
const text = html => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
const withPlan = (id, days = [1, 3, 5], start = '2027-01-04') => startProgram(state.S, planOf(id), { days, start })

beforeEach(() => { state.S = base(); state.guest = true; vi.useFakeTimers({ now: new Date(2027, 0, 6, 12) }) })

describe('the questions', () => {
  it('starts with a fact, not with a grade, and helps who is not sure', () => {
    const html = text(at('/plans', <Questions />))
    for (const words of ['How long have you trained?', '1 of 3', 'Not yet', 'Less than 6 months', '6 months to 2 years', 'More than 2 years', 'Not sure? Take the lower one.']) expect(html).toContain(words)
  })
  it('never shows a question whose earlier ones have no answer', () => {
    expect(text(at('/plans?q=3', <Questions />))).toContain('How long have you trained?')
  })
  it('marks the answer from last time', () => {
    state.S.planAnswers = { level: 'new', place: 'none', days: 3 }
    const html = at('/plans?q=2', <Questions />)
    expect(text(html)).toContain('You need a bar or rail to pull on')
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(text(html.slice(html.indexOf('aria-pressed="true"')))).toMatch(/^[^>]*> Without weights/); expect(html.match(/class="lit"/g)).toHaveLength(2)
  })
  it('can be skipped on the first one, by somebody who is not here yet', () => {
    expect(text(at('/plans', <Questions />))).not.toContain('Skip the questions')
    state.guest = false; expect(text(at('/plans', <Questions />))).toContain('Skip the questions')
    state.S.planAnswers = { level: 'new' }; expect(text(at('/plans?q=2', <Questions />))).not.toContain('Skip the questions')
  })
  it('is not stopped by answers from broken data', () => {
    for (const planAnswers of ['x', 7, [], { level: 'boss', place: {}, days: 99 }]) {
      state.S.planAnswers = planAnswers
      expect(text(at('/plans?q=3', <Questions />))).toContain('How long have you trained?')
    }
  })
})

describe('the result', () => {
  it('shows one plan that fits, and why; two others are behind it', () => {
    state.S.planAnswers = { level: 'new', place: 'gym', days: 3 }
    const html = text(at('/plans/match', <Match plans={plans} goal="fit" />))
    for (const words of ['Your plan Learn the gym, 3 days', 'It fits you: in a gym, 3 days a week and new to training.', 'See every exercise', 'Other plans and goals', 'Choose my days']) expect(html).toContain(words)
    const others = text(at('/plans/other', <Other plans={plans} goal="fit" />))
    for (const words of ['These could fit too', 'Goal: Get stronger and fitter', 'Change my answers', `See all ${plans.length} plans`]) expect(others).toContain(words)
  })
  it('says that the goal is from the details only when it is', () => {
    state.S.planAnswers = { level: 'new', place: 'gym', days: 3 }
    const said = (goal, own) => text(at('/plans/other', <Other plans={plans} goal={goal} own={own} />)).includes('From your details')
    expect([said('fit', null), said('lose', 'lose'), said('fit', 'lose')]).toEqual([false, true, false])
  })
  it('says what is different when nothing fits exactly, and what is needed at home', () => {
    state.S.planAnswers = { level: 'advanced', place: 'none', days: 6 }
    const html = text(at('/plans/match', <Match plans={plans} goal="fit" />))
    expect(html).toContain('The closest plan we have'); expect(html).not.toContain('It fits you'); expect(html).toMatch(/Different from your answers: .*4 days, not 6/); expect(html).toContain('You need: pull-up bar, dip bars')
  })
})

describe('all plans', () => {
  it('lists every one, and fewer with a filter', () => {
    expect(text(at('/plans/all', <AllPlans plans={plans} />))).toContain(`${plans.length} plans`)
    const html = text(at('/plans/all?level=beginner&kind=short', <AllPlans plans={plans} />))
    expect(html).toContain('2 plans'); expect(html).toContain('Short on time, 2 days'); expect(html).not.toContain('Barbell basics')
  })
  it('opens with the level that was answered', () => {
    state.S.planAnswers = { level: 'advanced', place: 'gym', days: 4 }
    expect(text(at('/plans/all', <AllPlans plans={plans} />))).not.toContain('Barbell basics')
  })
  it('names the level of a plan only while none is chosen', () => {
    const labels = page => (at('/plans/all', page).match(/class="tag"/g) || []).length
    expect(labels(<AllPlans plans={plans} />)).toBe(plans.length)
    state.S.planAnswers = { level: 'beginner', place: 'gym', days: 3 }; expect(labels(<AllPlans plans={plans} />)).toBe(0)
  })
  it('says so when no plan is left', () => {
    expect(text(at('/plans/all?level=advanced&kind=fifty', <AllPlans plans={plans} />))).toContain('No plan like this yet')
  })
})

describe('one plan', () => {
  it('shows the week, the workouts, what to expect and where it comes from', () => {
    const html = text(at('/plans/x', <OnePlan plan={planOf('beginner-gym-full-body-3')} />))
    for (const words of ['Your week', 'The workouts', 'What you can expect', 'How it goes on', 'Where this comes from', 'Choose this plan', 'The workouts take turns']) expect(html).toContain(words)
  })
  it('warns when it is harder than the answer', () => {
    state.S.planAnswers = { level: 'new', place: 'gym', days: 3 }
    expect(text(at('/plans/x', <OnePlan plan={planOf('advanced-gym-strength-4')} />))).toContain('An easier one often brings you further.')
    expect(text(at('/plans/x', <OnePlan plan={planOf('new-gym-full-body-3')} />))).not.toContain('An easier one')
  })
})

describe('days and start', () => {
  const button = (html, words) => html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${words}`))[0]
  it('asks a doctor question before a plan starts, and offers its usual days', () => {
    const html = at('/plans/start?id=beginner-gym-full-body-3', <StartPlan plans={plans} />)
    expect(text(html)).toContain('Ask your doctor first if you have a heart problem'); expect(text(html)).toContain('Mon, Wed and Fri')
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(4)             // three days and Next Monday
    expect(button(html, 'Start plan')).not.toContain('disabled')
  })
  it('says the sentence about the doctor right before the button, and the button says it too', () => {
    const page = at('/plans/start?id=beginner-gym-full-body-3', <StartPlan plans={plans} />), html = text(page)
    expect(html.indexOf('Ask your doctor first')).toBeLessThan(html.indexOf('Start plan')); expect(html.indexOf('Ask your doctor first')).toBeGreaterThan(html.indexOf('Next Monday'))
    expect(button(page, 'Start plan')).toContain('aria-describedby="doctor"')
  })
  it('offers only next Monday when none of the days is left this week', () => {
    vi.setSystemTime(new Date(2027, 0, 9, 12))
    expect(text(at('/plans/start?id=beginner-gym-full-body-3', <StartPlan plans={plans} />))).not.toContain('This week')
    vi.setSystemTime(new Date(2027, 0, 8, 12))
    expect(text(at('/plans/start?id=beginner-gym-full-body-3', <StartPlan plans={plans} />))).toContain('This week')
  })
  it('starts this week when it is Monday', () => {
    vi.setSystemTime(new Date(2027, 0, 4, 12))
    const html = at('/plans/start?id=beginner-gym-full-body-3', <StartPlan plans={plans} />)
    expect(html).toMatch(/aria-pressed="true"[^>]*>(<span>)?This week/)
  })
  it('keeps the days of a plan that runs, and asks for nothing else', () => {
    withPlan('beginner-gym-full-body-3', [2, 4, 7])
    const html = text(at('/plans/days', <StartPlan plans={plans} edit />))
    expect(html).toContain('Tue, Thu and Sun'); expect(html).toContain('Save my days'); expect(html).not.toContain('doctor'); expect(html).not.toContain('When do you start?')
  })
})

describe('my plan', () => {
  it('has the ways to change and stop it', () => {
    withPlan('beginner-gym-full-body-3')
    const html = text(at('/plans/mine', <MyPlan plans={plans} />))
    for (const words of ['My plan', 'Barbell basics, 3 days', 'Change my days', 'Choose another plan', 'Stop this plan', 'Tap an exercise to swap it']) expect(html).toContain(words)
    expect(html).not.toContain('Choose this plan')
  })
  it('offers to swap only where there is a similar exercise, and says so only then', () => {
    withPlan('new-dumbbells-full-body-3')
    const rows = at('/plans/mine', <MyPlan plans={plans} />).match(/<(button|div)[^>]*class="plans-ex".*?<\/\1>/g), alone = rows.filter(row => row.startsWith('<div'))
    expect(rows.length).toBeGreaterThan(alone.length); expect(alone.length).toBeGreaterThan(0)
    for (const row of alone) expect(row).not.toContain('Swap')
    expect(text(at('/plans/mine', <MyPlan plans={[]} />))).not.toContain('Tap an exercise to swap it')
  })
  it('works without the file of plans, and without a routine the person deleted', () => {
    withPlan('beginner-gym-full-body-3')
    state.S.routines.pop()
    const html = text(at('/plans/mine', <MyPlan plans={null} />))
    expect(html).toContain('Barbell basics, 3 days'); expect(html).toContain('Stop this plan')
  })
  it('shows a workout on the day it was moved to, as Home does', () => {
    withPlan('beginner-gym-full-body-3', [1, 3, 5], '2027-01-11'); vi.setSystemTime(new Date(2027, 0, 7, 12))
    startToday(state.S, '2027-01-07')
    expect(text(at('/plans/mine', <MyPlan plans={plans} />))).toMatch(/Mon – Tue – Wed – Thu A Fri – Sat – Sun –/)
  })
  it('keeps the letters of the workouts when one is deleted', () => {
    withPlan('beginner-gym-upper-lower-4', [1, 2, 4, 5]); vi.setSystemTime(new Date(2027, 0, 4, 12))
    deleteRoutine(state.S, state.S.program.routines.la)
    const html = text(at('/plans/mine', <MyPlan plans={plans} />))
    expect(html).toMatch(/Mon A Tue – Wed – Thu C Fri D/); expect(html).toContain('C. Upper body B'); expect(html).not.toContain('B. ')
    vi.setSystemTime(new Date(2026, 11, 30, 12))
    expect(text(at('/plans/mine', <MyPlan plans={plans} />))).toMatch(/Mon A Tue – Wed – Thu C Fri D/)
  })
  it('leaves the page for the days when the plan in the data is broken, or its workouts are gone', () => {
    withPlan('beginner-gym-full-body-3'); const whole = state.S.program
    for (const program of [{}, { ...whole, start: 7 }, { ...whole, weeks: '12' }, { ...whole, routines: null }]) {
      state.S.program = program
      expect(at('/plans/days', <StartPlan plans={plans} edit />)).toBe('')
    }
    state.S.program = whole; state.S.routines = []
    expect(at('/plans/days', <StartPlan plans={plans} edit />)).toBe('')
  })
  it('opens with a broken plan in the data', () => {
    withPlan('beginner-gym-full-body-3')
    for (const broken of [{}, { phases: null }, { phases: [null, { weeks: 3 }], lighter: 'x', next: 5 }, { alternate: [[null]], routines: [] }, { weeks: '12', start: 7, before: null }]) {
      state.S.program = Object.keys(broken).length ? { ...state.S.program, ...broken } : {}
      expect(() => at('/plans/mine', <MyPlan plans={plans} />)).not.toThrow()
    }
  })
})
