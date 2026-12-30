// What the person reads for the clashes from mergeStates: a record by its own name, a setting by
// the name it has on its screen, each once. A setting's versions are plain values, or null.
import { DAYN, fmtDate } from './format.js'
import { t } from './i18n.js'

const SETTINGS = { week: 'Week schedule', dayPlan: 'Plan', reminder: 'Workout day reminder', coach: 'Coach', targetW: 'Target weight', restSec: 'Rest timer', program: 'Workout plan' }

function nameOf({ list, id, other }) {
  if (list === 'week') return `${t(SETTINGS.week)} (${t(DAYN[id])})`
  if (list === 'dayPlan') return `${t(SETTINGS.dayPlan)} (${fmtDate(id, true)})`
  const setting = SETTINGS[list === 'settings' ? id : list]
  if (setting) return t(setting)
  const name = list === 'bodyweight' ? t('Body weight') : other?.name || other?.n
  return name && other.d ? `${name} (${fmtDate(other.d, true)})` : name
}
const SHOWN = 8
// `more`: how many the server only counted.
export function clashNames(clashes, more = 0) {
  const names = [...new Set(clashes.map(nameOf))].filter(Boolean), rest = Math.max(0, names.length - SHOWN) + more
  return [...names.slice(0, SHOWN), ...(rest ? [t('{0} more', rest)] : [])].join(', ')
}
