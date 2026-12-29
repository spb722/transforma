import { describe, expect, it, vi } from 'vitest'
import { blankAnswers } from '../../lib/coaching/details.js'
import { onTop } from './Details.jsx'

vi.mock('../../store/useStore.js', () => ({ useStore: () => null }))
vi.mock('../../store/useCoachingStore.js', () => ({ useCoachingStore: () => null }))
vi.mock('../../sheets.jsx', () => ({ confirmSheet: () => null }))

describe('two people changed the same details', () => {
  const base = { ...blankAnswers(), goal: 'lose', weightKg: 70, allergies: ['peanut'] }
  it('keeps what the other one saved, with the own changes on top', () => {
    const theirs = { ...base, weightKg: 72, activity: 2 }, mine = { ...base, goal: 'gain', allergies: null }
    expect(onTop(theirs, base, mine)).toEqual({ ...base, weightKg: 72, activity: 2, goal: 'gain', allergies: null })
  })
  it('loses nothing when both filled them in for the first time', () => {
    expect(onTop({ ...blankAnswers(), sex: 'f' }, blankAnswers(), { ...blankAnswers(), diet: 'veg' })).toEqual({ ...blankAnswers(), sex: 'f', diet: 'veg' })
  })
})
