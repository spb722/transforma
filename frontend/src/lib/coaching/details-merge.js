import { blankAnswers, withAnswer } from './details.js'
import { same } from '../state.js'

const LISTS = ['allergies', 'meals', 'health']

// Somebody else saved these answers first: what was changed here (`mine`, made from `base`) goes on top
// of what they saved. In a list both have changed, what either of them added stays.
export function onTop(theirs, base, mine) {
  const merged = Object.fromEntries(Object.keys(blankAnswers()).map(key => {
    if (same(mine[key], base[key])) return [key, theirs[key]]
    if (!LISTS.includes(key) || same(theirs[key], base[key])) return [key, mine[key]]
    const was = base[key] || [], now = mine[key] || []
    const both = [...new Set([...(theirs[key] || []).filter(id => now.includes(id) || !was.includes(id)), ...now])]
    return [key, both.length ? both : mine[key]]
  }))
  // A condition that somebody named weighs more than "rather not say", and an allergy more than "no allergy".
  if (merged.health?.length) merged.healthHidden = false
  if (merged.otherAllergy.trim() && !merged.allergies?.length) merged.allergies = null
  return withAnswer('health', merged, {})
}
