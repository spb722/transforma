import { activeOwnRelationship } from './schedule.js'

// Where the app opens when no screen was asked for. The client list has no way back into a
// running workout, so a trainer in the middle of one goes there instead.
export const landingPath = (user, training = false) => !user?.capabilities?.trainer ? '/home' : training ? '/workout' : '/studio'

// Which ways into coaching a client gets. The workspace is saved on the device, so it answers
// offline; the relationship list arrives first when online, and is the only one to know about
// coaching that has ended: the saved workspace can lag up to half a minute behind it.
export function coachingDoor(ownWorkspace, bootstrap) {
  const own = ownWorkspace?.relationship
  const ended = bootstrap?.relationships?.some(item => item.id === own?.id && item.status === 'ended')
  const active = own?.status === 'active' && !ended ? own : activeOwnRelationship(bootstrap)
  return { active: !!active, relationshipId: active?.id || null, any: !!(own || bootstrap?.relationships?.length) }
}

// Settings opens the answers the trainer sees while there are any, and otherwise the person's own.
export function detailsPath(ownWorkspace, bootstrap) {
  const { active, relationshipId } = coachingDoor(ownWorkspace, bootstrap)
  const shared = active && (bootstrap?.relationships?.find(item => item.id === relationshipId) || ownWorkspace)?.detailsFilled
  return shared ? `/coaching/${relationshipId}/details` : '/details'
}

// No answer about a trainer yet, because the first try to load it failed: this can be somebody's client.
export const doorUnknown = ({ ownWorkspace, bootstrap, error }) => !ownWorkspace && !bootstrap && !!error && !(error.status >= 400 && error.status < 500)
