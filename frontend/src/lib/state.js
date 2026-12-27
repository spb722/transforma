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
  coach: null
}
export const clone = o => JSON.parse(JSON.stringify(o))
export const withDefaults = state => ({ ...clone(DEF), ...clone(state || {}) })
export const hasData = st => !!((st.workouts || []).length || (st.routines || []).length || (st.bodyweight || []).length)

const isObject = v => v !== null && typeof v === 'object'
export const isMap = v => isObject(v) && !Array.isArray(v)
// Equal by content. The order of keys does not count, nor does a key set to undefined. Nothing in
// a state is nested deeply; what is nested beyond reason counts as different.
export function same(a, b, depth = 0) {
  if (a === b) return true
  if (!isObject(a) || !isObject(b) || depth > 50) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i], depth + 1)) return false
    return true
  }
  for (const k in a) if (!same(a[k], b[k], depth + 1)) return false
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false
  return true
}
