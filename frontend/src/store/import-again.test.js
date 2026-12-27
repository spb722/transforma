// The website's own import, and the store that saves it: one file, imported twice.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mergeImport, parseImport } from '../lib/import-csv.js'
import { saveWorkout } from '../lib/workout-edit.js'

const FILE = ['title,start_time,end_time,exercise_title,set_index,set_type,weight_kg,reps,rpe',
  'Push,"12 Jan 2026, 18:00","12 Jan 2026, 19:00",Bench Press (Barbell),0,normal,60,10,',
  'Pull,"14 Jan 2026, 18:00","14 Jan 2026, 19:00",Bent Over Row (Barbell),0,normal,50,8,'].join('\n')

let store
beforeEach(async () => {
  const values = new Map()
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible' }
  vi.resetModules()
  store = (await import('./useStore.js')).useStore
})
afterEach(() => { delete globalThis.localStorage; delete globalThis.document })

const S = () => store.getState().S
const importFile = () => { let result; store.getState().update(s => { result = mergeImport(s, parseImport(FILE, { unit: s.unit })) }); return result }
const summary = () => S().workouts.map(w => `${w.d} ${w.entries[0].sets[0].w}`)
const edit = (id, change) => store.getState().update(s => {
  const workout = JSON.parse(JSON.stringify(s.workouts.find(w => w.id === id)))
  change(workout)
  saveWorkout(s, workout)
})

it('a workout whose date was corrected survives the same file and a later edit', () => {
  expect(importFile()).toEqual({ added: 2, skipped: 0 })
  const { id } = S().workouts[0]
  edit(id, w => { w.d = '2026-01-10' })
  expect(importFile()).toEqual({ added: 0, skipped: 2 })
  expect(summary()).toEqual(['2026-01-10 60', '2026-01-14 50'])
  edit(id, w => { w.entries[0].sets[0].w = 65 })
  expect(summary()).toEqual(['2026-01-10 65', '2026-01-14 50'])
  expect(new Set(S().workouts.map(w => w.id)).size).toBe(2)
})

it('brings back only what was deleted', () => {
  importFile()
  const { id } = S().workouts[0]
  store.getState().update(s => { s.workouts = s.workouts.filter(w => w.id !== id) })
  expect(importFile()).toEqual({ added: 1, skipped: 1 })
  expect(summary()).toEqual(['2026-01-12 60', '2026-01-14 50'])
})

it('says before importing what the import will do', async () => {
  importFile()
  edit(S().workouts[0].id, w => { w.d = '2026-01-10' })
  vi.resetModules()                                        // the page is opened again
  store = (await import('./useStore.js')).useStore
  const before = JSON.stringify(S())
  const { ImportSummary } = await import('../sheets.jsx')
  const html = renderToStaticMarkup(createElement(ImportSummary, { parsed: parseImport(FILE, { unit: S().unit }), close: () => {} }))
  expect(html).toContain('2 days already have data here')
  expect(html).toContain('disabled=')                       // nothing to import
  expect(JSON.stringify(S())).toBe(before)                 // looking changes nothing
})
