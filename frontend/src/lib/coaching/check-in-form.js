import { useEffect, useState } from 'react'
import { followed, niceDay } from './words.js'

// A new form has no answer chosen: a preselected one would be sent as if the client had said it.
export function checkInForm(report) {
  return {
    adherence: report?.adherence || '',
    weightValue: String(report?.weightValue ?? ''),
    weightUnit: report?.weightUnit || 'kg',
    notes: report?.notes || ''
  }
}

// The unit is only stored together with a weight, so on its own it is not an edit.
const comparable = form => form?.weightValue === '' ? { ...form, weightUnit: '' } : form
export const sameForm = (a, b) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b))

export function saveProblem(error) {
  if (!error.status || error.status >= 500) return 'Could not save. What you typed is still here, so try again.'
  // The server says "reload", which would throw the typed text away; the page loads the newer version itself.
  if (error.code === 'VERSION_CONFLICT') return 'This was changed somewhere else. What you typed is still here.'
  const details = Object.entries(error.fields || {}).map(([field, message]) => `${field} ${message}`).join('; ')
  return details ? `${error.message}: ${details}` : error.message
}

// For the server a client whose coaching has ended is not the trainer's any more.
export const endedText = name => `Coaching with ${name} has ended.`
export const dietProblem = (error, name) => error.status === 404 ? endedText(name) : saveProblem(error)

// A draft is { key, base, draft }: the text on screen, the saved text it started from, and
// which saved version that was. Loading the workspace again must not replace typed text.
export function refreshDraft(state, key, saved) {
  if (key === null || key === state.key || key === state.sentOver) return state
  if (sameForm(state.draft, state.base) || sameForm(state.draft, saved)) return { key, base: saved, draft: saved }
  // After our own save, the next version is the one just sent; later typing builds on it.
  if (state.key === null) return { key, base: saved, draft: state.draft }
  return state
}

// Until the workspace has loaded again it still holds the text from before the save (sentOver).
export const markSent = (state, key, sent) => ({ key: null, sentOver: key, base: sent, draft: state.draft })

// `key` names the saved version, or is null while nothing is loaded. `readSaved` builds the form from it.
export function useDraft(key, readSaved) {
  const [state, setState] = useState(() => {
    const saved = readSaved()
    return { key, base: saved, draft: saved }
  })
  const dirty = !sameForm(state.draft, state.base)
  useEffect(() => { setState(current => refreshDraft(current, key, readSaved())) }, [key, dirty])
  return {
    value: state.draft,
    dirty,
    // Someone saved a newer version while this one was being edited.
    outdated: dirty && key !== null && state.key !== null && key !== state.key,
    edit: draft => setState(current => ({ ...current, draft })),
    sent: draft => setState(current => markSent(current, key, draft)),
    takeSaved: () => { const saved = readSaved(); setState({ key, base: saved, draft: saved }) }
  }
}

// The server sends the latest report, whichever week it is from.
export function checkInSummary(report, weekStart, trainer) {
  const waiting = !report?.needsReview ? '' : trainer ? ' · needs your review' : ' · Your trainer has not reviewed it yet'
  if (report?.weekStart === weekStart) return followed(report.adherence) + waiting
  const none = trainer ? 'No check-in for this week.' : 'You have not sent one this week.'
  if (!report) return none
  const answer = followed(report.adherence)
  return `${none} Last one, week of ${niceDay(report.weekStart)}: ${answer[0].toLowerCase()}${answer.slice(1)}${waiting}`
}
