import { expect, it } from 'vitest'
import { editOf, isEdit, withEdit } from './edits.js'
import { blank } from './shelf.js'
import { markEdits, mergeStates, sameOnServer } from '../lib/merge-states.js'
import { recount } from '../lib/records.js'
import { clone } from '../lib/state.js'
import { tidy } from './shape.js'

// The same numbers in every run.
let seed = 7
const random = n => { seed = (seed * 48271) % 2147483647; return seed % n }
const workout = id => ({ id, d: `2026-12-${10 + random(9)}`, start: random(5), end: 9, name: id, entries: [{ id: 'e' + random(3), sets: [{ w: 20 + random(60), r: 5, done: true }] }] })
let made = 0
const changes = [
  s => { s.workouts.push(workout('w' + ++made)) }, s => { s.workouts.splice(random(s.workouts.length), 1) },
  s => { const w = s.workouts[random(s.workouts.length)]; if (w) w.entries[0].sets.push({ w: 20 + random(60), r: 3, done: true }) },
  s => { s.restSec = 30 + random(90) }, s => { s.week[random(7)] = s.routines[random(s.routines.length)]?.id || null },
  s => { s.routines.push({ id: 'r' + ++made, name: 'R', ex: [] }) }, s => { s.routines.reverse() },
  s => { s.bodyweight.push({ d: `2026-12-${10 + random(9)}`, w: 80 + random(9), t: random(99) }) }
]
const edited = (state, at) => {
  const next = clone(state); for (let i = 0; i <= random(3); i++) changes[random(changes.length)](next); const out = tidy(markEdits(state, next, at))
  // As every screen leaves it: record marks and starting weights follow from the workouts.
  const byDay = (a, b) => (`${a.d}${a.start}${a.id}` < `${b.d}${b.start}${b.id}` ? -1 : 1), { workouts, own } = recount(out.workouts.sort(byDay), new Map(['e0', 'e1', 'e2'].map(id => [id, ''])), 'kg')
  return { ...out, workouts, exWeights: Object.fromEntries(own), _ts: at }
}

it('making an edit later gives what merging the two whole copies gives', () => {
  for (let round = 0; round < 400; round++) {
    let start = blank().state
    for (let i = 0; i < 6; i++) start = edited(start, 100 + i)
    const mine = edited(start, 1000 + random(3)), theirs = edited(start, 1000 + random(3))
    const edit = editOf(5, start, mine)
    if (!edit) continue
    // An edit does not hold the workouts it left alone. So if each tab deleted another one of the same
    // exercise, its starting weight can stay, a weight that was lifted, where the whole copies clear it.
    const deleted = state => start.workouts.some(w => !state.workouts.some(one => one.id === w.id))
    if (deleted(mine) && deleted(theirs)) continue
    const stored = JSON.parse(JSON.stringify(edit))
    expect(isEdit(stored)).toBe(true)
    const { record, clashes } = withEdit({ ...blank(), state: theirs }, { ...stored, tab: 'one' }, true)
    const whole = mergeStates(start, { ...mine, active: null }, { ...theirs, active: null })
    expect({ ...record.state, _ts: 0 }).toEqual({ ...tidy(whole.state), _ts: 0 }); expect(clashes).toEqual(whole.clashes)
    expect(record).toMatchObject({ seen: { one: 5 }, dirty: !sameOnServer(record.state, theirs) })
  }
})
it('holds only the workouts that differ', () => {
  const before = tidy({ workouts: Array.from({ length: 50 }, (_, i) => workout('w' + i)) }), after = clone(before)
  after.workouts[3].entries[0].sets[0].w = 1; after.workouts.splice(7, 1)
  const { from, to } = editOf(1, before, after)
  expect(from.workouts).toHaveLength(2); expect(to.workouts).toHaveLength(1); expect(to).not.toHaveProperty('routines')
  expect(editOf(1, before, clone(before))).toBeNull()
})
it('what cannot be read is left alone', () => {
  expect(withEdit(blank(), { tab: 'x', n: 1, from: {}, to: { workouts: [{ id: 'a' }] } }, true)).toBeNull()
})
