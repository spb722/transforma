import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import TodayWorkoutCard from './TodayWorkoutCard.jsx'

vi.mock('../../store/useCoachingStore.js', () => ({ useCoachingStore: selector => selector({ userId: 'client' }) }))

const occurrence = { id: 'o1', scheduledDate: '2026-10-02', state: 'scheduled', prescription: { dayName: 'Full Body', exercises: [{}, {}, {}] } }
const workspace = { relationship: { id: 'r1', timeZone: 'Pacific/Kiritimati', status: 'active' }, occurrences: [occurrence], today: { date: '2026-10-02', state: 'scheduled', label: 'Scheduled', workoutName: 'Full Body', exerciseCount: 3, occurrenceId: 'o1' } }
const render = (value = workspace) => renderToStaticMarkup(<TodayWorkoutCard workspace={value} onAssign={() => {}} onManage={() => {}} onProgress={() => {}} />)

afterEach(() => vi.useRealTimers())

describe('today workout card', () => {
  it('shows the date of the client, the name and the number of exercises', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-01T12:30:00Z'))
    for (const text of ['Fri, 2 Oct', 'Pacific/Kiritimati time', 'Full Body', '3 exercises']) expect(render()).toContain(text)
    expect(render()).not.toContain('Scheduled')
  })
  it('gives a trainer the exercises and the way to move it', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-01T12:30:00Z'))
    const buttons = [...render().matchAll(/<button.*?<\/button>/g)].map(([html]) => html.replace(/<[^>]*>/g, ''))
    expect(buttons).toEqual(['See the exercises', 'Move or change'])
  })
  it('tells a trainer about their own day off, with two actions', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-01T12:30:00Z'))
    const html = render({ ...workspace, occurrences: [{ ...occurrence, state: 'canceled', cancellationReason: 'explicit' }], today: { ...workspace.today, state: 'day_off', label: 'Day off', reason: 'explicit' } })
    expect(html).toContain('You gave this day off.')
    expect([...html.matchAll(/<button.*?<\/button>/g)].map(([button]) => button.replace(/<[^>]*>/g, ''))).toEqual(['Move or change', 'Add a workout for today'])
  })
  it('shows a trainer the started time and received-result boundary without an edit action', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-01T12:30:00Z'))
    const html = render({ ...workspace, occurrences: [{ ...occurrence, state: 'started' }], today: { ...workspace.today, state: 'in_progress', label: 'In progress', startedAt: '2026-10-01T12:10:00Z', syncStatus: 'awaiting_result' } })
    expect(html).toContain('Started')
    expect(html).toContain('A finished result has not reached the server yet')
    expect(html).not.toContain('Start workout')
    expect(html).not.toContain('Move or change')
  })
})
