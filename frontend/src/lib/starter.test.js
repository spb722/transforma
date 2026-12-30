import { expect, it } from 'vitest'
import { starterRoutines } from './starter.js'

it('shows no exercise whose picture is another move', () => {
  const ids = starterRoutines().flatMap(routine => routine.ex.map(ex => ex.id))
  expect(ids).not.toContain('2330')
  expect(ids).toContain('0198')
})
