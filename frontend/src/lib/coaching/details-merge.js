import { answered, blankAnswers, withAnswer } from './details.js'
import { same } from '../state.js'

const LISTS = ['allergies', 'meals', 'health']
const TYPED = ['otherAllergy', 'injury']

// 'kiwi' and 'Sesame, Kiwi' -> 'kiwi, Sesame'
const partsOf = text => text.split(',').map(part => part.trim()).filter(Boolean)
const joined = (first, second) => {
  const known = partsOf(first).map(part => part.toLowerCase())
  return [first, ...partsOf(second).filter(part => !known.includes(part.toLowerCase()))].filter(Boolean).join(', ')
}

// A condition that somebody named weighs more than "rather not say", and an allergy more than "no allergy".
function settled(answers) {
  const next = { ...answers }
  if (next.health?.length) next.healthHidden = false
  if (next.otherAllergy.trim() && !next.allergies?.length) next.allergies = null
  return withAnswer('health', next, {})
}

// Somebody else saved these answers first: what was changed here (`mine`, made from `base`) goes on top
// of what they saved. In a list or a typed text both have changed, what either of them added stays.
export function onTop(theirs, base, mine) {
  return settled(Object.fromEntries(Object.keys(blankAnswers()).map(key => {
    if (same(mine[key], base[key])) return [key, theirs[key]]
    if (same(theirs[key], base[key])) return [key, mine[key]]
    if (TYPED.includes(key)) return [key, joined(theirs[key], mine[key])]
    if (!LISTS.includes(key)) return [key, mine[key]]
    const was = base[key] || [], now = mine[key] || []
    const both = [...new Set([...(theirs[key] || []).filter(id => now.includes(id) || !was.includes(id)), ...now])]
    return [key, both.length ? both : mine[key]]
  })))
}

// For the client only: the shared answers, with the client's own where the shared ones are empty, and the
// allergies and conditions of both. added: something came from the own ones, so the page has to say so.
export function withOwn(shared, own) {
  if (!shared || !own) return { answers: shared || own || blankAnswers(), added: false }
  const both = key => shared[key] && own[key] ? [...new Set([...shared[key], ...own[key]])] : shared[key] || own[key]
  const unitsFrom = key => shared[key] || !own[key] ? shared.units : own.units
  const answers = settled({
    ...Object.fromEntries(Object.keys(blankAnswers()).map(key => [key, shared[key] ?? own[key]])),
    units: { height: unitsFrom('heightCm').height, weight: unitsFrom('weightKg').weight },
    allergies: both('allergies'), health: both('health'), healthHidden: shared.healthHidden || (!answered('health', shared) && own.healthHidden),
    otherAllergy: joined(shared.otherAllergy, own.otherAllergy), injury: joined(shared.injury, own.injury)
  })
  return { answers, added: !same(answers, shared) }
}
