import { expect, it } from 'vitest'
import { cellAt } from './drop.js'

// What a tap, a drag and a refused change do is tested with a real page in e2e/29-glass.mjs.
it('the cell under the finger, also when one is wider, and the nearest one beside the row', () => {
  const cells = [{ mid: 30, w: 50 }, { mid: 95, w: 80 }, { mid: 160, w: 50 }]
  expect([-40, 5, 54.9, 55, 134, 136, 400].map(x => cellAt(cells, x))).toEqual([0, 0, 0, 1, 1, 2, 2])
})
