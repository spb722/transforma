import { afterEach, expect, it, vi } from 'vitest'
import { backTo, setNav, visited } from './nav.js'

vi.useFakeTimers()
const nav = vi.fn(), go = (idx, path) => { vi.advanceTimersByTime(500); vi.stubGlobal('window', { history: { state: { idx } } }); visited(path) }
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
it('does not go back twice for two quick taps', () => {
  go(0, '/home'); go(1, '/studio'); go(2, '/studio/clients/a')
  vi.stubGlobal('window', { history: { state: { idx: 1 } } })                      // the browser is there, the page not yet
  backTo('/studio')
  expect(nav).not.toHaveBeenCalled()
})
it('goes back once for two taps before the browser has moved, and again for a later one', () => {
  go(0, '/home'); go(1, '/studio'); go(2, '/studio/clients/a')
  backTo('/studio'); vi.advanceTimersByTime(200); backTo('/studio')
  expect(nav).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(300); backTo('/studio')                                   // they were asked, and stayed
  expect(nav).toHaveBeenCalledTimes(2)
})
it('goes one page back after a reload, when only that page opens this one', () => {
  go(7, '/plan/r/a'); backTo('/plan/day/x', { replace: true, opener: true })
  expect(nav.mock.calls[0][0]).toBe(-1)
  go(0, '/plan/r/a'); backTo('/plan/day/x', { replace: true, opener: true })        // nothing is behind: a new tab
  expect(nav.mock.calls[1]).toEqual(['/plan/day/x', { replace: true }])
})
it('can take the place of the page it leaves', () => {
  go(0, '/studio/clients/a'); backTo('/studio', { replace: true })
  expect(nav.mock.calls).toEqual([['/studio', { replace: true }]])
})
