import { setsDone, workoutVolume } from './history.js'

// What the end of a workout says. `records`: { id, w, prev } for a heavier weight, { id, est, prev } for a better estimate, in the
// order of the workout. The first weight is the biggest thing on the page, without one the first estimate; the others are rows below.
export function endOf(w, total, records) {
  const done = setsDone(w), big = records.find(r => r.w) || records[0], volume = w.vol ?? workoutVolume(w)
  return { done, big, more: records.filter(r => r !== big).sort((a, b) => !a.w - !b.w), complete: done > 0 && done === total, volume, minutes: Math.max(0, Math.floor((w.end - w.start) / 60000)) }
}
