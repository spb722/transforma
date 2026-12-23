import { expect, it, vi } from 'vitest'

vi.mock('../store/useStore.js', () => ({ useStore: vi.fn() }))
const { syncBadge } = await import('./sync-badge.js')
const fine = { signedIn: true, synced: true, online: true, unsent: false }

it('says Synced only when nothing suggests otherwise', () => {
  expect(syncBadge(fine)).toBe('Synced')
  expect(syncBadge({ ...fine, unsent: true })).toBeNull()
  expect(syncBadge({ ...fine, online: false })).toBeNull()
  expect(syncBadge({ ...fine, synced: false })).toBeNull()
})
it('tells guests their data is on this device, online or not', () => {
  expect(syncBadge({ ...fine, signedIn: false })).toBe('On this device')
  expect(syncBadge({ signedIn: false, synced: false, online: false, unsent: false })).toBe('On this device')
})
