import { describe, expect, it } from 'vitest'
import { attentionReasons, sortClients } from './attention.js'

const quiet = { weekly: { partial: 0, zero: 0 }, today: { state: 'completed' }, missedWorkouts: [], checkIn: null, checkInMissing: false, fees: [] }
const item = over => ({ ...quiet, ...over })

describe('why a client needs the trainer', () => {
  it('does not count a check-in that is only missing', () => {
    expect(attentionReasons(item({ checkInMissing: true }))).toEqual([])
    expect(attentionReasons(item({ checkInMissing: true, checkIn: { needsReview: false, response: {} } }))).toEqual([])
    expect(attentionReasons(item({ fees: [{ overdue: false }], today: null }))).toEqual([])
  })
  it('gives one short label per reason, in order', () => {
    expect(attentionReasons(item({
      fees: [{ overdue: true }, { overdue: true }],
      weekly: { partial: 1, zero: 1 }, today: { state: 'abandoned' },
      checkIn: { needsReview: true, response: null },
      feedbackNeedsAttention: true,
      missedWorkouts: [{}, {}]
    }))).toEqual(['Missed 2 workouts', 'Feedback to review', 'Check-in to answer', 'Unfinished workout', 'Fee overdue'])
  })
  it('counts a single missed workout without a number', () => {
    expect(attentionReasons(item({ missedWorkouts: [{}] }))).toEqual(['Missed workout'])
  })
  it('says when a check-in was changed after the reply', () => {
    expect(attentionReasons(item({ checkIn: { needsReview: true, response: { text: 'ok' } } }))).toEqual(['Check-in changed'])
  })
  it('still asks for an answer to last week’s check-in', () => {
    expect(attentionReasons(item({ checkInMissing: true, checkIn: { needsReview: true } }))).toEqual(['Check-in to answer'])
  })
  it('tells an unfinished workout from one with no sets', () => {
    expect(attentionReasons(item({ today: { state: 'abandoned' } }))).toEqual(['Unfinished workout'])
    expect(attentionReasons(item({ weekly: { partial: 1, zero: 0 } }))).toEqual(['Unfinished workout'])
    expect(attentionReasons(item({ weekly: { partial: 0, zero: 1 } }))).toEqual(['No sets logged'])
  })
  it('names a meal that keeps going wrong, before the money', () => {
    const signs = [{ id: 'dinner', type: 'missed', name: 'Dinner', count: 3, skipped: true }]
    expect(attentionReasons(item({ meals: { marked: 1, planned: 4, kind: 'rest', signs }, fees: [{ overdue: true }] }))).toEqual(['Dinner skipped 3 times', 'Fee overdue'])
    expect(attentionReasons(item({ meals: { marked: 0, planned: 4, kind: null, signs: [{ id: 'quiet', type: 'quiet', days: 3 }] } }))).toEqual(['No meals marked for 3 days'])
  })
  it('says nothing about meals without a diet, without a sign or with an older server', () => {
    for (const meals of [null, undefined, { marked: 0, planned: 4, kind: 'rest', signs: [] }]) expect(attentionReasons(item({ meals }))).toEqual([])
  })
})

describe('client order', () => {
  it('puts clients with more reasons first, keeps the rest in order, and changes nothing', () => {
    const list = [item({ id: 'a' }), item({ id: 'b', missedWorkouts: [{}] }), item({ id: 'c', checkInMissing: true }), item({ id: 'd', missedWorkouts: [{}], fees: [{ overdue: true }] }), item({ id: 'e', feedbackNeedsAttention: true })]
    expect(sortClients(list).map(x => x.id)).toEqual(['d', 'b', 'e', 'a', 'c'])
    expect(list.map(x => x.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
})
