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
    expect(keepDietDraft('t1', 'r1', { version: 2, careAt: null, state })).toBe(true)
    expect(dietDraft('t2', 'r1')).toBe(null); expect(dietDraft('t1', 'r2')).toBe(null)
    expect(Object.values(kept).join()).not.toMatch(/peanut|health|diabetes/)
    expect(startDiet(dietDraft('t1', 'r1'), asha)).toEqual(state)
    dropDietDraft('t1', 'r1'); expect(dietDraft('t1', 'r1')).toBe(null)
  })
  it('says when the browser cannot keep it', () => {
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('full') } })
    expect(keepDietDraft('t1', 'r1', { version: 0, state: newDiet(asha) })).toBe(false)
  })
  it('takes over a new allergy and kind of food', () => {
    keepDietDraft('t1', 'r1', { version: 0, state: newDiet(asha) })
    const now = { ...asha, diet: 'veg', allergies: ['milk'] }, state = startDiet(dietDraft('t1', 'r1'), now)
    expect(state).toMatchObject({ diet: 'veg', allergies: ['milk'] })
    for (const { foodId } of planOf(foods, now, state).flatMap(meal => meal.items)) { expect(foods[foodId].diet).toBe('veg'); expect(foods[foodId].allergens).not.toContain('milk') }
  })
  it('drops the numbers and the kept meals of a draft only when a condition was added since', () => {
    const state = { ...newDiet(asha), set: { calories: 1700 }, picks: { lunch: [] } }, stays = { set: { calories: 1700 }, picks: { lunch: [] } }, gone = { set: {}, picks: {} }
    const reopened = (careAt, answers, care) => { keepDietDraft('t1', 'r1', { version: 0, careAt, state }); return startDiet(dietDraft('t1', 'r1'), answers, { care }) }
    expect(reopened('2026-12-20T10:00:00Z', sick, '2026-12-20T10:00:00Z')).toMatchObject(stays)
    expect(reopened('2026-12-20T10:00:00Z', sick, '2026-12-20T10:00:01Z')).toMatchObject(gone)
    expect(reopened(null, asha, null)).toMatchObject(stays)
    expect(reopened(undefined, sick, '2026-12-20T10:00:00Z')).toMatchObject(gone)
  })
  it('drops those of a sent diet only when a condition was added after it', () => {
    const diet = { publishedAt: '2026-12-20T10:00:00Z', content: toContent(foods, sick, { ...newDiet(asha), set: { calories: 1700 } }, 'x') }
    expect(startDiet(null, sick, { care: '2026-12-19T10:00:00Z', food: '2026-12-21T10:00:00Z' }, diet)).toMatchObject({ set: { calories: 1700 } })
    expect(startDiet(null, sick, { care: '2026-12-21T10:00:00Z' }, diet)).toMatchObject({ set: {}, picks: {} })
  })
  it('starts anew for somebody whose diet was typed', () => expect(startDiet(null, asha, null, { content: { name: 'x', meals: [] } })).toEqual(newDiet(asha)))
})

describe('the weight a diet is made for', () => {
  const weights = [{ date: '2026-12-01', value: 66, unit: 'kg' }, { date: '2026-11-01', value: 70, unit: 'kg' }]
  it('is a weigh-in only when its day is after the day the weight was last changed', () => {
    expect(withWeighIn(asha, '2026-11-30', weights).weightKg).toBe(66)
    expect(withWeighIn(asha, '2026-12-01', weights).weightKg).toBe(68)
    expect(withWeighIn(asha, '2026-12-02', weights).weightKg).toBe(68)
    expect(withWeighIn({ ...asha, weightKg: null }, '2026-12-02', weights).weightKg).toBe(66)
    expect(withWeighIn(asha, null, [{ date: '2026-12-01', value: 150, unit: 'lb' }]).weightKg).toBe(68)
    expect(withWeighIn(asha, '2026-11-20', []).weightKg).toBe(68)
  })
})

describe('a sent diet and details that changed', () => {
  const before = '2026-12-19T10:00:00Z', later = '2026-12-21T10:00:00Z', none = { care: null, weight: later, food: before }
  const diet = { publishedAt: '2026-12-20T10:00:00Z', content: toContent(foods, asha, newDiet(asha), 'x') }
  const typed = { ...diet, content: { name: 'typed', meals: [{ id: 'a', name: 'b', items: [{ name: 'Dosa', portion: '2' }] }] } }
  const details = (answers, changed) => ({ answers: { ...asha, ...answers }, changed: { ...none, ...changed } })
  it('calls for a look at a diet from the pages when it may no longer fit', () => {
    expect(dietDoubt(foods, details({}, { food: later }), diet)).toBe(null)
    expect(dietDoubt(foods, details({ health: ['kidney'] }, { care: later }), diet)).toEqual([])
    expect(dietDoubt(foods, details({ otherAllergy: 'kiwi' }, { food: later }), diet)).toEqual([])
    expect(dietDoubt(foods, details({ allergies: ['egg'] }, { food: later }), diet)).toContain('boiled egg')
  })
  it('calls for a look at a typed diet whenever food or a condition changed', () => {
    expect(dietDoubt({}, details({}, { food: later }), typed)).toEqual([])
    expect(dietDoubt({}, details({ health: ['kidney'] }, { care: later }), typed)).toEqual([])
    expect(dietDoubt({}, details({ health: ['kidney'] }, { care: before }), typed)).toBe(null)
  })
  it('says nothing about answers that were there before', () => {
    expect(dietDoubt(foods, details({ health: ['kidney'], otherAllergy: 'kiwi' }, { care: before }), diet)).toBe(null)
    expect(dietDoubt(foods, null, diet)).toBe(null); expect(dietDoubt(foods, details({}, { food: later }), null)).toBe(null)
  })
})
