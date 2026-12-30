/* Which exercises can take a large step in weight: `legs` and `upper` move more than one joint, `small` moves one joint
   or trains a small muscle, such as a curl or a lateral raise. The website and the app have the same file. */
const LEGS = ['glutes', 'quads', 'hamstrings']
const SMALL = ['abs', 'calves', 'forearms', 'biceps', 'traps', 'adductors', 'abductors', 'serratus anterior', 'levator scapulae']
const ONE_JOINT = /raise|curl|extension|fly|kickback|push-?down|skull|crusher|pullover|straight arm|rear delt|shrug|crunch|french press|cross-?over|deltoid rear|abduction|adduction/i

// An exercise of one's own may have no muscle. It counts as `upper`, the careful one of the two large ones.
export function kindOf({ n = '', tg = '', bp = '' } = {}) {
  if (SMALL.includes(tg) || ONE_JOINT.test(n)) return 'small'
  return LEGS.includes(tg) || bp === 'upper legs' ? 'legs' : 'upper'
}
