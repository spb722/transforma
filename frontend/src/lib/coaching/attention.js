import { signText } from './meals.js'

// Why a client needs the trainer today, one short label per reason, most pressing first.
// A check-in that is only missing is not a reason: every week starts that way.
export function attentionReasons(item) {
  const missed = item.missedWorkouts?.length || 0
  const unfinished = item.weekly?.partial > 0 || item.today?.state === 'abandoned'
  return [
    missed > 0 && (missed === 1 ? 'Missed workout' : `Missed ${missed} workouts`),
    item.feedbackNeedsAttention && 'Feedback to review',
    item.checkIn?.needsReview && (item.checkIn.response ? 'Check-in changed' : 'Check-in to answer'),
    unfinished ? 'Unfinished workout' : item.weekly?.zero > 0 && 'No sets logged',
    ...(item.meals?.signs || []).map(signText),
    item.fees?.some(fee => fee.overdue) && 'Fee overdue'
  ].filter(Boolean)
}

// Array sort is stable, so clients with as many reasons as each other keep the order given.
export const sortClients = items => [...items].sort((a, b) => attentionReasons(b).length - attentionReasons(a).length)
