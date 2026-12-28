import { beforeEach, expect, it, vi } from 'vitest'

const { api, passkeyDelete, store } = vi.hoisted(() => ({ api: vi.fn(), passkeyDelete: vi.fn(), store: { user: null, setUser: vi.fn(), forgetDeleted: vi.fn() } }))
vi.mock('./api.js', () => ({ api, passkeyDelete }))
vi.mock('../store/useStore.js', () => ({ useStore: { getState: () => store, setState: patch => Object.assign(store, patch) } }))
import { agree, deleteAccount, mustAgree } from './account.js'

beforeEach(() => { vi.clearAllMocks(); api.mockReset(); passkeyDelete.mockReset(); Object.assign(store, { user: { id: 'a', agreed: null }, config: { terms: '2' } }) })

it('asks members who have not agreed to the version of now, and nobody else', () => {
  const ask = (user, { terms = '2', active = null } = {}) => mustAgree({ terms }, user, { active })
  expect(ask({ agreed: null })).toBe(true)
  expect(ask({ agreed: '1' })).toBe(true)
  expect(ask({ agreed: '2' })).toBe(false)
  expect(ask(null)).toBe(false)
  expect(ask({}), 'not heard from the server yet').toBe(false)
  expect(ask({ agreed: null }, { active: { name: 'Push' } }), 'during a workout').toBe(false)
  expect(mustAgree({}, { agreed: null }, {}), 'a server without terms').toBe(false)
  expect(mustAgree(null, { agreed: null }, {}), 'offline').toBe(false)
})
it('takes the new version when the texts changed meanwhile', async () => {
  api.mockRejectedValueOnce(Object.assign(new Error(), { code: 'TERMS_CHANGED' })).mockResolvedValueOnce({ terms: '3' })
  await agree('2')
  expect(store.config).toEqual({ terms: '3' })
  expect(store.setUser).not.toHaveBeenCalled()
})
it('does not put the answer on somebody who signed in meanwhile', async () => {
  api.mockImplementation(async () => { store.user = { id: 'b' }; return { user: { id: 'a', agreed: '2' } } })
  await agree('2')
  expect(store.setUser).not.toHaveBeenCalled()
})
it('keeps everything here when the server did not delete', async () => {
  passkeyDelete.mockRejectedValue(new Error('offline'))
  await expect(deleteAccount()).rejects.toThrow('offline')
  expect(store.forgetDeleted).not.toHaveBeenCalled()
})
it('forgets the person who asked, also when the session ended before the answer came', async () => {
  passkeyDelete.mockImplementation(async () => { store.user = null })
  await deleteAccount()
  expect(store.forgetDeleted).toHaveBeenCalledWith('a')
})
