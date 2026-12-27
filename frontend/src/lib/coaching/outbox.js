// Finished workouts of a trainer that wait on this device, exactly as they are sent, so the server
// recognizes one that it is sent twice. The app follows the same rules for its own.
const key = uid => `transforma_coaching_outbox_v1_${uid}`
// The same again would get the same answer. Any other refusal may come from a server that is set up wrong.
const FINAL = [400, 409, 413, 422]
const refuses = ({ status, code }) => status >= 400 && status < 500 && ![401, 408, 426, 429].includes(status) && code !== 'OTHER_ACCOUNT'
export const willSend = item => !FINAL.includes(item.attention?.status)

export function createOutbox(storage = globalThis.localStorage) {
  const read = uid => { try { const items = JSON.parse(storage.getItem(key(uid))); return Array.isArray(items) ? items : [] } catch { return [] } }
  const write = (uid, items) => storage.setItem(key(uid), JSON.stringify(items))
  return {
    pending: read,
    enqueue(uid, operation) {
      if (!uid) throw new Error('Sign in before saving an assigned result')
      const items = read(uid)
      if (!items.some(x => x.sessionId === operation.sessionId)) items.push({ ...operation, queuedAt: new Date().toISOString() })
      write(uid, items)
      return operation
    },
    /* Sends all, oldest first, and gives the session IDs that arrived. A refused one stays with the
       reason as `attention`, and the rest still go. Any other failure marks nothing and is thrown,
       with those that arrived as `sent`; only after a 5xx are the rest tried first. */
    async flush(uid, send) {
      const tried = new Set(), sent = []
      let failure = null
      for (let item; (item = read(uid).find(x => willSend(x) && !tried.has(x.sessionId)));) {
        const { queuedAt, attention, ...result } = item, { sessionId } = item
        tried.add(sessionId)
        try {
          if (!await send(result)) throw new Error('No receipt from the server')
        } catch (error) {
          if (refuses(error)) {
            const { status, code = null, message } = error
            try { write(uid, read(uid).map(x => (x.sessionId === sessionId ? { ...x, attention: { status, code, message } } : x))) } catch { /* no room for the reason: it is asked again */ }
            continue
          }
          failure = error
          if (error.status >= 500) continue
          break
        }
        sent.push(sessionId)
        write(uid, read(uid).filter(x => x.sessionId !== sessionId))
      }
      if (failure) throw Object.assign(failure, { sent })
      return sent
    }
  }
}
export const assignedOutbox = createOutbox()
