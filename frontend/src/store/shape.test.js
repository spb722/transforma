import { expect, it } from 'vitest'
import { isBackup, tidy } from './shape.js'

const workout = { id: 'a', d: '2026-12-20', entries: [{ id: '0025', sets: [] }] }
it.each([
  ['of today', { workouts: [workout], routines: [{ id: 'r' }], bodyweight: [], customEx: [], week: {}, dayPlan: {}, exWeights: {}, active: null }],
  ['of an older version, without some parts', { workouts: [workout], routines: [] }],
  ['with a workout in progress', { workouts: [], routines: [], active: { id: 'now', entries: [] } }]
])('takes a backup %s', (_, data) => { expect(isBackup(data)).toBe(true) })
it.each([
  ['workouts are not a list', { workouts: { 0: workout }, routines: [] }], ['routines are not a list', { workouts: [workout], routines: {} }],
  ['routines are missing', { workouts: [workout] }], ['a workout is empty', { workouts: [null], routines: [] }],
  ['a workout has no exercises', { workouts: [{ id: 'a' }], routines: [] }], ['an exercise is empty', { workouts: [{ id: 'a', entries: [null] }], routines: [] }],
  ['weigh-ins are not a list', { workouts: [], routines: [], bodyweight: {} }], ['the week is a list', { workouts: [], routines: [], week: [] }],
  ['the workout in progress has no exercises', { workouts: [], routines: [], active: { id: 'now' } }],
  ['it is a list', []], ['it is empty', null], ['it is a text', 'x']
])('refuses a file in which %s', (_, data) => { expect(isBackup(data)).toBe(false) })
it('keeps a ready-made plan and the answers, and makes nothing of what is neither', () => {
  expect(tidy({ program: { id: 'a' }, planAnswers: { days: 3 } })).toMatchObject({ program: { id: 'a' }, planAnswers: { days: 3 } })
  for (const odd of [7, 'x', [], undefined]) expect(tidy({ program: odd, planAnswers: odd })).toMatchObject({ program: null, planAnswers: null })
})
it('leaves out what only a backup of the app has, and its version', () => {
  const data = { workouts: [workout], routines: [], _rev: 'r', _backup: { owner: 'a', results: [{ sessionId: 's' }] } }
  expect(isBackup(data)).toBe(true); expect(Object.keys(tidy(data)).filter(key => key.startsWith('_'))).toEqual(tidy({})._ts === undefined ? [] : ['_ts'])
  expect(data).toHaveProperty('_backup')
})
