// A diet that is being made: kept on this device for each trainer and client until it is sent.
import { careIsNew, fromContent, newDiet, noLongerFits, withLatestAnswers } from './diet-maker.js'
import { dietDraftOf as key } from '../../store/shelf.js'

export function dietDraft(userId, relationshipId) {
  try { return JSON.parse(localStorage.getItem(key(userId, relationshipId)) || 'null') } catch { return null }
}
export const dropDietDraft = (userId, relationshipId) => { try { localStorage.removeItem(key(userId, relationshipId)) } catch { /* nothing was kept */ } }

// `careAt`: the `changed.care` of the details on the page. False when this browser cannot keep it.
// Allergies are always read from the client's answers, so they are not kept here.
export function keepDietDraft(userId, relationshipId, { version, careAt = null, state }) {
  const { allergies, ...choices } = state
  try { localStorage.setItem(key(userId, relationshipId), JSON.stringify({ version, careAt, state: choices })); return true } catch { return false }
}

// The choices to start with: the draft, the diet the client has now if it was made here, or a new one.
export function startDiet(draft, answers, changed, diet) {
  const state = draft?.state || fromContent(diet?.content)
  return state ? withLatestAnswers(state, answers, changed, draft ? draft.careAt : diet.publishedAt) : newDiet(answers)
}

// Null, or the foods that no longer fit (perhaps none), when the client has told something after the diet was sent that calls for a look at it.
export function dietDoubt(foods, details, diet) {
  if (!details || !diet) return null
  const { answers, changed } = details, food = changed?.food > diet.publishedAt
  const misfits = food ? noLongerFits(foods, answers, diet.content) : []
  // What a typed diet is made of is not known, so any change of food counts.
  return misfits.length || careIsNew(answers, changed, diet.publishedAt) || (food && (!diet.content.setup || answers.otherAllergy.trim())) ? misfits : null
}

// A weigh-in counts more than the weight in the details when its day is after the day that weight was last changed.
export function withWeighIn(answers, changedOn, weighIns = []) {
  const last = weighIns.reduce((a, b) => !a || b.date >= a.date ? b : a, null)
  if (!last || !(Number(last.value) > 0) || (answers.weightKg && last.date <= changedOn)) return answers
  return { ...answers, weightKg: Math.round((last.unit === 'lb' ? last.value * 0.45359237 : last.value) * 10) / 10 }
}
