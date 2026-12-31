import { afterEach, describe, expect, it, vi } from 'vitest'
import { retryableCoachingMutation, sendOnce } from './api.js'
import { bindPage } from '../request.js'

bindPage({ whose: () => ({ id: 'trainer' }), lost: () => {} })

const response = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

describe('retryable coaching mutations', () => {
  afterEach(() => vi.restoreAllMocks())

  it('retries one server failure with the same mutation ID', async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce(response(500, { error: { code: 'INTERNAL', message: 'Server error' } }))
      .mockResolvedValueOnce(response(200, { data: { version: 8 } }))

    await expect(retryableCoachingMutation('/plans/publish', { relationshipId: 'relationship' })).resolves.toEqual({ version: 8 })
    const first = JSON.parse(globalThis.fetch.mock.calls[0][1].body)
    const second = JSON.parse(globalThis.fetch.mock.calls[1][1].body)
    expect(first.mutationId).toMatch(/^[0-9a-f-]{36}$/)
    expect(second.mutationId).toBe(first.mutationId)
  })

  it('does not retry a validation or conflict response', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(response(409, { error: { code: 'VERSION_CONFLICT', message: 'Reload' } }))
    await expect(retryableCoachingMutation('/plans/publish', {})).rejects.toMatchObject({ status: 409 })
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('sends the same content as the same change until an answer comes, and another content as a new one', async () => {
    const lost = () => Promise.reject(new TypeError('Failed to fetch')), send = sendOnce(), sent = i => JSON.parse(globalThis.fetch.mock.calls[i][1].body)
    globalThis.fetch = vi.fn().mockImplementationOnce(lost).mockImplementationOnce(lost).mockResolvedValue(response(200, { data: { version: 8 } }))
    await expect(send('/plans/publish', { content: 'a', expectedVersion: 7 })).rejects.toThrow()
    await expect(send('/plans/publish', { content: 'b', expectedVersion: 7 })).rejects.toThrow()
    await send('/plans/publish', { content: 'b', expectedVersion: 8 })
    await send('/plans/publish', { content: 'b', expectedVersion: 8 })
    expect(sent(1).mutationId).not.toBe(sent(0).mutationId)
    expect(sent(2)).toEqual(sent(1))
    expect(sent(3).mutationId).not.toBe(sent(2).mutationId)
  })
})
