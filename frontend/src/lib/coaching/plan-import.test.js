import { describe, expect, it } from 'vitest'
import { validateWorkoutContent } from '../../../../api/coaching/plans.js'
import { buildImportPrompt, fixupMessage, matchName, normalizeName, parsePlanImport, weekContents } from './plan-import.js'

const reply = plan => 'Here you go!\n```json\n' + JSON.stringify(plan) + '\n```'
const sample = {
  format: 'transforma-plan-import', version: 1, name: 'Test block', unit: 'kg',
  weeks: [
    { week: 1, days: [
      { name: 'Lower', weekday: 'Thu', exercises: [{ name: 'Plank', type: 'time', sets: [{ seconds: 45 }] }, { name: 'Stationary bike', type: 'cardio', sets: [{ minutes: '15' }] }] },
      { name: 'Upper', weekday: 'Mon', exercises: [{ name: 'Barbell bench press', sets: [{ reps: 12, weight: 60 }, { reps: 8, weight: 70 }], restSec: 90, notes: 'RPE 8' }, { name: 'Parallel bar dip', sets: [{ reps: 7 }] }] }
    ] },
    { week: 2, days: [{ name: 'Upper', weekday: 'Mon', exercises: [{ name: 'Barbell bench press', sets: [{ reps: 10, weight: 65 }] }] }] }
  ],
  unmapped: ['Deload if tired']
}

describe('parsePlanImport', () => {
  it('reads a fenced reply, sorts days Monday-first and keeps every set', () => {
    const { plan, errors } = parsePlanImport(reply(sample))
    expect(errors).toBeUndefined()
    expect(plan.weeks[0].days.map(day => day.weekday)).toEqual([1, 4])
    expect(plan.weeks[0].days[0].exercises[0].sets).toEqual([{ reps: 12, weight: 60 }, { reps: 8, weight: 70 }])
    expect(plan.weeks[0].days[1].exercises[1].sets).toEqual([{ minutes: 15, speed: 0 }])
    expect(plan.unmapped).toEqual(['Deload if tired'])
  })

  it('explains problems in plain sentences and builds a fix-up message', () => {
    const broken = structuredClone(sample)
    broken.weeks[0].days[0].weekday = 'Mon'
    broken.weeks[1].days[0].exercises[0].sets = []
    const { errors } = parsePlanImport(JSON.stringify(broken))
    expect(errors).toContain('Week 1 uses Mon twice. Each weekday can hold only one workout.')
    expect(errors.some(error => error.includes('has no sets'))).toBe(true)
    expect(fixupMessage(errors)).toContain('- Week 1 uses Mon twice')
    expect(parsePlanImport('{"oops": ').errors[0]).toMatch(/isn't valid JSON/)
    expect(parsePlanImport('no json here').errors).toHaveLength(1)
  })

  it('reports wrong shapes and bad optional numbers instead of crashing or zeroing them', () => {
    const odd = structuredClone(sample)
    odd.weeks[0].days = {}
    odd.weeks[1].days[0].exercises[0].sets = {}
    expect(parsePlanImport(JSON.stringify(odd)).errors).toEqual(expect.arrayContaining(['Week 1 has no training days.']))
    const heavy = structuredClone(sample)
    heavy.weeks[1].days[0].exercises[0].sets[0].weight = 'heavy'
    heavy.weeks[1].days[0].exercises[0].restSec = -30
    const { errors } = parsePlanImport(JSON.stringify(heavy))
    expect(errors.some(error => error.includes('"weight" that isn\'t a number'))).toBe(true)
    expect(errors.some(error => error.includes('"restSec"'))).toBe(true)
  })

  it('puts the chosen unit in the prompt', () => {
    expect(buildImportPrompt('lb')).toContain('"unit": "lb"')
  })
})

describe('matchName', () => {
  it('auto-matches exact catalog names and gym synonyms', () => {
    expect(matchName('Barbell bench press')).toMatchObject({ status: 'ok', exercise: { n: 'barbell bench press' } })
    expect(matchName('Parallel bar dip')).toMatchObject({ status: 'ok', exercise: { n: 'chest dip' } })
    expect(normalizeName('DB Romanian deadlift')).toBe('dumbbell romanian deadlift')
  })

  it('asks the trainer to confirm near-misses instead of guessing', () => {
    const press = matchName('Barbell overhead press')
    expect(press.status).toBe('check')
    expect(press.candidates.length).toBeGreaterThan(0)
    expect(matchName('Dumbbell incline press').candidates.map(item => item.n)).toContain('dumbbell incline bench press')
    expect(matchName('Zorbing hamster wheel').status).toBe('missing')
  })

  // Real names from a Colorado Experiment import that were suggested as the wrong exercise.
  it('does not swap in a different movement or different equipment', () => {
    expect(matchName('Barbell biceps curl').exercise.n).toBe('barbell curl')
    expect(matchName('Cable biceps curl').exercise.n).toBe('cable curl')
    expect(matchName('High cable biceps curl').exercise.n).not.toMatch(/lying/)
    expect(matchName('Overhead dumbbell triceps extension').exercise.n).not.toMatch(/lying/)
    // The library has no barbell stiff-leg deadlift: say so instead of suggesting the band one.
    expect(matchName('Barbell stiff-leg deadlift').exercise?.eq).not.toBe('band')
    expect(matchName('Stiff-legged deadlift').exercise.eq).not.toBe('band')
    // ...without losing the right answer when the catalog adds a normal qualifier.
    expect(matchName('Lever leg curl').exercise.n).toMatch(/leg curl/)
    expect(matchName('Barbell overhead press').exercise.n).toMatch(/overhead press/)
  })
})

describe('weekContents', () => {
  it('turns each week into a plan the server accepts', () => {
    const { plan } = parsePlanImport(reply(sample))
    const choices = {}
    for (const week of plan.weeks) for (const day of week.days) for (const exercise of day.exercises) {
      const match = matchName(exercise.name)
      choices[normalizeName(exercise.name)] = match.exercise ? { exerciseId: match.exercise.id, name: match.exercise.n } : { custom: true }
    }
    const weeks = weekContents(plan, choices)
    expect(weeks.map(week => week.name)).toEqual(['Test block · Week 1 of 2', 'Test block · Week 2 of 2'])
    for (const week of weeks) expect(() => validateWorkoutContent(week.content)).not.toThrow()
    expect(weeks[0].content.days[0].exercises[0].sets).toHaveLength(2)
  })

  it('gives a custom exercise the same id everywhere it appears', () => {
    const { plan } = parsePlanImport(reply(sample))
    const weeks = weekContents(plan, { [normalizeName('Barbell bench press')]: { custom: true }, [normalizeName('Parallel bar dip')]: { custom: true }, [normalizeName('Plank')]: { custom: true }, [normalizeName('Stationary bike')]: { custom: true } })
    const bench = weeks.flatMap(week => week.content.days.flatMap(day => day.exercises)).filter(exercise => exercise.name === 'Barbell bench press')
    expect(bench).toHaveLength(2)
    expect(bench[0].exerciseId).toBe(bench[1].exerciseId)
    expect(bench[0].entryId).not.toBe(bench[1].entryId)
  })
})
