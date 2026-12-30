import { expect, it } from 'vitest'
import { kindOf } from './exercise-kind.js'
import { EXIDX } from './exercises.js'
import ready from './ready-plans.json'

// Read by a person, so a change of the rule that moves one of them is seen.
const LEGS = ['0032', '0042', '0043', '0085', '0291', '0381', '0410', '0413', '0739', '0743', '1409', '1459', '1757', '1760']
const UPPER = ['0025', '0027', '0030', '0091', '0197', '0198', '0289', '0292', '0293', '0314', '0327', '0404', '0405', '0426', '0577', '0581', '0587', '0841', '0861', '1350', '1457', '1767']

it('sorts every exercise of the ready-made plans whose weight the app finds', () => {
  const ids = [...new Set(ready.plans.flatMap(plan => plan.routines.flatMap(routine => routine.ex.filter(ex => ex.autoWeight).map(ex => ex.id))))].sort()
  const of = kind => ids.filter(id => kindOf(EXIDX[id]) === kind)
  expect(of('legs')).toEqual(LEGS)
  expect(of('upper')).toEqual(UPPER)
  expect(of('small')).toHaveLength(ids.length - LEGS.length - UPPER.length)
})
it('is careful with an exercise it does not know', () => {
  expect([kindOf(undefined), kindOf({ n: 'Mein Rudern' }), kindOf({ n: 'My squat', bp: 'upper legs' })]).toEqual(['upper', 'upper', 'legs'])
})
