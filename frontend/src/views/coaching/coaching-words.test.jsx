import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ClientHome from './ClientHome.jsx'
import ClientWorkspace from './ClientWorkspace.jsx'
import Fees from './Fees.jsx'
import { ProgressReport } from './Progress.jsx'
import SessionReport from '../../components/coaching/SessionReport.jsx'

const state = vi.hoisted(() => ({}))
vi.mock('../../store/useCoachingStore.js', () => ({ useCoachingStore: selector => (selector ? selector(state) : state) }))
vi.mock('../../store/useStore.js', () => ({ useStore: selector => selector({ user: { id: 'u1', name: 'Asha' }, S: { workouts: [] } }) }))
vi.mock('../../sheets.jsx', () => ({ confirmSheet: vi.fn(), beginAssignedWorkout: vi.fn() }))
vi.mock('../../components/coaching/TodayWorkoutCard.jsx', () => ({ default: () => <section><h2>Today card</h2></section> }))
vi.mock('../../components/coaching/ContactClient.jsx', () => ({ default: () => <section><h2>Contact card</h2></section> }))
vi.mock('../../components/coaching/OneTimeWorkout.jsx', () => ({ default: () => null }))

// Kiritimati matches no machine these tests run on, so the time zone note always shows.
const zone = 'Pacific/Kiritimati'
const fee = {
  id: 'f1', amountMinor: 150000, currency: 'INR', exponent: 2, status: 'unpaid', overdue: false,
  periodStart: '2026-12-01', periodEnd: '2026-12-31', dueDate: '2026-12-28', paymentUrl: 'https://rzp.io/x', paymentHost: 'rzp.io',
  relationshipStatus: 'active',
  events: [{ type: 'created', actorId: 't1', createdAt: '2026-12-01T06:00:00Z' }, { type: 'corrected', actorId: 't1', paidDate: '2026-12-02', reason: 'Wrong client', createdAt: '2026-12-03T06:00:00Z' }]
}
const workspace = {
  relationship: { id: 'r1', timeZone: zone, status: 'active' },
  client: { id: 'u1', name: 'Asha Rao' }, trainer: { userId: 't1', displayName: 'Coach Ravi' },
  workout: null,
  occurrences: [{ id: 'o1', scheduledDate: '2026-12-21', originalDate: '2026-12-20', overrideDate: '2026-12-21', state: 'completed', prescription: { dayName: 'Legs' } }],
  diet: { publishedAt: '2026-12-10T06:00:00Z', content: { name: 'Cut', meals: [{}, {}] } },
  checkIn: { adherence: 'mostly', weekStart: '2026-12-21', needsReview: true }, fees: [fee], personalSummary: { workouts: 4, weighIns: 2 }
}

const visible = html => html.replace(/<[^>]*>/g, ' ').replaceAll('&#x27;', '\'').replace(/\s+/g, ' ')
const render = (element, path = '/x/r1') => visible(renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><Routes><Route path="/x/:relationshipId" element={element} /></Routes></MemoryRouter>))
const at = path => visible(renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><Routes>{['/coaching', '/coaching/:relationshipId'].map(path => <Route key={path} path={path} element={<ClientHome />} />)}</Routes></MemoryRouter>))
const plain = text => { expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/); expect(text.toLowerCase()).not.toContain('adherence') }
const inOrder = (text, parts) => { const at = parts.map(part => text.indexOf(part)); expect(at.every(index => index >= 0), `missing: ${parts.filter((_, i) => at[i] < 0)}`).toBe(true); expect(at).toEqual([...at].sort((a, b) => a - b)) }

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T10:00:00Z'))
  Object.assign(state, { userId: 'u1', ownViewedWorkspace: workspace, trainerWorkspace: workspace, ownWorkspace: workspace, bootstrap: { relationships: [workspace.relationship, { id: 'r0', status: 'ended', timeZone: zone, endedAt: '2026-11-05T06:00:00Z' }], currencies: [{ code: 'INR', exponent: 2 }], feeSetupReady: true }, error: null })
})
afterEach(() => vi.useRealTimers())

describe('coaching page of a client', () => {
  const rows = ['Weekly check-in', 'Diet', 'Fees', 'Progress', 'Message your trainer', 'What your trainer can see', 'Past coaching']
  it('is one list, with a quiet line for each and nothing that is on Home or Plan', () => {
    const text = at('/coaching')
    inOrder(text, ['Coaching', 'With Coach Ravi · Pacific/Kiritimati', ...rows, 'Ended 5 November 2026'])
    for (const part of ['Sent this week', 'Cut, 2 meals', '1 unpaid', 'Your workouts and weights']) expect(text).toContain(part)
    for (const part of ['Today card', 'Schedule', 'Asha Rao', 'End coaching']) expect(text).not.toContain(part)
    plain(text)
  })
  it('says what is missing or due', () => {
    const line = change => { state.ownWorkspace = { ...workspace, ...change }; return at('/coaching') }
    expect(line({ checkIn: { ...workspace.checkIn, weekStart: '2026-12-14' } })).toContain('Not sent this week')
    expect(line({ diet: null })).toContain('No diet yet')
    expect(line({ fees: [] })).toContain('Nothing to pay'); expect(line({ fees: [fee, { ...fee, overdue: true }] })).toContain('2 unpaid · 1 overdue')
  })
  it('is the same page at the address of the trainer of now', () => {
    expect(at('/coaching/r1')).toBe(at('/coaching'))
  })
  it('without a trainer says how to get one, and keeps the past', () => {
    state.ownWorkspace = null; state.ownViewedWorkspace = null; state.bootstrap = { relationships: state.bootstrap.relationships.slice(1) }
    inOrder(at('/coaching'), ['No active trainer', 'Open the link your trainer sent you.', 'Past coaching'])
  })
  it('shows a coaching that has ended with its plan, and no way to end it again', () => {
    const workout = { content: { unit: 'kg', days: [{ id: 'd', name: 'Legs', exercises: [{ entryId: 'e', name: 'Squat', mode: 'reps', sets: [{ weight: 40, reps: 8 }] }] }] } }
    state.ownWorkspace = null; state.ownViewedWorkspace = { ...workspace, workout, relationship: { ...workspace.relationship, status: 'ended' } }
    const text = at('/coaching/r1')
    inOrder(text, ['With Coach Ravi', 'Coaching has ended', 'Weekly check-in', 'Last one, week of 21 December 2026', ...rows.slice(1, 6), 'Workout plan', 'Legs', 'Squat: 40 kg × 8 reps'])
    expect(text).not.toMatch(/this week|Past coaching/)
  })
  it('without the internet shows what is saved here', () => {
    state.bootstrap = null; state.error = new Error('Failed to fetch')
    inOrder(at('/coaching'), ['With Coach Ravi', 'Could not connect.', 'Try again', 'Weekly check-in', 'What your trainer can see'])
    state.ownWorkspace = null; state.ownViewedWorkspace = null
    inOrder(at('/coaching'), ['Could not connect. Check your internet, then try again.', 'Try again'])
  })
})

describe('coaching workspace', () => {
  it('titles the trainer page with the client and says first why they need the trainer', () => {
    const text = render(<ClientWorkspace />)
    inOrder(text, ['Asha Rao', 'Needs attention', 'Check-in to answer', 'Week of Mon, 21 Dec', 'Today card', 'Message on WhatsApp', 'Add a workout for one date', 'Details', 'Workout plan', 'Diet', 'Weekly check-in', 'Fees', 'Progress', 'What you can see', 'End coaching'])
    expect(text).toContain('needs your review')
    expect(text).not.toContain('Schedule')
    plain(text)
  })
})

describe('fees', () => {
  it('says beside Pay now what happens after paying, and keeps the promise about training', () => {
    const text = render(<Fees mode="client" />)
    inOrder(text, ['Pay now', 'Already paid? Your trainer will mark it paid once they see it.', 'Payment history'])
    for (const part of ['Tue, 1 Dec to Thu, 31 Dec', 'due Mon, 28 Dec', 'Pacific/Kiritimati time', 'Fee added', 'Payment undone', 'paid Wed, 2 Dec', 'Wrong client', 'You can keep training', 'until your trainer checks']) expect(text).toContain(part)
    expect(text).not.toContain('Audit history')
    plain(text)
  })
  it('uses one set of words for the trainer actions and the history', () => {
    const paid = { ...fee, id: 'f2', status: 'paid', paidDate: '2026-12-05', events: [{ type: 'confirmed', actorId: 't1', paidDate: '2026-12-05', createdAt: '2026-12-05T06:00:00Z' }] }
    state.trainerWorkspace = { ...workspace, fees: [fee, paid, { ...fee, id: 'f3', status: 'void' }] }
    const text = render(<Fees mode="trainer" />)
    for (const part of ['Add a fee', 'Mark as paid', 'Cancel fee', 'Undo payment', 'Cancelled', 'Paid Sat, 5 Dec', 'Confirmed by Coach Ravi', 'Payment confirmed']) expect(text).toContain(part)
    expect(text).not.toContain('Already paid?')
    plain(text)
  })
})

const report = {
  sessionId: 's1', workoutName: 'Legs', scheduledDate: '2026-12-21', attempt: 1, classification: 'partial', state: 'finished', completedSets: 2, targetSets: 3,
  startedAt: '2026-12-21T06:00:00Z', clientFinishedAt: '2026-12-21T07:00:00Z', receivedAt: '2026-12-21T07:05:00Z', syncStatus: 'received', timeZone: zone, unit: 'kg', exercises: []
}

const lifted = (sessionId, scheduledDate, w, more) => ({
  ...report, sessionId, scheduledDate, classification: 'completed', actualUnit: 'kg',
  exercises: [{ entryId: 'e', exerciseId: 'e', name: 'squat', mode: 'reps', sets: [{ number: 1, prescribed: { reps: 8, weight: w }, actual: { w, r: 8 }, status: 'done' }] }], ...more
})

describe('progress', () => {
  it('says how each lift changed since a day that is named, what to read on top, and five workouts with a word only where something is different', () => {
    const sessions = [
      lifted('s7', '2026-12-21', 50), lifted('s6', '2026-12-18', 55, { extra: true }), lifted('s5', '2026-12-16', 50, { classification: 'zero' }), lifted('s4', '2026-12-14', 50),
      lifted('s3', '2026-12-11', 50), lifted('s2', '2026-12-09', 50), lifted('s1', '2026-11-03', 40, { feedback: { needsAttention: true, note: 'Knee' } })
    ]
    const data = { timeZone: zone, to: '2026-12-23', completed: 7, scheduled: 8, personalExtra: 0, sessions, lastWorkout: null, weight: [], sync: {} }
    const text = render(<ProgressReport data={data} mode="trainer" />)
    inOrder(text, ['Feedback to review', 'Tue, 3 Nov · wrote you a note', 'Strength', '40 kg on Tue, 3 Nov', '50 kg', '+10 kg', '7 of 8 planned days done', 'Mon, 21 Dec', 'Fri, 18 Dec · extra', 'Wed, 16 Dec · no sets done', 'Fri, 11 Dec', 'Show all'])
    for (const part of ['Wed, 9 Dec', 'Completed', 'Attempt', 'last done']) expect(text).not.toContain(part)
    const own = render(<ProgressReport data={data} mode="client" />)
    for (const part of ['wrote you a note', 'Feedback to review']) expect(own).not.toContain(part)
    const lighter = render(<ProgressReport data={{ ...data, to: '2027-01-20', sessions: [lifted('b', '2026-12-21', 37.5), lifted('a', '2026-11-03', 40)] }} mode="trainer" />)
    inOrder(lighter, ['40 kg on Tue, 3 Nov · last done Mon, 21 Dec', '37.5 kg', '−2.5 kg'])
  })
  it('writes workout results with everyday dates', () => {
    const text = render(<SessionReport session={report} />)
    for (const part of ['Mon, 21 Dec · partly done', '21 Dec, 8:00 pm', 'Result received', 'Pacific/Kiritimati time']) expect(text).toContain(part)
    plain(text)
  })
  it('writes activity, lifts, body weight and last updates with everyday dates', () => {
    const data = {
      timeZone: zone, completed: 1, scheduled: 2, partial: 1, extra: 0, personalExtra: 0, to: '2026-12-23', sessions: [lifted('s1', '2026-12-21', 52.5)], lastWorkout: '2026-12-21T07:00:00Z',
      weight: [{ date: '2026-12-20', value: 61, unit: 'kg', source: 'personal' }],
      sync: { personalStateReceivedAt: '2026-12-22T06:00:00Z', assignedResultReceivedAt: null }
    }
    const text = render(<ProgressReport data={data} mode="trainer" />)
    inOrder(text, ['Strength', 'Squat', 'Mon, 21 Dec', '52.5 kg', 'Workouts', '1 of 2 planned days done', 'Body weight', 'Sun, 20 Dec', '61 kg', '22 Dec, 8:00 pm', 'Nothing received yet'])
    expect(text).not.toContain('Server sync')
    expect(text).not.toContain('outside the plan')
    plain(text)
    expect(render(<ProgressReport data={{ ...data, sessions: [], lastWorkout: '2026-12-19', personalExtra: 2, weight: [] }} mode="trainer" />)).toContain('2 more workouts outside the plan · last done Sat, 19 Dec')
  })
})
