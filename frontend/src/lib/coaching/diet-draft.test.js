import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import foods from '../../../../api/coaching/foods.json'
import { blankAnswers } from './details.js'
import { newDiet, planOf, toContent } from './diet-maker.js'
import { dietDoubt, dietDraft, dropDietDraft, keepDietDraft, startDiet, withWeighIn } from './diet-draft.js'

const asha = { ...blankAnswers(), goal: 'lose', sex: 'f', birthYear: new Date().getFullYear() - 29, heightCm: 162, weightKg: 68, activity: 1, diet: 'all', allergies: ['peanut'], health: [] }
const sick = { ...asha, health: ['diabetes'] }
let kept
beforeEach(() => { kept = {}; vi.stubGlobal('localStorage', { getItem: key => kept[key] ?? null, setItem: (key, value) => { kept[key] = value }, removeItem: key => { delete kept[key] } }) })
afterEach(() => vi.unstubAllGlobals())

describe('a diet that is being made', () => {
  it('is kept for one trainer and one client, without the allergies', () => {
    const state = { ...newDiet(asha), set: { calories: 1700 } }
    expect(keepDietDraft('t1', 'r1', { version: 2, answers: asha, state })).toBe(true)
    expect(dietDraft('t2', 'r1')).toBe(null); expect(dietDraft('t1', 'r2')).toBe(null)
    expect(Object.values(kept).join()).not.toContain('peanut')
    expect(startDiet(dietDraft('t1', 'r1'), asha)).toEqual(state)
    dropDietDraft('t1', 'r1'); expect(dietDraft('t1', 'r1')).toBe(null)
  })
  it('says when the browser cannot keep it', () => {
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('full') } })
    expect(keepDietDraft('t1', 'r1', { version: 0, answers: asha, state: newDiet(asha) })).toBe(false)
  })
  it('takes over a new allergy and kind of food', () => {
    keepDietDraft('t1', 'r1', { version: 0, answers: asha, state: newDiet(asha) })
    const now = { ...asha, diet: 'veg', allergies: ['milk'] }, state = startDiet(dietDraft('t1', 'r1'), now)
    expect(state).toMatchObject({ diet: 'veg', allergies: ['milk'] })
    for (const { foodId } of planOf(foods, now, state).flatMap(meal => meal.items)) { expect(foods[foodId].diet).toBe('veg'); expect(foods[foodId].allergens).not.toContain('milk') }
  })
  it('never shows an earlier number as one from the doctor', () => {
    keepDietDraft('t1', 'r1', { version: 0, answers: asha, state: { ...newDiet(asha), set: { calories: 1700 } } })
    expect(startDiet(dietDraft('t1', 'r1'), sick).set).toEqual({})
    keepDietDraft('t1', 'r1', { version: 0, answers: sick, state: { ...newDiet(sick), set: { calories: 1800 } } })
    expect(startDiet(dietDraft('t1', 'r1'), sick).set).toEqual({ calories: 1800 })
    const diet = { publishedAt: '2026-12-20T10:00:00Z', content: toContent(foods, asha, newDiet(asha), 'x') }
    expect(startDiet(null, sick, '2026-12-21T10:00:00Z', diet).set).toEqual({})
    expect(startDiet(null, sick, '2026-12-19T10:00:00Z', diet).set.calories).toBeGreaterThan(0)
  })
  it('drops the numbers and the kept meals of a draft or a sent diet when a condition is new', () => {
    const state = { ...newDiet(asha), set: { calories: 1700 }, picks: { lunch: [] } }, one = { ...asha, health: ['diabetes'] }, two = { ...asha, health: ['diabetes', 'kidney'] }
    keepDietDraft('t1', 'r1', { version: 0, answers: one, state })
    expect(startDiet(dietDraft('t1', 'r1'), one)).toMatchObject({ set: { calories: 1700 }, picks: { lunch: [] } })
    expect(startDiet(dietDraft('t1', 'r1'), two)).toMatchObject({ set: {}, picks: {} })
    const diet = { publishedAt: '2026-12-20T10:00:00Z', content: toContent(foods, one, state, 'x') }
    expect(startDiet(null, one, '2026-12-19T10:00:00Z', diet)).toMatchObject({ set: { calories: 1700 } })
    expect(startDiet(null, one, '2026-12-21T10:00:00Z', diet)).toMatchObject({ set: {}, picks: {} })
  })
  it('starts anew for somebody whose diet was typed', () => expect(startDiet(null, asha, null, { content: { name: 'x', meals: [] } })).toEqual(newDiet(asha)))
})

describe('the weight a diet is made for', () => {
  const weights = [{ date: '2026-12-01', value: 66, unit: 'kg' }, { date: '2026-11-01', value: 70, unit: 'kg' }]
  it('is a weigh-in only when its day is after the day of the details', () => {
    expect(withWeighIn(asha, '2026-11-30', weights).weightKg).toBe(66)
    expect(withWeighIn(asha, '2026-12-01', weights).weightKg).toBe(68)
    expect(withWeighIn(asha, '2026-12-02', weights).weightKg).toBe(68)
    expect(withWeighIn({ ...asha, weightKg: null }, '2026-12-02', weights).weightKg).toBe(66)
    expect(withWeighIn(asha, '', [{ date: '2026-12-01', value: 150, unit: 'lb' }]).weightKg).toBe(68)
    expect(withWeighIn(asha, '2026-11-20', []).weightKg).toBe(68)
  })
})

describe('a sent diet and details that changed', () => {
  const diet = { publishedAt: '2026-12-20T10:00:00Z', content: toContent(foods, asha, newDiet(asha), 'x') }, after = answers => ({ updatedAt: '2026-12-21T10:00:00Z', answers: { ...asha, ...answers } })
  it('calls for a look at the diet when it may no longer fit', () => {
    expect(dietDoubt(foods, after({}), diet)).toBe(null)
    expect(dietDoubt(foods, after({ health: ['kidney'] }), diet)).toEqual([])
    expect(dietDoubt(foods, after({ otherAllergy: 'kiwi' }), diet)).toEqual([])
    expect(dietDoubt(foods, after({ allergies: ['egg'] }), diet)).toContain('boiled egg')
    expect(dietDoubt({}, after({ otherAllergy: 'kiwi' }), { ...diet, content: { name: 'typed', meals: [{ id: 'a', name: 'b', items: [{ name: 'Dosa', portion: '2' }] }] } })).toEqual([])
  })
  it('says nothing about answers that were there before', () => {
    expect(dietDoubt(foods, { ...after({ health: ['kidney'] }), updatedAt: '2026-12-19T10:00:00Z' }, diet)).toBe(null)
    expect(dietDoubt(foods, null, diet)).toBe(null); expect(dietDoubt(foods, after({}), null)).toBe(null)
  })
})
