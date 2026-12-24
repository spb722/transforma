import { niceTime } from './words.js'

const LABELS = { pending: 'Pending', accepted: 'Joined', expired: 'Expired', revoked: 'Revoked' }
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()

// clientName is what the trainer typed; joinedName is the account that used the link.
export function describeInvitation({ state, clientName, joinedName, createdAt, expiresAt, acceptedAt }, now = new Date()) {
  const when = instant => niceTime(instant, undefined, now)
  const sent = `Sent ${when(createdAt)}`
  const detail = {
    pending: `${sent} · Expires ${when(expiresAt)}`,
    accepted: `Joined ${when(acceptedAt)}${clientName && joinedName && !same(clientName, joinedName) ? ` as ${joinedName}` : ''}`,
    expired: `${sent} · Expired ${when(expiresAt)}`
  }[state] || sent
  return { title: clientName || joinedName || 'No name', label: LABELS[state] || state, detail }
}
