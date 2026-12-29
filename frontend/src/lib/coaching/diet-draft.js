// A diet that is being made: kept on this device for each trainer and client until it is sent.
import { fromContent, newDiet, withLatestAnswers } from './diet-maker.js'
import { careOf } from './details.js'

const key = (userId, relationshipId) => `transforma_diet_v1_${userId}_${relationshipId}`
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

// A weigh-in counts more than the weight in the details, unless the details are newer.
export function withWeighIn(answers, answeredAt, weighIns = []) {
  const last = weighIns.reduce((a, b) => !a || b.date >= a.date ? b : a, null)
  if (!last || !(Number(last.value) > 0) || (answers.weightKg && last.date < String(answeredAt || '').slice(0, 10))) return answers
  return { ...answers, weightKg: Math.round((last.unit === 'lb' ? last.value * 0.45359237 : last.value) * 10) / 10 }
}
