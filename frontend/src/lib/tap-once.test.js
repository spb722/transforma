import { afterEach, expect, it, vi } from 'vitest'
import { tapOnce } from './tap-once.js'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
it('a quick second tap does nothing, a later one counts', () => {
  vi.useFakeTimers(); const list = new Set(); vi.stubGlobal('document', { documentElement: { classList: { contains: x => list.has(x), add: x => list.add(x), remove: x => list.delete(x) } } })
  const run = vi.fn()
  tapOnce(run); expect(list.has('tapped')).toBe(true)
  vi.advanceTimersByTime(300); tapOnce(run); expect(run).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(300); tapOnce(run); expect(run).toHaveBeenCalledTimes(2)
})
