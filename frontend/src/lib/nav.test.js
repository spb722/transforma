import { afterEach, expect, it, vi } from 'vitest'
import { backTo, setNav, visited } from './nav.js'

const nav = vi.fn(), go = (idx, path) => { vi.stubGlobal('window', { history: { state: { idx } } }); visited(path) }
setNav(nav)
afterEach(() => { vi.unstubAllGlobals(); nav.mockClear() })

it('goes back over the pages in between, to the last visit of the page', () => {
  go(0, '/studio'); go(1, '/home'); go(2, '/studio'); go(3, '/studio/clients/a'); go(4, '/studio/clients/a/fees'); go(5, '/studio/clients/a')
  backTo('/studio')
  expect(nav.mock.calls.map(([to]) => to)).toEqual([-3])
})
it('opens the page when it is not behind this one', () => {
  go(0, '/home'); go(1, '/studio'); go(0, '/home'); go(1, '/studio/clients/a')     // the list was left by Back
  backTo('/studio')
  go(7, '/studio/clients/a')                                                       // after a reload nobody knows what is behind
  backTo('/studio')
  expect(nav.mock.calls.map(([to]) => to)).toEqual(['/studio', '/studio'])
})
