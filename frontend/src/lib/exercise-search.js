import { lift3dFor } from './lifts3d.js'

// The exercises most people mean when they type a short name, out of 1300 with long ones.
export const COMMON = new Set([
  'barbell full squat', 'barbell front squat', 'barbell bench press', 'barbell incline bench press', 'barbell deadlift', 'barbell romanian deadlift',
  'barbell bent over row', 'barbell seated overhead press', 'barbell curl', 'barbell lunge', 'barbell glute bridge', 'barbell standing calf raise', 'barbell shrug', 'barbell upright row',
  'dumbbell bench press', 'dumbbell incline bench press', 'dumbbell fly', 'dumbbell seated shoulder press', 'dumbbell standing overhead press', 'dumbbell lateral raise',
  'dumbbell biceps curl', 'dumbbell hammer curl', 'dumbbell bent over row', 'dumbbell one arm bent-over row', 'dumbbell lunge', 'dumbbell goblet squat', 'dumbbell romanian deadlift', 'dumbbell shrug',
  'cable pulldown', 'cable seated row', 'cable pushdown', 'cable lateral raise', 'cable standing fly', 'cable curl',
  'lever leg extension', 'lever lying leg curl', 'lever seated leg curl', 'lever chest press', 'lever seated fly', 'sled 45в° leg press',
  'pull-up', 'chin-up', 'push-up', 'chest dip', 'triceps dip', 'hanging leg raise', 'crunch floor', 'weighted front plank', 'hyperextension', 'walking lunge',
  'kettlebell swing', 'mountain climber', 'burpee', 'run', 'jump rope', 'stationary bike walk'
])

const SHORT = { rdl: 'romanian deadlift', ohp: 'overhead press', db: 'dumbbell', bb: 'barbell', kb: 'kettlebell' }
// "push up", "push-up" and "pushup" are one word here, in names and in what people type.
const JOINED = /\b(push|pull|chin|sit|step)[ -](up|down)(?=s?\b)/g
const words = text => String(text || '').toLowerCase().replace(JOINED, '$1$2').split(/[^\p{L}\p{N}°/.]+/u).filter(Boolean)
const singular = word => word.length > 2 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word

// How often each exercise appears in someone's plan and history.
export function exerciseUse({ routines, workouts }) {
  const counts = {}
  const add = item => { counts[item.id] = (counts[item.id] || 0) + 1 }
  ;(routines || []).forEach(routine => (routine.ex || []).forEach(add))
  ;(workouts || []).forEach(workout => (workout.entries || []).forEach(add))
  return counts
}

// `used` counts how often someone has an exercise in their plan or history.
export function searchExercises(list, query, used = {}) {
  const terms = words(query).flatMap(word => words(SHORT[word] || word)).map(singular)
  const joined = terms.join('')
  const found = []
  list.forEach((exercise, order) => {
    const name = words(exercise.n), rest = [exercise.tg, exercise.bp, exercise.eq, exercise.desc, lift3dFor(exercise) && '3D'].join(' ').toLowerCase()
    const inName = !terms.length || terms.every(term => name.some(word => word.startsWith(term))) || name.map(singular).join('').includes(joined)
    if (!inName && !terms.every(term => name.some(word => word.includes(term)) || rest.includes(term))) return
    const known = exercise.custom || used[exercise.id] ? 0 : COMMON.has(exercise.n) ? 1 : 2
    found.push({ exercise, order, rank: [name.map(singular).join('') === joined ? 0 : 1, inName || known < 2 ? 0 : 1, known, terms.length ? name.length : 0] })
  })
  return found.sort((a, b) => a.rank.reduce((sum, value, i) => sum || value - b.rank[i], 0) || a.order - b.order).map(item => item.exercise)
}
