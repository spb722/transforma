import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import RestDays, { restDaysOf } from './RestDays.jsx'
import { changeTarget, newDiet, recommend, restLimits, targetsOf, withRestCut } from '../../lib/coaching/diet-maker.js'

const answers = { goal: 'lose', sex: 'f', birthYear: new Date().getFullYear() - 29, heightCm: 162, weightKg: 68, activity: 1, diet: 'all', allergies: [], otherAllergy: '', meals: null, health: [], injury: '' }
const state = newDiet(answers), kcal = n => n.toLocaleString('en-US')
const html = (state, more) => renderToStaticMarkup(<RestDays name="Asha" answers={answers} state={state} restDays={3} change={() => {}} {...more} />)
const visible = out => out.replace(/<[^>]*>/g, ' ').replaceAll('&#x27;', '\'').replace(/\s+/g, ' ')
const cut = 150

describe('fewer calories on rest days', () => {
  it('is off at first and says how many rest days there are', () => {
    const out = html(state)
    expect(out).toContain('role="switch" aria-checked="false"'); expect(out).not.toContain('disabled'); expect(visible(out)).toContain('Asha has 3 rest days a week'); expect(visible(out)).not.toContain('kcal')
    expect(visible(html(state, { restDays: 1 }))).toContain('Asha has 1 rest day a week')
  })
  it('shows the calories of a rest day and of the whole week', () => {
    const text = visible(html(withRestCut(state, cut))), full = targetsOf(answers, state).calories
    for (const part of [`${kcal(full - cut)} kcal`, '150 less than on workout days', 'You see each one on the day, and how much protein is left.', 'Over the whole week that is about']) expect(text).toContain(part)
  })
  it('stops at what the body needs at rest, and says so', () => {
    let low = state
    while (targetsOf(answers, low).calories > recommend(answers, low).rest + 150) low = changeTarget(answers, low, 'calories', -50)
    const out = html(withRestCut(low, 100))
    expect(out).toMatch(/aria-label="Fewer calories on rest days" disabled/); expect(visible(out)).toMatch(/This is the lowest\. Asha’s body needs about 1,\d+ kcal even at rest\./)
  })
  it('follows the calories when they are lowered afterwards', () => {
    let low = withRestCut(state, 200)
    while (targetsOf(answers, low).calories > recommend(answers, low).rest + 100) low = changeTarget(answers, low, 'calories', -50)
    expect(visible(html(low))).not.toContain('200 less'); expect(html(low)).toMatch(/role="switch"/)
  })
  it('does not name the body’s needs when it is the carbs that run out', () => {
    const answersOf = { ...answers, activity: 3, goal: 'gain' }, full = { ...newDiet(answersOf), set: { protein: 150, fat: 95 } }
    const { most } = restLimits(answersOf, full), text = visible(html(withRestCut(full, most), { answers: answersOf }))
    expect(text).toContain('With less, hardly any rice or bread would be left.'); expect(text).not.toContain('even at rest')
  })
  it('is not offered with a condition where the doctor’s numbers count', () => expect(html(state, { answers: { ...answers, health: ['diabetes'] } })).toBe(''))
  it('is not offered with an older server', () => expect(html(state, { restDays: undefined })).toBe(''))
  it('cannot be switched on without a workout plan, or without a rest day in it', () => {
    for (const [restDays, words] of [[null, 'Asha has no workout plan yet, so there are no rest days.'], [0, 'Asha’s workout plan has no rest days.']]) {
      const out = html(state, { restDays }); expect(out).toMatch(/role="switch"[^>]*aria-disabled="true"/); expect(out).not.toMatch(/ disabled/); expect(visible(out)).toContain(words)
      const on = html(withRestCut(state, cut), { restDays }); expect(on).toMatch(/aria-checked="true"/); expect(on).not.toMatch(/role="switch"[^>]*disabled/)
    }
  })
})

describe('the rest days in a week', () => {
  const plan = (...days) => ({ meals: null, workout: { content: { days: days.map(weekdays => ({ weekdays })) } } })
  it('counts the weekdays without a workout', () => { expect(restDaysOf(plan([1, 4], [2], [6]))).toBe(3); expect(restDaysOf(plan([1, 2, 3, 4, 5, 6, 7]))).toBe(0) })
  it('is null without a plan and undefined with an older server', () => { expect(restDaysOf({ meals: null, workout: null })).toBe(null); expect(restDaysOf({ ...plan([1]), meals: undefined })).toBe(undefined) })
})
