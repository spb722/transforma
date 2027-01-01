import { beforeEach, expect, it, vi } from 'vitest'
import { useUI } from '../store/useUI.js'
import { closeFirst } from './back.js'

vi.mock('../store/useStore.js', () => ({ useStore: {} }))

// A browser's history, a router that shows what it hears of, and leave-guard.js, which can hold it back.
let pages, at, heard, tell, router, win, hold
const settle = () => new Promise(done => setTimeout(done, 20))
const move = by => setTimeout(() => {
  if (!(at + by in pages)) return
  at += by
  let stopped = false
  const event = { stopImmediatePropagation: () => { stopped = true } }
  heard(event); if (!stopped) router.pop()
})
const shows = name => { router.state = { location: { name } }; tell(router.state) }
beforeEach(() => {
  pages = [{ idx: 0 }, { idx: 1 }, { idx: 2 }]; at = 2; hold = false
  win = { document: { documentElement: { style: {}, getBoundingClientRect() {} } }, history: { get state() { return pages[at] }, replaceState: state => { pages[at] = state }, go: move }, addEventListener: (type, listener) => { heard = listener } }
  router = { navigate: vi.fn(() => shows('again')), state: { location: { name: 2 } }, subscribe: listener => { tell = listener }, pop: vi.fn(() => { if (!hold) shows(at) }) }
  closeFirst(() => router, win)
  useUI.setState({ sheets: [] })
})
const open = options => useUI.getState().openSheet(() => null, options), left = () => useUI.getState().sheets.length
const back = async (by = -1) => { move(by); await settle() }

it('closes the top one each time, then leaves the page', async () => {
  open(); open()
  await back(); expect([left(), at]).toEqual([1, 2])
  await back(); expect([left(), at, win.document.documentElement.style.minHeight]).toEqual([0, 2, ''])
  expect(router.pop).not.toHaveBeenCalled()
  await back(); expect([at, router.state.location.name]).toEqual([1, 1])
})

it('closes first on the way forward too, and after a jump over several pages', async () => {
  await back(-2); open()
  await back(1); expect([left(), at]).toEqual([0, 0])
  await back(2); open()
  await back(-2); expect([left(), at]).toEqual([0, 2])
})

it('keeps a locked one, and the page', async () => {
  open(); open({ locked: true })
  await back(); expect([left(), at]).toEqual([2, 2])
})

it('lets a locked one say itself what Back does', async () => {
  const onBack = vi.fn(); open({ locked: true, onBack })
  await back(); expect([left(), at, onBack.mock.calls.length]).toEqual([1, 2, 1])
})

it('holds nothing back that the app itself does: going back, or a page opened by an address', async () => {
  open()
  win.history.go(-1); await settle(); expect([left(), at]).toEqual([1, 1])
  pages.push(null); await back(2); expect([left(), at, pages[3]]).toEqual([1, 3, { idx: 2 }])
})

it('does not wait for ever when another page has taken the place it would return to', async () => {
  open(); move(-1); setTimeout(() => { pages.length = 2 }, 1); await settle()
  expect(win.document.documentElement.style.minHeight).not.toBe('')
  await new Promise(done => setTimeout(done, 1050))
  expect([left(), at, router.navigate.mock.calls, win.document.documentElement.style.minHeight]).toEqual([0, 1, [[{ name: 2 }, { replace: true, state: undefined }]], ''])
  await back(); expect(at).toBe(0)
})

it('leaves a Back that the router holds back to the router', async () => {
  hold = true; await back(); expect(at).toBe(1)
  open(); win.history.go(1); await settle()                  // it goes back to the page itself, with its question open by now
  expect([left(), at, router.pop.mock.calls.length]).toEqual([1, 2, 2])
  await back(); expect([left(), at, router.pop.mock.calls.length]).toEqual([0, 2, 2])
})
