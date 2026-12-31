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
  diet: { publishedAt: '2026-12-10T06:00:00Z', content: { name: 'Cut' } },
  checkIn: { adherence: 'mostly', weekStart: '2026-12-21', needsReview: true }, fees: [fee], personalSummary: { workouts: 4, weighIns: 2 }
}

const visible = html => html.replace(/<[^>]*>/g, ' ').replaceAll('&#x27;', '\'').replace(/\s+/g, ' ')
const render = (element, path = '/x/r1') => visible(renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><Routes><Route path="/x/:relationshipId" element={element} /></Routes></MemoryRouter>))
const plain = text => { expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/); expect(text.toLowerCase()).not.toContain('adherence') }
const inOrder = (text, parts) => { const at = parts.map(part => text.indexOf(part)); expect(at.every(index => index >= 0), `missing: ${parts.filter((_, i) => at[i] < 0)}`).toBe(true); expect(at).toEqual([...at].sort((a, b) => a - b)) }

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T10:00:00Z'))
  Object.assign(state, { userId: 'u1', ownViewedWorkspace: workspace, trainerWorkspace: workspace, ownWorkspace: workspace, bootstrap: { relationships: [workspace.relationship, { id: 'r0', status: 'ended', timeZone: zone, endedAt: '2026-11-05T06:00:00Z' }], currencies: [{ code: 'INR', exponent: 2 }], feeSetupReady: true }, error: null })
})
afterEach(() => vi.useRealTimers())

describe('coaching home', () => {
  it('names the way to diet, check-ins and fees, and says when past coaching ended', () => {
    const text = render(<ClientHome />)
    for (const part of ['Your coaching', 'Diet, check-ins and fees', 'Unpaid fees', 'Pacific/Kiritimati', 'Ended Thu, 5 Nov', 'See past records']) expect(text).toContain(part)
    expect(text).not.toContain('Open workspace')
    plain(text)
  })
})

describe('coaching workspace', () => {
  it('gives a client their own page in the order they need it, in everyday words', () => {
    const text = render(<ClientWorkspace mode="client" />)
    inOrder(text, ['With Coach Ravi', 'Your coaching', 'Today card', 'Weekly check-in', 'Diet', 'Fees', 'Schedule', 'Progress', 'What your trainer can see', 'Contact card', 'Contact trainer', 'End coaching'])
    expect(text).not.toContain('Asha Rao')
    for (const part of ['Followed most of it', 'Your trainer has not reviewed it yet', 'Updated Thu, 10 Dec', 'Mon, 21 Dec', 'Moved from Sun, 20 Dec', 'Pacific/Kiritimati time', '1 unpaid', 'your workout and weight history', '4 workouts and 2 weigh-ins']) expect(text).toContain(part)
    plain(text)
  })
  it('titles the trainer page with the client and says first why they need the trainer', () => {
    const text = render(<ClientWorkspace mode="trainer" />)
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

describe('progress', () => {
  it('writes workout results with everyday dates', () => {
    const text = render(<SessionReport session={report} />)
    for (const part of ['Mon, 21 Dec', '21 Dec, 8:00 pm', 'Result received', 'Pacific/Kiritimati time']) expect(text).toContain(part)
    plain(text)
  })
  it('writes activity, lifts, body weight and last updates with everyday dates', () => {
    const data = {
      timeZone: zone, completed: 1, scheduled: 2, partial: 1, extra: 0, personalExtra: 0, sessions: [], lastWorkout: '2026-12-21T07:00:00Z',
      strength: [{ date: '2026-12-21', sessionId: 's1', exerciseId: 'e', exerciseName: 'Squat', weight: 50, unit: 'kg', reps: 8, source: 'assigned' }],
      weight: [{ date: '2026-12-20', value: 61, unit: 'kg', source: 'personal' }],
      sync: { personalStateReceivedAt: '2026-12-22T06:00:00Z', assignedResultReceivedAt: null }
    }
    const text = render(<ProgressReport data={data} mode="client" />)
    for (const part of ['Last workout', '21 Dec, 9:00 pm', 'Mon, 21 Dec', 'Sun, 20 Dec', 'From the trainer’s plan', 'Own log', 'Last updated', '22 Dec, 8:00 pm', 'Nothing received yet']) expect(text).toContain(part)
    expect(text).not.toContain('Server sync')
    plain(text)
    expect(render(<ProgressReport data={{ ...data, lastWorkout: '2026-12-19', strength: [], weight: [] }} mode="client" />)).toContain('Sat, 19 Dec')
  })
})
