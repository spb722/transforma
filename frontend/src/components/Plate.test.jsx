import { expect, test, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
vi.mock('../store/useStore.js', () => ({ useStore: selector => selector({ S: {} }) }))
import Plate, { plateWord, Ring, ringParts } from './Plate.jsx'

const lit = html => (html.match(/class="lit"/g) || []).length, all = html => (html.match(/<circle/g) || []).length

test('one part for every set, as many lit as are done, never more than there are', () => {
  expect([all(renderToStaticMarkup(<Plate size={236} parts={9} lit={4} />)), lit(renderToStaticMarkup(<Plate size={236} parts={9} lit={4} />))]).toEqual([9, 4])
  expect(lit(renderToStaticMarkup(<Ring parts={3} lit={7} />))).toBe(3)
  expect(all(renderToStaticMarkup(<Ring parts={24} />))).toBe(24)
  expect(ringParts(0, 0, () => 1).arcs).toEqual([])
})

test('more than 24 parts are one smooth ring, lit in proportion', () => {
  const { whole, arcs } = ringParts(30, 29, () => 1)
  expect([whole, arcs.map(a => a.length)]).toEqual([30, [30, 29]])
  expect(ringParts(40, 0, () => 1).arcs).toHaveLength(1)
})

test('a word too long for the arc leaves only its number', () => {
  expect([plateWord(9, 'sets'), plateWord('102.5', 'kg'), plateWord(12, 'Trainingswochen'), plateWord(12)]).toEqual(['9 sets', '102.5 kg', '12', '12'])
})

test('it says its sentence once, or nothing', () => {
  expect(renderToStaticMarkup(<Plate size={236} parts={9} lit={9} say="9 of 9 sets" />)).toContain('role="img" aria-label="9 of 9 sets"')
  expect(renderToStaticMarkup(<Plate size={236} parts={9} />)).toContain('aria-hidden="true"')
})
