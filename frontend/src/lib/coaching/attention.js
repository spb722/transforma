import { signText } from './meals.js'

// Why a client needs the trainer today, one short label per reason, most pressing first.
// A check-in that is only missing is not a reason: every week starts that way.
// kind says what it is about, so that a page can open the right place for it.
export function attentionOf(item) {
  const missed = item.missedWorkouts?.length || 0
  const unfinished = item.weekly?.partial > 0 || item.today?.state === 'abandoned'
  const reason = (kind, label) => label && { kind, label }
  return [
    reason('missed', missed > 0 && (missed === 1 ? 'Missed workout' : `Missed ${missed} workouts`)),
    reason('feedback', item.feedbackNeedsAttention && 'Feedback to review'),
    reason('checkIn', item.checkIn?.needsReview && (item.checkIn.response ? 'Check-in changed' : 'Check-in to answer')),
    reason('unfinished', unfinished ? 'Unfinished workout' : item.weekly?.zero > 0 && 'No sets logged'),
    ...(item.meals?.signs || []).map(sign => reason('meals', signText(sign))),
    reason('fee', item.fees?.some(fee => fee.overdue) && 'Fee overdue')
  ].filter(Boolean)
}
export const attentionReasons = item => attentionOf(item).map(reason => reason.label)

// The most important reason decides, then how many there are. Array sort is stable, so equal clients keep the order given.
const ORDER = ['missed', 'feedback', 'checkIn', 'unfinished', 'meals', 'fee', undefined]
export const sortClients = items => [...items].sort((a, b) => {
  const [first, second] = [attentionOf(a), attentionOf(b)]
  return ORDER.indexOf(first[0]?.kind) - ORDER.indexOf(second[0]?.kind) || second.length - first.length
})
