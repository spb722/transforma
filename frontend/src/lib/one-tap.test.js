import { afterAll, expect, it, vi } from 'vitest'

const page = new EventTarget(); vi.stubGlobal('window', page)
const { oneTap, tapped } = await import('./one-tap.js')
afterAll(() => vi.unstubAllGlobals())
// Whether a tap reaches the page.
const tap = (at, x, y, detail = 1) => {
  const event = Object.assign(new Event('click', { cancelable: true }), { clientX: x, clientY: y })
  Object.defineProperties(event, { detail: { value: detail }, timeStamp: { value: at } })
  return page.dispatchEvent(event)
}
it('the second of two quick taps does nothing once something has come up under it', () => {
  expect(tap(1000, 200, 700)).toBe(true); oneTap()
  expect(tap(1130, 204, 706)).toBe(false)
  expect(tap(1230, 200, 700, 0)).toBe(true)                // a key
  expect(tap(1400, 200, 700)).toBe(true)                   // a tap of its own
})
it('a tap somewhere else counts, and so do quick ones on what stays', () => {
  tap(3000, 300, 300); oneTap()
  expect(tap(3120, 300, 352)).toBe(true)
  expect([tap(3220, 50, 50), tap(3320, 50, 50)]).toEqual([true, true])
})
it('a window that comes late is not answered by an impatient tap', () => {
  tap(5000, 200, 700); tap(5900, 200, 700); oneTap()
  expect(tap(6100, 200, 700)).toBe(false)
})
it('the same for what acts when the finger is lifted (the glass bar), and the click behind it is the same tap', () => {
  const up = at => tapped({ timeStamp: at, clientX: 200, clientY: 800 })
  expect(up(9000)).toBe(true); oneTap()
  expect(tap(9002, 200, 800)).toBe(false)
  expect(up(9150)).toBe(false)
  expect(up(9450)).toBe(true)
})
