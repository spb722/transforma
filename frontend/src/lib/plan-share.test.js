import { expect, it } from 'vitest'
import { buildPlanBundle } from './plan-share.js'

it('leaves out a day whose workout is gone', () => {
  const { week } = buildPlanBundle({ routines: [{ id: 'r', name: 'Mine', ex: [] }], week: { 1: 'r', 3: 'gone' } })
  expect(week).toEqual({ 1: 'r' })
})
