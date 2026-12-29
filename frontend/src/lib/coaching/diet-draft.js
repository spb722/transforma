// A diet that is being made: kept on this device for each trainer and client until it is sent.
import { fromContent, newDiet, noLongerFits, withLatestAnswers } from './diet-maker.js'
import { careOf } from './details.js'
import { dietDraftOf as key } from '../../store/shelf.js'

const careful = answers => careOf(answers).length > 0

export function dietDraft(userId, relationshipId) {
  try { return JSON.parse(localStorage.getItem(key(userId, relationshipId)) || 'null') } catch { return null }
}
export const dropDietDraft = (userId, relationshipId) => { try { localStorage.removeItem(key(userId, relationshipId)) } catch { /* nothing was kept */ } }

// False when this browser cannot keep it. Allergies are always read from the client's answers, so they are not kept here.
export function keepDietDraft(userId, relationshipId, { version, answers, state }) {
  const { allergies, ...choices } = state
  try { localStorage.setItem(key(userId, relationshipId), JSON.stringify({ version, careful: careful(answers), state: choices })); return true } catch { return false }
}

// The choices to start with: the draft, the diet the client has now if it was made here, or a new one.
export function startDiet(draft, answers, answeredAt, diet) {
  const state = draft?.state || fromContent(diet?.content)
  if (!state) return newDiet(answers)
  // Numbers from before a condition was known are not the doctor's numbers.
  const known = draft ? draft.careful : !answeredAt || answeredAt <= diet.publishedAt
  return withLatestAnswers(careful(answers) && !known ? { ...state, set: {} } : state, answers)
}

// Null, or the foods that no longer fit (perhaps none), when the client has told something after the diet was sent that calls for a look at it.
export function dietDoubt(foods, details, diet) {
  if (!details || !diet || details.updatedAt <= diet.publishedAt) return null
  const misfits = noLongerFits(foods, details.answers, diet.content)
  return misfits.length || careful(details.answers) || details.answers.otherAllergy.trim() ? misfits : null
}

// A weigh-in counts more than the weight in the details when its day is after the day they were last changed.
export function withWeighIn(answers, answeredOn, weighIns = []) {
  const last = weighIns.reduce((a, b) => !a || b.date >= a.date ? b : a, null)
  if (!last || !(Number(last.value) > 0) || (answers.weightKg && last.date <= answeredOn)) return answers
  return { ...answers, weightKg: Math.round((last.unit === 'lb' ? last.value * 0.45359237 : last.value) * 10) / 10 }
}
