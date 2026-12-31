import { expect, it } from 'vitest'
import { endOf } from './finish.js'

const w = (done, open = 0) => ({ start: 0, end: 41.9 * 60000, entries: [{ id: 'a', sets: [...Array(done).fill({ w: 10, r: 5, done: true }), ...Array(open).fill({ w: 10, r: 5, done: false })] }] })
it('the first heavier weight is the biggest, before any estimate; the rest keep their order, weights first', () => {
  const est = { id: 'a', est: 70, prev: 66 }, first = { id: 'b', w: 60, prev: 57.5 }, second = { id: 'c', w: 40, prev: 30 }
  expect(endOf(w(1), 1, [est, first, second])).toMatchObject({ big: first, more: [second, est] })
  expect(endOf(w(1), 1, [est])).toMatchObject({ big: est, more: [] }); expect(endOf(w(1), 1, []).big).toBe(undefined)
})
it('complete is every set and at least one', () => {
  expect(endOf(w(3), 3, [])).toMatchObject({ done: 3, complete: true, minutes: 41, volume: 150 })
  expect(endOf(w(2, 1), 3, []).complete).toBe(false); expect(endOf(w(0, 3), 3, []).complete).toBe(false)
})
