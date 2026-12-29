// Two days that trade their workouts. What may be swapped is decided by the server (api/coaching/occurrences.js); the
// same rules here say what to offer. A swap is { row, date, other }: this workout goes to that date, and `other`, the
// workout that is there, comes to where this one was. Without `other` the date is free. All dates are the client's.
import { shiftDay } from './schedule.js'

const CLIENT_DAYS = 6        // how far ahead a client can swap
const CLIENT = { client: true }
const rowsOf = workspace => workspace?.occurrences || workspace?.workout?.occurrences || []
const weekday = date => new Date(`${date}T12:00:00Z`).getUTCDay() || 7

// The same as null when a server from before this does not send `swap`.
export const movable = (row, today) => row?.state === 'scheduled' && row.scheduledDate >= today && 'swap' in row
export const onDate = (workspace, date) => rowsOf(workspace).find(row => row.scheduledDate === date && row.state !== 'canceled') || null
export const isDayOff = (workspace, date) => !onDate(workspace, date) && rowsOf(workspace).some(row => row.scheduledDate === date && row.cancellationReason === 'explicit')
// The weekly plan's own workout for this date is not on the calendar yet. Once it was, the date is free when it has gone.
const stillToCome = (workspace, date) => (workspace?.workout?.content?.days || []).some(day => day.weekdays?.includes(weekday(date)))
  && !rowsOf(workspace).some(row => !row.oneTime && row.originalDate === date && row.cancellationReason !== 'plan_removed')
// A date other than the plan's own, chosen by the trainer.
export const movedByTrainer = row => !!row?.overrideDate && row.swap?.by !== 'client'

// The swap that brings this workout to this date, or null.
export function swapTo(workspace, row, date, today, { client = false } = {}) {
  if (!movable(row, today) || !date || date < today || date === row.scheduledDate) return null
  const other = onDate(workspace, date)
  if (other) return movable(other, today) ? { row, date, other } : null
  return (client && isDayOff(workspace, date)) || stillToCome(workspace, date) ? null : { row, date, other: null }
}
// The swap that takes the last one back, as long as both days are still as it left them. The other workout may be on its
// original date, and has no swap then.
export function swapBack(workspace, row, today, options) {
  const back = row?.swap?.from ? swapTo(workspace, row, row.swap.from, today, options) : null, other = back?.other
  if (!back || (options?.client && [row, other].some(item => item?.swap && item.swap.by !== 'client'))) return null
  if (!other) return row.swap.with ? null : back
  if (row.swap.with !== other.id && other.swap?.with !== row.id) return null
  return (other.swap ? other.swap.from === row.scheduledDate : !other.overrideDate) ? back : null
}

/* What a client can do about today, for the card. `busy`: a workout is open on this device, or today's is finished here
   and not sent yet. Gives { row, choices, back, moved }: today's workout, the swaps it can make, the one that takes the
   client's own swap back, and the workout that went from today to another day by it. */
export function todaySwaps(workspace, today, busy) {
  const none = { row: null, choices: [], back: null, moved: null }, current = onDate(workspace, today)
  if (workspace?.relationship?.status !== 'active' || busy || (current && !movable(current, today))) return none
  const last = shiftDay(today, CLIENT_DAYS)
  const back = [current, ...rowsOf(workspace).filter(row => row.swap?.from === today && row.scheduledDate <= last)]
    .filter(row => row?.swap?.by === 'client').map(row => swapBack(workspace, row, today, CLIENT)).find(swap => swap && swap.date <= last) || null
  return {
    row: current, back, moved: [back?.row, back?.other].find(item => item && item !== current) || null,
    choices: current ? Array.from({ length: CLIENT_DAYS }, (_, i) => swapTo(workspace, current, shiftDay(today, i + 1), today, CLIENT)).filter(Boolean) : []
  }
}
// "Do it today" for the workout of a coming day.
export function bringToToday(workspace, row, today, busy) {
  if (workspace?.relationship?.status !== 'active' || busy || !row || row.scheduledDate <= today || row.scheduledDate > shiftDay(today, CLIENT_DAYS)) return null
  return swapTo(workspace, row, today, today, CLIENT)
}

/* ---------- the trainer's page ---------- */

const WRITTEN_DAYS = 28      // how far ahead the server writes the weekly plan
const monday = date => shiftDay(date, 1 - weekday(date))
// Then the weekday alone says which day is meant.
export const inThisWeek = (date, today) => date < shiftDay(monday(today), 7)
/* The days from today on, by week: [{ start, days: [{ date, row, dayOff }] }]. The first ends on Sunday. Rest days are
   there as far as the plan is written. After that only days that have something, as nobody knows yet what the others get. */
export function weeksOf(workspace, today) {
  const dates = rowsOf(workspace).filter(row => row.scheduledDate >= today && (row.state !== 'canceled' || row.cancellationReason === 'explicit')).map(row => row.scheduledDate)
  const last = dates.reduce((a, b) => (a > b ? a : b), shiftDay(monday(today), 13)), weeks = []
  for (let start = monday(today); start <= last; start = shiftDay(start, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => shiftDay(start, i)).filter(date => date >= today && (date <= shiftDay(today, WRITTEN_DAYS) || dates.includes(date)))
    if (days.length) weeks.push({ start, days: days.map(date => ({ date, row: onDate(workspace, date), dayOff: isDayOff(workspace, date) })) })
  }
  return weeks
}
// Swaps by the client that the trainer can put back, each once.
export const clientSwapsOf = (workspace, today) => rowsOf(workspace).filter(row => row.swap?.by === 'client').map(row => swapBack(workspace, row, today))
  .filter((swap, _, all) => swap && !all.some(item => item?.row === swap.other && item.date > swap.date))

/* ---------- sending ---------- */

export const swapBody = ({ row, date, other }) => ({
  occurrenceId: row.id, expectedVersion: row.version, scheduledDate: date, other: other ? { occurrenceId: other.id, expectedVersion: other.version } : null
})
// The swap that undoes this one, from what the server has answered.
export const undoOf = ({ row }, { occurrences: [moved, other = null] }) => ({ row: moved, date: row.scheduledDate, other })
// The pages show the new days at once, also when loading everything again fails.
export function withSwapped(workspace, saved) {
  if (!workspace || workspace.relationship?.id !== saved.relationshipId) return workspace
  const renew = rows => rows?.map(row => {
    const now = saved.occurrences.find(item => item.id === row.id)
    return now ? { ...row, ...now, ...(row.day && { day: { ...row.day, date: now.scheduledDate } }) } : row
  })
  return { ...workspace, today: undefined, occurrences: renew(workspace.occurrences), ...(workspace.workout && { workout: { ...workspace.workout, occurrences: renew(workspace.workout.occurrences) } }) }
}
