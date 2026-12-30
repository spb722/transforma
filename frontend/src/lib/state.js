// The shape of one person's data. Same keys and values as the website, which reads the same
// server copy.
export const DEF = {
  unit: 'kg', restSec: 90, sound: true, keepAwake: true, lang: 'en',
  theme: 'dark', accent: 'lime', body: 'male', targetW: null,
  bodyweight: [], routines: [], week: {}, dayPlan: {},
  exWeights: {}, workouts: [], active: null, customEx: [], gifSize: 'full',
  // effort: which per-set effort scale is logged — 'none' | 'rir' | 'rpe'. null, not 'none', so
  // that a profile which never chose still falls back to the `showRir` boolean this replaced.
  // See effortOf.
  reminder: { on: false, time: '08:00', tz: null }, effort: null,
  // AI Coach. null until the profile opts in. Shape and bounds live in lib/coach.js.
  coach: null,
  // A ready-made plan somebody started, and the answers that found it (lib/ready-plans.js).
  program: null, planAnswers: null
}
// Objects that are one value: half of one plan and half of another is no plan.
export const WHOLE = ['program', 'planAnswers']
export const clone = o => JSON.parse(JSON.stringify(o))
export const withDefaults = state => ({ ...clone(DEF), ...clone(state || {}) })
export const hasData = st => !!((st.workouts || []).length || (st.routines || []).length || (st.bodyweight || []).length)

const isObject = v => v !== null && typeof v === 'object'
export const isMap = v => isObject(v) && !Array.isArray(v)
// Two numbers that differ only by the rounding of a unit switch. The smallest step anybody can
// enter is 0.05; switching there and back is off by a few thousandths.
export const close = (a, b) => Math.abs(a - b) < 0.02
// Equal by content. The order of keys does not count, nor does a key set to undefined.
export function same(a, b) {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') return close(a, b)
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false
    return true
  }
  for (const k in a) if (!same(a[k], b[k])) return false
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false
  return true
}

// For data somebody else wrote: without the keys that could reach into JavaScript itself, and
// without anything nested deeper than a state ever is. What is fine stays the same object.
const RISKY = ['__proto__', 'constructor', 'prototype']
export function clean(value, depth = 0) {
  if (!isObject(value)) return value
  if (depth > 40) return null
  let out = value
  for (const k of Object.keys(value)) {
    const risky = RISKY.includes(k), part = risky ? null : clean(value[k], depth + 1)
    if (!risky && part === value[k]) continue
    if (out === value) out = Array.isArray(value) ? [...value] : Object.fromEntries(Object.entries(value).filter(([name]) => !RISKY.includes(name)))
    if (!risky) out[k] = part
  }
  return out
}
