import { describe, expect, it } from 'vitest'
import { ACTIVITIES, ALLERGIES, DIETS, GOALS, HEALTH, MEALS, STEPS, STEP_NAMES, answered, blankAnswers, careOf, listed, measure, missingForDiet, problemOf, startValue, summaryOf, wheel, withAnswer, without } from './details.js'

const YEAR = 2026
const asha = () => ({
  ...blankAnswers(), goal: 'lose', sex: 'f', birthYear: 1997, heightCm: 162, weightKg: 68, activity: 1,
  diet: 'all', allergies: ['peanut'], meals: ['breakfast', 'lunch', 'evening', 'dinner'], health: []
})
const line = (step, answers, options) => summaryOf(step, answers, { year: YEAR, ...options })

describe('the seven pages', () => {
  it('has the pages and the choices in the agreed order', () => {
    expect(STEPS).toEqual(['goal', 'about', 'body', 'act', 'food', 'meals', 'health'])
    expect(STEPS.every(step => STEP_NAMES[step])).toBe(true)
    const ids = choices => choices.map(choice => choice.id)
    expect(ids(GOALS)).toEqual(['lose', 'gain', 'fit', 'keep'])
    expect(ids(ACTIVITIES)).toEqual([0, 1, 2, 3])
    expect(ids(DIETS)).toEqual(['veg', 'egg', 'all'])
    expect(ids(ALLERGIES)).toEqual(['milk', 'egg', 'peanut', 'tree-nut', 'fish', 'shellfish', 'gluten', 'soy'])
    expect(ids(MEALS)).toEqual(['breakfast', 'mid', 'lunch', 'evening', 'after', 'dinner', 'bed'])
    expect(ids(HEALTH)).toEqual(['diabetes', 'heart', 'kidney', 'preg', 'eating', 'med', 'pain'])
  })

  it('starts with nothing answered', () => {
    for (const step of STEPS) {
      expect(answered(step, blankAnswers())).toBe(false)
      expect(line(step, blankAnswers())).toBe('')
    }
    expect(missingForDiet(blankAnswers())).toEqual(['age', 'sex', 'height', 'weight', 'daily activity'])
  })

  it('takes away the answers of one page only', () => {
    for (const step of STEPS) {
      const rest = without(step, asha())
      expect(STEPS.filter(other => !answered(other, rest))).toEqual([step])
    }
    expect(without('body', { ...asha(), units: { height: 'ft', weight: 'lb' } }).units).toEqual({ height: 'ft', weight: 'lb' })
  })
})

describe('wheels', () => {
  it('shows every height and weight that can be stored', () => {
    const ends = (kind, unit) => { const { values, text } = wheel(kind, unit); return [text(values[0]), text(values[1]), text(values.at(-1))] }
    expect(ends('height', 'cm')).toEqual(['120 cm', '121 cm', '220 cm'])
    expect(ends('height', 'ft')).toEqual(['3 ft 11 in', '4 ft 0 in', '7 ft 3 in'])
    expect(ends('weight', 'kg')).toEqual(['30 kg', '30.5 kg', '200 kg'])
    expect(ends('weight', 'lb')).toEqual(['66 lb', '67 lb', '440 lb'])
  })

  it('never stores a number the server refuses', () => {
    for (const [kind, unit, low, high] of [['height', 'cm', 120, 220], ['height', 'ft', 120, 220], ['weight', 'kg', 30, 200], ['weight', 'lb', 30, 200]]) {
      const { values, toStored } = wheel(kind, unit)
      for (const value of values) {
        expect(toStored(value)).toBeGreaterThanOrEqual(low)
        expect(toStored(value)).toBeLessThanOrEqual(high)
        expect(Math.round(toStored(value) * 10) / 10).toBe(toStored(value))
      }
    }
  })

  it('comes back to the same place for every value it can show', () => {
    for (const [kind, unit] of [['height', 'cm'], ['height', 'ft'], ['weight', 'kg'], ['weight', 'lb']]) {
      const { values, toStored, nearest } = wheel(kind, unit)
      values.forEach((value, i) => expect(nearest(toStored(value))).toBe(i))
    }
  })

  it('stands at the nearest value', () => {
    const at = (kind, unit, stored) => { const { values, text, nearest } = wheel(kind, unit); return text(values[nearest(stored)]) }
    expect(at('height', 'ft', 163)).toBe('5 ft 4 in')
    expect(at('weight', 'lb', 60.5)).toBe('133 lb')
    expect(at('weight', 'kg', 60.3)).toBe('60.5 kg')
    expect(at('weight', 'kg', 500)).toBe('200 kg')
  })

  it('changes the unit without touching the stored numbers', () => {
    let answers = { ...asha(), heightCm: 163, weightKg: 60.3 }
    for (const units of [{ height: 'ft' }, { weight: 'lb' }, { height: 'cm' }, { weight: 'kg' }]) answers = withAnswer('body', answers, { units })
    expect(answers).toEqual({ ...asha(), heightCm: 163, weightKg: 60.3 })
  })

  it('starts at a usual value, or at what is known', () => {
    const start = (kind, sex, last) => startValue(kind, { ...blankAnswers(), sex }, last)
    expect([start('height', 'f'), start('height', 'm'), start('height', null)]).toEqual([160, 170, 165])
    expect([start('weight', 'f'), start('weight', 'm'), start('weight', null)]).toEqual([60, 70, 65])
    expect(start('weight', 'f', 71.4)).toBe(71.4)
    expect(start('height', 'f', 71.4)).toBe(160)
    expect(startValue('weight', asha(), 71.4)).toBe(68)
  })
})

describe('year of birth', () => {
  it('is for people from 18 to 100, or left open', () => {
    const problem = birthYear => problemOf('about', { ...blankAnswers(), birthYear }, YEAR)
    expect(problem(null)).toBe('')
    expect(problem(2008)).toBe('')
    expect(problem(1926)).toBe('')
    expect(problem(2009)).toBe('Transforma is for people of 18 and older.')
    for (const wrong of [0, 19, 199, 1925, 2027, 1997.5, NaN]) expect(problem(wrong)).toBe('Check the year of birth. It needs four digits.')
  })
  it('is only a matter of its own page', () => expect(problemOf('goal', { ...blankAnswers(), birthYear: 2020 }, YEAR)).toBe(''))
})

describe('rules between answers', () => {
  const tap = (answers, ...patches) => patches.reduce((now, patch) => withAnswer('', now, patch), answers)

  it('switches allergies on and off; no allergy stands alone', () => {
    expect(tap(blankAnswers(), { allergies: 'milk' }, { allergies: 'soy' }).allergies).toEqual(['milk', 'soy'])
    expect(tap(blankAnswers(), { allergies: 'milk' }, { allergies: 'milk' }).allergies).toBe(null)
    expect(tap(blankAnswers(), { allergies: 'milk' }, { otherAllergy: 'kiwi' }, { allergies: 'none' })).toMatchObject({ allergies: [], otherAllergy: '' })
    expect(tap(blankAnswers(), { allergies: 'none' }, { allergies: 'none' }).allergies).toBe(null)
    expect(tap(blankAnswers(), { allergies: 'none' }, { allergies: 'fish' }).allergies).toEqual(['fish'])
    expect(tap(blankAnswers(), { allergies: 'none' }, { otherAllergy: 'kiwi' })).toMatchObject({ allergies: null, otherAllergy: 'kiwi' })
  })

  it('takes whole lists too', () => {
    expect(tap(asha(), { otherAllergy: 'kiwi' }, { allergies: [] })).toMatchObject({ allergies: [], otherAllergy: '' })
    expect(tap(asha(), { allergies: null }).allergies).toBe(null)
    expect(tap(asha(), { meals: [] }).meals).toBe(null)
    expect(tap(asha(), { healthHidden: true }, { health: ['pain'] })).toMatchObject({ health: ['pain'], healthHidden: false })
  })

  it('keeps none of these, rather not say and the conditions apart', () => {
    expect(tap(asha(), { health: 'med' }).health).toEqual(['med'])
    expect(tap(asha(), { health: 'med' }, { health: 'med' }).health).toBe(null)
    expect(tap(asha(), { health: 'med' }, { health: 'none' }).health).toEqual([])
    expect(tap(asha(), { health: 'med' }, { healthHidden: true })).toMatchObject({ health: null, healthHidden: true })
    expect(tap(asha(), { healthHidden: true }, { health: 'med' })).toMatchObject({ health: ['med'], healthHidden: false })
    expect(tap(asha(), { healthHidden: true }, { health: 'none' })).toMatchObject({ health: [], healthHidden: false })
  })

  it('forgets the injury with the pain, and pregnancy for a man', () => {
    const hurt = tap(asha(), { health: 'pain' }, { injury: 'left knee' })
    expect(hurt.injury).toBe('left knee')
    expect(tap(hurt, { health: 'pain' }).injury).toBe('')
    expect(tap(hurt, { healthHidden: true }).injury).toBe('')
    expect(tap(hurt, { health: 'preg' }, { sex: 'm' }).health).toEqual(['pain'])
    // Only that one was ticked: health is open again, not "none of these".
    expect(tap(asha(), { health: 'preg' }, { sex: 'm' }).health).toBe(null)
  })

  it('does not change the answers it was given', () => {
    const before = asha()
    tap(before, { allergies: 'milk' }, { health: 'med' }, { units: { height: 'ft' } })
    expect(before).toEqual(asha())
  })
})

describe('one line for the check page', () => {
  it('says each answer in short', () => {
    expect(STEPS.map(step => line(step, asha()))).toEqual([
      'Lose fat', 'about 29 years, female', '162 cm, 68 kg', 'On my feet sometimes', 'Eats all, allergy: peanut',
      'Breakfast, lunch, evening snack, dinner', 'Nothing to watch'
    ])
    expect(line('act', asha(), { own: false })).toBe('On their feet sometimes')
    expect(line('act', { ...asha(), activity: 0 }, { own: false })).toBe('Mostly sitting')
  })

  it('copes with half a page', () => {
    expect(line('about', { ...asha(), sex: null })).toBe('about 29 years')
    expect(line('body', { ...asha(), heightCm: null })).toBe('68 kg')
    expect(line('food', { ...asha(), diet: null, allergies: [] })).toBe('no allergy')
    expect(line('food', { ...asha(), diet: null, allergies: ['tree-nut'], otherAllergy: ' Kiwi ' })).toBe('allergy: other nuts, Kiwi')
    expect(line('food', { ...asha(), allergies: null })).toBe('Eats all')
  })

  it('shows height and weight in the unit that was chosen', () => {
    const answers = { ...asha(), heightCm: 163, weightKg: 60.3 }
    expect(line('body', answers)).toBe('163 cm, 60.3 kg')
    expect(line('body', { ...answers, units: { height: 'ft', weight: 'lb' } })).toBe('5 ft 4 in, 133 lb')
    expect(line('body', { ...answers, heightCm: null, units: { height: 'ft', weight: 'lb' } })).toBe('133 lb')
    expect(measure('height', { ...answers, heightCm: null })).toBe('')
  })

  it('names health answers', () => {
    expect(line('health', { ...asha(), health: null, healthHidden: true })).toBe('Prefers not to say')
    expect(line('health', { ...asha(), health: ['pain', 'diabetes'], injury: 'left knee' })).toBe('Diabetes, injury or pain when moving (left knee)')
  })

  it('leaves the capitals of a translation alone', () => {
    const german = { Breakfast: 'Frühstück', Lunch: 'Mittagessen' }
    expect(listed(['Breakfast', 'Lunch', 'Dinner'], text => german[text] || text)).toBe('Frühstück, Mittagessen, dinner')
  })
})

describe('for the trainer', () => {
  it('names what is missing for a diet', () => {
    expect(missingForDiet(asha())).toEqual([])
    expect(missingForDiet({ ...asha(), activity: 0 })).toEqual([])
    expect(missingForDiet({ ...asha(), heightCm: null, activity: null })).toEqual(['height', 'daily activity'])
  })
  it('names the conditions that stop suggested numbers', () => {
    expect(careOf({ ...asha(), health: ['med', 'pain', 'diabetes'] })).toEqual(['Diabetes', 'Medicine every day'])
    for (const id of ['diabetes', 'heart', 'kidney', 'preg', 'eating', 'med']) expect(careOf({ ...asha(), health: [id] })).toHaveLength(1)
    for (const health of [null, [], ['pain']]) expect(careOf({ ...asha(), health })).toEqual([])
  })
})
