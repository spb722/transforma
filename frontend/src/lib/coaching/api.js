import { request } from '../request.js'
import { assignedOutbox } from './outbox.js'

export class CoachingApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields || null;
  }
}

export function mutationId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const random = Math.floor(Math.random() * 16)
    return (char === 'x' ? random : (random & 0x3) | 0x8).toString(16)
  })
}

export async function coachingApi(path, { method = 'GET', body, signal, owner } = {}) {
  const { ok, status, data: payload } = await request(`/api/coaching${path}`, {
    method,
    owner,
    credentials: 'same-origin',
    signal,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  if (!ok) {
    const error = payload?.error || {}
    throw new CoachingApiError(status, error.code || 'REQUEST_FAILED', error.message || 'Unable to save this change', error.fields)
  }
  return payload?.data
}

// Results of assigned workouts that wait on this device, for the person who logged them.
export const sendResults = userId => assignedOutbox.flush(userId, body => coachingApi('/sessions/result', { method: 'PUT', body, owner: userId }))

export async function coachingMutation(path, body, options = {}) {
  return coachingApi(path, { ...options, method: options.method || 'POST', body: { mutationId: body.mutationId || mutationId(), ...body } })
}

export async function retryableCoachingMutation(path, body, options = {}) {
  const request = { ...body, mutationId: body.mutationId || mutationId() }
  try {
    return await coachingMutation(path, request, options)
  } catch (error) {
    // Reuse the mutation ID so a lost response returns the original result and a
    // rolled-back transient failure gets one safe retry without duplicate writes.
    if (error.status !== 500) throw error
    return coachingMutation(path, request, options)
  }
}

/* For one place that sends. When no answer came, the server may have the change already: the same content is then sent
   again as the very same change, and gets the first answer. */
export function sendOnce() {
  let open
  return async (path, { expectedVersion, ...body }, options) => {
    const what = JSON.stringify([path, body])
    if (open?.what !== what) open = { what, request: { ...body, expectedVersion, mutationId: mutationId() } }
    try {
      const saved = await retryableCoachingMutation(path, open.request, options)
      open = null
      return saved
    } catch (error) {
      if (error.status < 500) open = null
      throw error
    }
  }
}
