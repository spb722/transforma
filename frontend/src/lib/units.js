// Switching between kg and lb. Weights are stored as plain numbers in the profile's unit, so
// changing the unit has to change every one of them.
const KG_PER_LB = 0.45359237

// What was logged keeps three decimals, so switching there and back returns the same numbers;
// a hair's breadth from a value people type (72.5, 78.7, 33.75) means it was that value.
function exact(raw) {
  const typed = Math.round(raw * 20) / 20
  return Math.abs(raw - typed) < 0.003 ? typed : Math.round(raw * 1000) / 1000
}

// Converted weights (165.347) become something a gym can load; typed ones stay as they are.
const typedValue = w => Math.abs(w * 20 - Math.round(w * 20)) < 1e-6
export const loadable = w => typedValue(w) ? w : Math.round(w * 2) / 2
export const shownWeight = w => w == null || typedValue(w) ? w : Math.round(w * 10) / 10

export const hasWeights = s => !!(s.bodyweight.length || s.workouts.length || s.targetW || s.active
  || Object.keys(s.exWeights).length || s.routines.some(r => r.ex.some(e => e.weight > 0)))

export function convertState(s, to) {
  if ((s.unit || 'kg') === to) return
  const by = to === 'lb' ? 1 / KG_PER_LB : KG_PER_LB
  const change = (item, key, tidy = exact) => { if (item?.[key] > 0) item[key] = tidy(item[key] * by) }
  const plan = to === 'lb' ? v => Math.round(v * 2) / 2 : v => Math.round(v * 4) / 4
  const config = e => { change(e, 'weight', plan); change(e, 'inc', plan) }

  s.unit = to
  change(s, 'targetW')
  s.bodyweight.forEach(b => change(b, 'w'))
  Object.values(s.exWeights).forEach(e => change(e, 'w'))
  s.routines.forEach(r => r.ex.forEach(config))
  s.workouts.forEach(w => {
    change(w, 'bw')
    if (w.assignedPrescription?.unit) return   // carries its own unit
    change(w, 'vol')
    w.entries.forEach(e => { change(e, 'topW'); config(e.target); e.sets.forEach(set => change(set, 'w')) })
  })
  if (s.active) {
    change(s.active, 'bw')
    if (!s.active.assignedSessionId) s.active.entries.forEach(e => {
      change(e, 'topW'); config(e.target)
      e.sets.forEach(set => change(set, 'w', set.done ? exact : plan))
      delete e.plan   // its explanation quotes amounts in the old unit
    })
  }
}
