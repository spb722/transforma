// The seven short pages about a person: the choices, the wheels and the rules between answers.
// The website and the phone app use this same file. Words are English; screens put them through t().

export const STEPS = ['goal', 'about', 'body', 'act', 'food', 'meals', 'health']
export const STEP_NAMES = {
  goal: 'Goal', about: 'Age and sex', body: 'Height and weight', act: 'Daily activity',
  food: 'Food', meals: 'Usual meals', health: 'Health'
}

export const GOALS = [
  { id: 'lose', label: 'Lose fat' },
  { id: 'gain', label: 'Build muscle' },
  { id: 'fit', label: 'Get stronger and fitter' },
  { id: 'keep', label: 'Stay healthy' }
]
// label and sub speak to the person; theirLabel and theirSub are for the trainer, where the words differ.
export const ACTIVITIES = [
  { id: 0, label: 'Mostly sitting', sub: 'Desk work or studies, little walking' },
  { id: 1, label: 'On my feet sometimes', theirLabel: 'On their feet sometimes', sub: 'Some walking, or training 1 to 3 days a week' },
  { id: 2, label: 'Active', sub: 'On my feet a lot, or training 3 to 5 days a week', theirSub: 'On their feet a lot, or training 3 to 5 days a week' },
  { id: 3, label: 'Very active', sub: 'Heavy work, or hard training nearly every day' }
]
// ownLabel is only for the button the person presses; everywhere else it is label.
export const DIETS = [
  { id: 'veg', label: 'Veg' },
  { id: 'egg', label: 'Veg + egg' },
  { id: 'all', label: 'Eats all', ownLabel: 'I eat all' }
]
export const ALLERGIES = [
  { id: 'milk', label: 'Milk' }, { id: 'egg', label: 'Egg' }, { id: 'peanut', label: 'Peanut' }, { id: 'tree-nut', label: 'Other nuts' },
  { id: 'fish', label: 'Fish' }, { id: 'shellfish', label: 'Prawns, crab' }, { id: 'gluten', label: 'Wheat' }, { id: 'soy', label: 'Soya' }
]
export const MEALS = [
  { id: 'breakfast', label: 'Breakfast' }, { id: 'mid', label: 'Mid-morning' }, { id: 'lunch', label: 'Lunch' }, { id: 'evening', label: 'Evening snack' },
  { id: 'after', label: 'After workout' }, { id: 'dinner', label: 'Dinner' }, { id: 'bed', label: 'Before bed' }
]
export const HEALTH = [
  { id: 'diabetes', label: 'Diabetes' },
  { id: 'heart', label: 'Heart problem or high blood pressure' },
  { id: 'kidney', label: 'Kidney problem' },
  { id: 'preg', label: 'Pregnant or breastfeeding' },
  { id: 'eating', label: 'Eating disorder, now or before' },
  { id: 'med', label: 'Medicine every day' },
  { id: 'pain', label: 'Injury or pain when moving' }
]
// With one of these the app never suggests numbers.
const CARE = ['diabetes', 'heart', 'kidney', 'preg', 'eating', 'med']

export const blankAnswers = () => ({
  goal: null, sex: null, birthYear: null, heightCm: null, weightKg: null, units: { height: 'cm', weight: 'kg' }, activity: null,
  diet: null, allergies: null, otherAllergy: '', meals: null, health: null, healthHidden: false, injury: ''
})

const numbers = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)
const within = (value, low, high) => Math.min(high, Math.max(low, value))
const KG_PER_LB = .4536
const WHEELS = {
  height: {
    cm: { values: numbers(120, 220, 1), text: value => `${value} cm`, toStored: value => value, fromStored: cm => cm },
    ft: { values: numbers(47, 87, 1), text: value => `${Math.floor(value / 12)} ft ${value % 12} in`, toStored: value => within(Math.round(value * 2.54), 120, 220), fromStored: cm => cm / 2.54 }
  },
  weight: {
    kg: { values: numbers(30, 200, .5), text: value => `${value} kg`, toStored: value => value, fromStored: kg => kg },
    lb: { values: numbers(66, 440, 1), text: value => `${value} lb`, toStored: value => within(Math.round(value * KG_PER_LB * 10) / 10, 30, 200), fromStored: kg => kg / KG_PER_LB }
  }
}

// Height is kept in cm and weight in kg, whatever the wheel shows. Change the stored number only
// when the wheel is turned, not when the unit is, so that going back and forth never moves it.
export function wheel(kind, unit) {
  const { values, text, toStored, fromStored } = WHEELS[kind][unit]
  const nearest = stored => {
    const wanted = fromStored(stored)
    return values.reduce((best, value, i) => Math.abs(value - wanted) < Math.abs(values[best] - wanted) ? i : best, 0)
  }
  return { values, text, toStored, nearest }
}

// '5 ft 4 in': a stored height or weight in the unit the person chose.
export function measure(kind, answers) {
  const stored = kind === 'height' ? answers.heightCm : answers.weightKg, unit = answers.units[kind]
  if (!stored) return ''
  const { values, text, nearest } = wheel(kind, unit)
  return text(unit === 'cm' || unit === 'kg' ? stored : values[nearest(stored)])
}

// A wheel starts at a usual value, never at zero.
const USUAL = { height: { f: 160, m: 170, open: 165 }, weight: { f: 60, m: 70, open: 65 } }
export function startValue(kind, answers, lastWeightKg) {
  const stored = kind === 'height' ? answers.heightCm : answers.weightKg || lastWeightKg
  return stored || USUAL[kind][answers.sex || 'open']
}

export function problemOf(step, answers, year) {
  if (step !== 'about' || answers.birthYear == null) return ''
  const age = year - answers.birthYear
  if (!Number.isInteger(age) || age < 0 || age > 100) return 'Check the year of birth. It needs four digits.'
  return age < 18 ? 'Transforma is for people of 18 and older.' : ''
}

const flip = (list, id) => list.includes(id) ? list.filter(other => other !== id) : [...list, id]
const orNull = list => list.length ? list : null
// null: not answered, []: "none of these". Taking the last tick away is no answer, not "none".
const flipOrNone = (list, id) => id === 'none' ? (list && !list.length ? null : []) : orNull(flip(list || [], id))

// The patch has the shape of the answers. For the three lists (allergies, meals, health) it may also be
// the one id that was tapped, { allergies: 'peanut' } or { allergies: 'none' }, which is switched on or off.
export function withAnswer(step, answers, patch) {
  const next = { ...answers, ...patch, units: { ...answers.units, ...patch.units } }
  if (typeof patch.allergies === 'string') next.allergies = flipOrNone(answers.allergies, patch.allergies)
  if (typeof patch.meals === 'string') next.meals = flip(answers.meals || [], patch.meals)
  if (typeof patch.health === 'string') next.health = flipOrNone(answers.health, patch.health)
  if (next.allergies && !next.allergies.length) {
    if (patch.allergies) next.otherAllergy = ''
    else if (next.otherAllergy.trim()) next.allergies = null
  }
  if (next.meals) next.meals = orNull(next.meals)
  if (patch.health) next.healthHidden = false
  if (next.healthHidden) next.health = null
  if (next.sex === 'm' && next.health?.includes('preg')) next.health = orNull(next.health.filter(id => id !== 'preg'))
  if (!next.health?.includes('pain')) next.injury = ''
  return next
}

const FIELDS = {
  goal: ['goal'], about: ['birthYear', 'sex'], body: ['heightCm', 'weightKg'], act: ['activity'],
  food: ['diet', 'allergies', 'otherAllergy'], meals: ['meals'], health: ['health', 'healthHidden', 'injury']
}
export function without(step, answers) {
  const blank = blankAnswers()
  return { ...answers, ...Object.fromEntries(FIELDS[step].map(field => [field, blank[field]])) }
}

export function answered(step, answers) {
  if (step === 'food') return !!(answers.diet || answers.allergies || answers.otherAllergy.trim())
  if (step === 'health') return !!(answers.health || answers.healthHidden)
  return FIELDS[step].some(field => answers[field] != null)
}

const english = (text, value) => text.replace('{0}', () => value)
// Small first letter in the middle of a line. A translated word keeps its own (German needs its capitals).
const small = (label, t) => t(label) === label ? label[0].toLowerCase() + label.slice(1) : t(label)
// 'Diabetes, medicine every day'
export const listed = (labels, t = english) => labels.map((label, i) => i ? small(label, t) : t(label)).join(', ')
const labelsOf = (choices, ids) => choices.filter(choice => ids?.includes(choice.id)).map(choice => choice.label)

export function summaryOf(step, answers, { t = english, year = new Date().getFullYear(), own = true } = {}) {
  if (!answered(step, answers)) return ''
  const join = parts => parts.filter(Boolean).join(', ')
  if (step === 'goal') return t(GOALS.find(goal => goal.id === answers.goal).label)
  if (step === 'about') return join([
    answers.birthYear && t('about {0} years', year - answers.birthYear),
    answers.sex && t(answers.sex === 'f' ? 'female' : 'male')
  ])
  if (step === 'body') return join([measure('height', answers), measure('weight', answers)])
  if (step === 'act') {
    const activity = ACTIVITIES[answers.activity]
    return t(!own && activity.theirLabel || activity.label)
  }
  if (step === 'food') {
    const allergies = join([...labelsOf(ALLERGIES, answers.allergies).map(label => small(label, t)), answers.otherAllergy.trim()])
    return join([
      answers.diet && t(DIETS.find(diet => diet.id === answers.diet).label),
      allergies ? t('allergy: {0}', allergies) : answers.allergies && t('no allergy')
    ])
  }
  if (step === 'meals') return listed(labelsOf(MEALS, answers.meals), t)
  if (answers.healthHidden) return t('Prefers not to say')
  if (!answers.health.length) return t('Nothing to watch')
  return listed(labelsOf(HEALTH, answers.health), t) + (answers.injury.trim() ? ` (${answers.injury.trim()})` : '')
}

export const missingForDiet = answers => [
  !answers.birthYear && 'age', !answers.sex && 'sex', !answers.heightCm && 'height', !answers.weightKg && 'weight', answers.activity == null && 'daily activity'
].filter(Boolean)

export const careIds = answers => (answers.health || []).filter(id => CARE.includes(id))
export const careOf = answers => labelsOf(HEALTH, careIds(answers))
