import { describe, expect, it } from 'vitest'
import { blankAnswers } from './details.js'
import { onTop, withOwn } from './details-merge.js'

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
  it('keeps what both of them typed', () => {
    const typed = otherAllergy => answers({ otherAllergy })
    expect(onTop(typed('Kiwi, sesame'), typed('kiwi'), typed('kiwi, mustard')).otherAllergy).toBe('Kiwi, sesame, mustard')
    expect(onTop(typed('sesame'), typed(''), typed('mustard')).otherAllergy).toBe('sesame, mustard')
    expect(onTop(typed('kiwi'), typed('kiwi'), typed('')).otherAllergy).toBe('')
  })
  it('never hides a condition behind "rather not say"', () => {
    expect(onTop(answers({ healthHidden: true }), answers(), answers({ health: ['heart'] }))).toMatchObject({ health: ['heart'], healthHidden: false })
    expect(onTop(answers({ health: ['heart'] }), answers(), answers({ healthHidden: true }))).toMatchObject({ health: ['heart'], healthHidden: false })
  })
  it('gives answers the server takes', () => {
    expect(onTop(answers({ health: ['preg', 'med'] }), answers(), answers({ sex: 'm' })).health).toEqual(['med'])
  })
})

describe('shared answers and the own ones of the client', () => {
  const own = answers({
    goal: 'gain', birthYear: 1997, heightCm: 162, weightKg: 68, units: { height: 'ft', weight: 'lb' }, diet: 'veg', allergies: ['peanut'], otherAllergy: 'kiwi',
    meals: ['lunch'], health: ['diabetes', 'pain'], injury: 'left knee'
  })
  it('fills what is empty, and what the trainer filled in stays', () => {
    const shared = answers({ goal: 'lose', weightKg: 70, activity: 0, meals: ['dinner'] })
    expect(withOwn(shared, own)).toEqual({ added: true, answers: { ...own, goal: 'lose', weightKg: 70, activity: 0, meals: ['dinner'], units: { height: 'ft', weight: 'kg' } } })
  })
  it('loses no allergy and no condition of either side', () => {
    const shared = answers({ allergies: ['milk'], otherAllergy: 'Sesame', health: ['med', 'pain'], injury: 'back' })
    expect(withOwn(shared, own).answers).toMatchObject({ allergies: ['milk', 'peanut'], otherAllergy: 'Sesame, kiwi', health: ['med', 'pain', 'diabetes'], injury: 'back, left knee' })
    expect(withOwn(answers({ allergies: [], health: [] }), own).answers).toMatchObject({ allergies: ['peanut'], otherAllergy: 'kiwi', health: ['diabetes', 'pain'], healthHidden: false })
    expect(withOwn(answers({ healthHidden: true }), own).answers).toMatchObject({ health: ['diabetes', 'pain'], healthHidden: false })
    expect(withOwn(answers({ allergies: [] }), answers({ otherAllergy: 'kiwi' })).answers).toMatchObject({ allergies: null, otherAllergy: 'kiwi' })
    expect(withOwn(answers({ health: ['med'] }), answers({ healthHidden: true }))).toEqual({ added: false, answers: answers({ health: ['med'] }) })
    expect(withOwn(answers(), answers({ healthHidden: true }))).toEqual({ added: true, answers: answers({ healthHidden: true }) })
  })
  it('says nothing when the own ones add nothing', () => {
    const typed = { ...own, otherAllergy: 'kiwi,sesame' }
    expect(withOwn(typed, own)).toEqual({ added: false, answers: typed })
    expect(withOwn(own, answers({ units: { height: 'cm', weight: 'kg' } }))).toEqual({ added: false, answers: own })
    expect(withOwn(answers({ goal: 'lose' }), answers({ units: { height: 'ft', weight: 'lb' } })).added).toBe(false)
    expect(withOwn(own, { ...own, goal: 'lose', heightCm: 170 })).toEqual({ added: false, answers: own })
    expect(withOwn(own, null)).toEqual({ added: false, answers: own })
    expect(withOwn(null, own)).toEqual({ added: false, answers: own })
  })
})
