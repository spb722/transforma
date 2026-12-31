// What the trainer's page of one client says. The app has the same rules (screens/studio/client-model.js).
import { attentionOf } from './attention.js'
import { checkInSummary } from './check-in-form.js'
import { dateInZone, mondayInZone } from './dates.js'
import { listed } from './details.js'
import { markOf, mealsOn } from './meals.js'
import { niceDay } from './words.js'

const many = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`
const firstName = name => name.split(' ')[0]
// opens: a page of this client, or a message on WhatsApp.
const REASONS = {
  missed: ['history', 'contact'], feedback: ['star', 'progress'], checkIn: ['checkCircle', 'check-in'], unfinished: ['flag', 'progress'], meals: ['clock', 'meals'], fee: ['clipboard', 'fees']
}

// The same reasons in the same order as in the list. doubt: null, or foods of the diet that do not fit any more, perhaps none.
export function attentionRows(workspace, doubt = null, now = new Date()) {
  if (workspace.relationship.status !== 'active') return []
  const missed = [...(workspace.missedWorkouts || [])].sort((a, b) => b.date.localeCompare(a.date))
  const text = {
    missed: () => [...missed.slice(0, 3).map(day => `${day.workoutName}, ${niceDay(day.date, now)}`), missed.length > 3 && `and ${missed.length - 3} more`].filter(Boolean).join(' · '),
    feedback: () => 'A workout was rated, or a note was written',
    checkIn: () => `Week of ${niceDay(workspace.checkIn.weekStart, now)}`,
    unfinished: () => 'Not all sets were done',
    meals: () => 'See the last 7 days',
    fee: () => many(workspace.fees.filter(fee => fee.overdue).length, 'fee')
  }
  return [
    ...(doubt ? [{ icon: 'list', opens: 'diet', title: 'Check the diet', text: `${firstName(workspace.client.name)}’s details changed after this diet was sent.${doubt.length ? ` It holds ${listed(doubt)}.` : ''}` }] : []),
    ...attentionOf(workspace).map(({ kind, label }) => ({ icon: REASONS[kind][0], opens: REASONS[kind][1], title: label, text: text[kind](), ...(kind === 'missed' && { about: missed[0] }) }))
  ]
}

// Every page about this client, one line each.
export function pageRows(workspace, now = new Date()) {
  const { workout, diet, meals, checkIn, relationship: { timeZone, status } } = workspace, fees = workspace.fees || [], active = status === 'active'
  const today = dateInZone(now, timeZone), planned = meals ? mealsOn(diet?.content, meals.days.find(day => day.date === today)?.kind) : []
  const unpaid = fees.filter(fee => fee.status === 'unpaid').length, overdue = fees.filter(fee => fee.overdue).length
  return [
    ...(active ? [{ page: 'details', icon: 'person', title: 'Details', text: workspace.detailsFilled ? 'Goal, body, food and health' : 'Not filled in yet' }] : []),
    { page: 'workout', icon: 'calendar', title: 'Workout plan', text: workout ? `${workout.content.name} · ${many(workout.content.days.length, 'training day')}` : 'No weekly plan yet' },
    { page: 'diet', icon: 'list', title: 'Diet', text: diet ? `${diet.content.name} · Updated ${niceDay(dateInZone(new Date(diet.publishedAt), timeZone), now)}` : 'No diet sent yet' },
    // An older server says nothing about meals.
    ...(active && meals !== undefined ? [{ page: 'meals', icon: 'clock', title: 'Meals', text: meals ? `Today: ${planned.filter(meal => markOf(meals.marks, today, meal.id)).length} of ${planned.length} marked` : 'No diet yet' }] : []),
    { page: 'check-in', icon: 'checkCircle', title: 'Weekly check-in', text: checkInSummary(checkIn, mondayInZone(now, timeZone), true) },
    { page: 'fees', icon: 'clipboard', title: 'Fees', text: !fees.length ? 'No fees have been added' : unpaid ? `${unpaid} unpaid${overdue ? ` · ${overdue} overdue` : ''}` : 'Nothing to pay' },
    { page: 'progress', icon: 'chartLine', title: 'Progress', text: 'Workouts done, weights lifted and body weight' }
  ]
}
