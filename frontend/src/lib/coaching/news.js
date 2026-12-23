import { dateInZone } from './dates.js'

const DAYS_NEW = 14
// The version of each thing the client can open; seeing it stores this.
const versions = workspace => {
  const reply = workspace?.checkIn?.response
  return {
    plan: [workspace?.workout?.revisionId, workspace?.workout?.publishedAt],
    diet: [workspace?.diet?.revisionId, workspace?.diet?.publishedAt],
    reply: [reply && `${workspace.checkIn.id}:${reply.version}`, reply?.updatedAt]
  }
}

// What the trainer changed that this client has not opened yet, and whether money is due.
export function clientNews(workspace, seen, now = new Date()) {
  const active = workspace?.relationship?.status === 'active'
  const current = versions(active ? workspace : null)
  const fresh = key => {
    const [version, at] = current[key]
    return !!version && seen?.[key] !== version && now - new Date(at) < DAYS_NEW * 86400000
  }
  const unpaid = active ? (workspace.fees || []).filter(fee => fee.status === 'unpaid') : []
  const today = active && dateInZone(now, workspace.relationship.timeZone)
  return { plan: fresh('plan'), diet: fresh('diet'), reply: fresh('reply'), fee: !unpaid.length ? null : unpaid.some(fee => fee.dueDate < today) ? 'overdue' : 'due' }
}

// Kept in the synced profile, so opening it on the phone also clears it on the laptop.
export function markSeen(s, workspace, key) {
  const [version] = versions(workspace)[key]
  if (!version || s.coachSeen?.[key] === version) return false
  s.coachSeen = { ...s.coachSeen, [key]: version }
  return true
}
