import { describe, expect, it } from 'vitest'
import { EXDB } from './exercises.js'
import { LIFTS } from './lifts3d.js'
import { COMMON, searchExercises } from './exercise-search.js'

const names = (query, list = EXDB, used) => searchExercises(list, query, used).map(e => e.n)

describe('searchExercises', () => {
  it('finds a name however its words are joined', () => {
    for (const query of ['pushup', 'push up', 'push-up', 'Push Ups']) expect(names(query)[0]).toBe('push-up')
    for (const query of ['pullup', 'pull up', 'pull-ups']) expect(names(query)[0]).toBe('pull-up')
    expect(names('lat pull down')).toEqual(names('lat pulldown'))
    expect(names('lat pull down')[0]).toBe('cable pulldown')
    expect(names('situp').length).toBeGreaterThan(3)
  })
  it('knows gym short names', () => {
    expect(names('rdl')[0]).toMatch(/romanian deadlift/)
    expect(names('ohp')[0]).toMatch(/overhead press/)
    expect(names('db bench press')[0]).toBe('dumbbell bench press')
  })
  it('puts common exercises first', () => {
    expect(names('squat').slice(0, 3)).toContain('barbell full squat')
    expect(names('bench press')[0]).toBe('barbell bench press')
    expect(names('bicep curl').slice(0, 3)).toContain('dumbbell biceps curl')
    expect(names('leg press')[0]).toBe('sled 45° leg press')
  })
  it('has names in Latin letters only, so that what is typed finds them', () => {
    expect(EXDB.filter(e => /(?!\p{Script=Latin})\p{L}/u.test(e.n)).map(e => e.n)).toEqual([])
    for (const query of ['sled 45 leg press', 'sled 45° leg press', '45 leg press']) expect(names(query)).toContain('sled 45° leg press')
  })
  it('accepts the words in any order', () => expect(names('squat barbell full')[0]).toBe('barbell full squat'))
  it('still finds by muscle, equipment and own description', () => {
    expect(names('kettlebell').length).toBeGreaterThan(20)
    expect(names('knee friendly', [{ id: 'c1', n: 'My thing', bp: 'back', tg: '', eq: 'custom', desc: 'Knee friendly', custom: true }])).toEqual(['My thing'])
  })
  it('puts your own and used exercises before common ones', () => {
    const own = { id: 'c1', n: 'Garage squat', bp: 'upper legs', tg: '', eq: 'custom', custom: true }
    expect(names('squat', [...EXDB, own])[0]).toBe('Garage squat')
    const band = EXDB.find(e => e.n === 'band squat')
    expect(names('squat', EXDB, { [band.id]: 2 })[0]).toBe('band squat')
  })
  it('finds the exercises with a lesson in 3D', () => {
    const lessons = EXDB.filter(e => LIFTS[e.id]).map(e => e.n)
    expect(names(' 3D ').sort()).toEqual(lessons.sort())
    expect(names('3d curl')).toEqual(['barbell curl'])
  })
  it('returns nothing for nonsense', () => expect(names('zzqx')).toEqual([]))
  it('keeps every exercise when nothing is typed', () => expect(names('  ')).toHaveLength(EXDB.length))
  it('lists only common names that exist', () => {
    const all = new Set(EXDB.map(e => e.n))
    expect([...COMMON].filter(name => !all.has(name))).toEqual([])
  })
})
