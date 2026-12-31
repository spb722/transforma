import { describe, expect, it } from 'vitest'
import { attentionReasons } from './attention.js'
import { attentionRows, pageRows } from './client-page.js'

const now = new Date('2026-12-31T10:00:00Z')
const workspace = {
  relationship: { id: 'r1', status: 'active', timeZone: 'UTC' }, client: { name: 'Asha Test' }, detailsFilled: true,
  missedWorkouts: [{ date: '2026-12-28', occurrenceId: 'o1', workoutName: 'Push' }, { date: '2026-12-30', occurrenceId: 'o2', workoutName: 'Pull' }],
  feedbackNeedsAttention: true, weekly: { partial: 1, zero: 0 }, today: { state: 'scheduled' },
  checkIn: { needsReview: true, weekStart: '2026-12-28', adherence: 'mostly' }, fees: [{ status: 'unpaid', overdue: true }, { status: 'unpaid', overdue: false }],
  workout: { content: { name: 'Strength plan', days: [{}, {}, {}] } }, diet: null, meals: { days: [], marks: [], signs: [{ id: 'dinner', type: 'missed', name: 'Dinner', count: 3 }] }
}
const quiet = { ...workspace, missedWorkouts: [], feedbackNeedsAttention: false, weekly: { partial: 0, zero: 0 }, checkIn: null, fees: [], meals: null }

describe('why the trainer was sent to this client', () => {
  it('has the reasons of the list, in its order, and each opens the right place', () => {
    const rows = attentionRows(workspace, null, now)
    expect(rows.map(row => row.title)).toEqual(attentionReasons(workspace))
    expect(rows.map(row => row.opens)).toEqual(['contact', 'progress', 'check-in', 'progress', 'meals', 'fees'])
    expect(rows[0]).toMatchObject({ text: 'Pull, Wed, 30 Dec · Push, Mon, 28 Dec', about: { occurrenceId: 'o2' } })
    expect(rows[2].text).toBe('Week of Mon, 28 Dec'); expect(rows[5].text).toBe('1 fee')
  })
  it('puts a diet that no longer fits first, with its foods', () => {
    expect(attentionRows(quiet, ['Milk', 'Paneer'], now)).toMatchObject([{ title: 'Check the diet', opens: 'diet', text: 'Asha’s details changed after this diet was sent. It holds Milk, paneer.' }])
    expect(attentionRows(quiet, [], now)[0].text).not.toContain('holds')
  })
  it('has nothing without a reason, and nothing after coaching has ended', () => {
    expect(attentionRows(quiet, null, now)).toEqual([])
    expect(attentionRows({ ...workspace, relationship: { ...workspace.relationship, status: 'ended' } }, [], now)).toEqual([])
  })
})

describe('the pages of one client', () => {
  it('has one line for each page', () => {
    expect(pageRows(workspace, now).map(row => `${row.page}: ${row.text}`)).toEqual([
      'details: Goal, body, food and health', 'workout: Strength plan · 3 training days', 'diet: No diet sent yet', 'meals: Today: 0 of 0 marked',
      'check-in: Followed most of it · needs your review', 'fees: 2 unpaid · 1 overdue', 'progress: Workouts done, weights lifted and body weight'])
  })
  it('says what is not there yet, and nothing about meals with an older server', () => {
    const text = pageRows({ ...quiet, detailsFilled: false, workout: null, meals: undefined }, now).map(row => row.text).join(' | ')
    expect(text).toContain('Not filled in yet | No weekly plan yet | No diet sent yet | No check-in for this week.')
  })
})
