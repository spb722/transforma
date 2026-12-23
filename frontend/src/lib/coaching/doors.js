import { activeOwnRelationship } from './schedule.js'

// Where the app opens when no screen was asked for.
export const landingPath = user => user?.capabilities?.trainer ? '/studio' : '/home'

// Which ways into coaching a client gets. The workspace is saved on the device, so it answers
// offline; the relationship list arrives first when online, and is the only one to know about
// coaching that has ended: the saved workspace can lag up to half a minute behind it.
export function coachingDoor(ownWorkspace, bootstrap) {
  const own = ownWorkspace?.relationship
  const ended = bootstrap?.relationships?.some(item => item.id === own?.id && item.status === 'ended')
  const active = own?.status === 'active' && !ended ? own : activeOwnRelationship(bootstrap)
  return { active: !!active, relationshipId: active?.id || null, any: !!(own || bootstrap?.relationships?.length) }
}
