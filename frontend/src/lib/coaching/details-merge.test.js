import { describe, expect, it } from 'vitest'
import { blankAnswers } from './details.js'
import { onTop } from './details-merge.js'

const answers = more => ({ ...blankAnswers(), ...more })

describe('two people changed the same details', () => {
  const base = answers({ goal: 'lose', weightKg: 70, allergies: ['peanut'] })
  it('keeps what the other one saved, with the own changes on top', () => {
    expect(onTop({ ...base, weightKg: 72, activity: 2 }, base, { ...base, goal: 'gain', allergies: null })).toEqual({ ...base, weightKg: 72, activity: 2, goal: 'gain', allergies: null })
    expect(onTop(answers({ sex: 'f' }), answers(), answers({ diet: 'veg' }))).toEqual(answers({ sex: 'f', diet: 'veg' }))
  })
  it('keeps the allergies and conditions of both', () => {
    expect(onTop({ ...base, allergies: ['peanut', 'milk'] }, base, { ...base, allergies: ['egg'] }).allergies).toEqual(['milk', 'egg'])
    expect(onTop({ ...base, allergies: ['peanut', 'milk'] }, base, { ...base, allergies: [] }).allergies).toEqual(['milk'])
    expect(onTop(answers({ otherAllergy: 'kiwi' }), answers(), answers({ allergies: [] }))).toMatchObject({ allergies: null, otherAllergy: 'kiwi' })
    expect(onTop(answers({ health: ['diabetes'] }), answers(), answers({ health: [] })).health).toEqual(['diabetes'])
  })
  it('never hides a condition behind "rather not say"', () => {
    expect(onTop(answers({ healthHidden: true }), answers(), answers({ health: ['heart'] }))).toMatchObject({ health: ['heart'], healthHidden: false })
    expect(onTop(answers({ health: ['heart'] }), answers(), answers({ healthHidden: true }))).toMatchObject({ health: ['heart'], healthHidden: false })
  })
  it('gives answers the server takes', () => {
    expect(onTop(answers({ health: ['preg', 'med'] }), answers(), answers({ sex: 'm' })).health).toEqual(['med'])
  })
})
