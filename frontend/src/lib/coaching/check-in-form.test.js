import { describe, expect, it } from 'vitest'
import { checkInForm, markSent, refreshDraft, sameForm, saveProblem, checkInSummary } from './check-in-form.js'

const report = { id: 'c1', version: 2, adherence: 'some', weightValue: 74.5, weightUnit: 'lb', notes: 'Knee sore' }

describe('the check-in form', () => {
  it('starts with nothing chosen for the client', () => {
    for (const empty of [null, undefined]) expect(checkInForm(empty)).toEqual({ adherence: '', weightValue: '', weightUnit: 'kg', notes: '' })
  })
  it('opens a saved report as it was saved', () => {
    expect(checkInForm(report)).toEqual({ adherence: 'some', weightValue: '74.5', weightUnit: 'lb', notes: 'Knee sore' })
    expect(checkInForm({ ...report, weightValue: null, weightUnit: null, notes: null })).toEqual({ adherence: 'some', weightValue: '', weightUnit: 'kg', notes: '' })
  })
  it('sees every kind of edit, and sees it undone', () => {
    const saved = checkInForm(report)
    for (const edit of [{ adherence: 'all' }, { weightValue: '75' }, { weightValue: '' }, { weightUnit: 'kg' }, { notes: 'Knee' }]) expect(sameForm({ ...saved, ...edit }, saved)).toBe(false)
    expect(sameForm({ ...saved }, saved)).toBe(true)
  })
  it('ignores the unit while there is no weight, because it is not stored either', () => {
    expect(sameForm({ ...checkInForm(null), weightUnit: 'lb' }, checkInForm(null))).toBe(true)
  })
  it('also compares a reply and a diet', () => {
    expect(sameForm('Well done', 'Well done')).toBe(true)
    expect(sameForm('Well done', '')).toBe(false)
    expect(sameForm({ meals: [{ name: 'Lunch' }] }, { meals: [{ name: 'Dinner' }] })).toBe(false)
  })
})

describe('typed text when the workspace is loaded again', () => {
  const start = { key: 'c1:1', base: 'old', draft: 'old' }
  const typing = { ...start, draft: 'typing' }

  it('shows the newer version when nothing was typed', () => {
    expect(refreshDraft(start, 'c1:2', 'new')).toEqual({ key: 'c1:2', base: 'new', draft: 'new' })
  })
  it('keeps typed text, and still knows which version it was typed over', () => {
    expect(refreshDraft(typing, 'c1:2', 'new')).toBe(typing)
  })
  it('changes nothing for the same version or while nothing is loaded', () => {
    expect(refreshDraft(typing, 'c1:1', 'old')).toBe(typing)
    expect(refreshDraft(typing, null, '')).toBe(typing)
  })
  it('settles when the server already holds exactly what was typed', () => {
    expect(refreshDraft(typing, 'c1:2', 'typing')).toEqual({ key: 'c1:2', base: 'typing', draft: 'typing' })
  })
  it('has nothing left to lose after a save, and never goes back to the old text', () => {
    const sent = markSent(typing, 'c1:1', 'typing')
    expect(sameForm(sent.draft, sent.base)).toBe(true)
    expect(refreshDraft(sent, 'c1:1', 'old')).toBe(sent)
    expect(refreshDraft(sent, 'c1:2', 'typing')).toEqual({ key: 'c1:2', base: 'typing', draft: 'typing' })
  })
  it('keeps words typed while the save was on its way', () => {
    const sent = markSent({ ...typing, draft: 'typing more' }, 'c1:1', 'typing')
    expect(sameForm(sent.draft, sent.base)).toBe(false)
    expect(refreshDraft(sent, 'c1:2', 'typing')).toEqual({ key: 'c1:2', base: 'typing', draft: 'typing more' })
  })
})

describe('why a save failed', () => {
  it('says the text is still there when the server could not be reached', () => {
    for (const error of [new TypeError('Failed to fetch'), { status: 502, message: 'Unable to save this change' }]) expect(saveProblem(error)).toBe('Could not save. What you typed is still here, so try again.')
  })
  it('does not send anyone off to reload the page over their own text', () => {
    expect(saveProblem({ status: 409, code: 'VERSION_CONFLICT', message: 'Reload this check-in before saving' })).toBe('This was changed somewhere else. What you typed is still here.')
  })
  it('passes on what the server says needs fixing', () => {
    expect(saveProblem({ status: 422, message: 'Add at least one meal' })).toBe('Add at least one meal')
    expect(saveProblem({ status: 422, message: 'Please correct the highlighted fields', fields: { notes: 'must be 0–2000 characters' } })).toBe('Please correct the highlighted fields: notes must be 0–2000 characters')
  })
})

describe('checkInSummary', () => {
  const report = { weekStart: '2026-12-21', adherence: 'mostly', needsReview: true }
  it('describes this week', () => {
    expect(checkInSummary(null, '2026-12-21', false)).toBe('You have not sent one this week.')
    expect(checkInSummary(null, '2026-12-21', true)).toBe('No check-in for this week.')
    expect(checkInSummary(report, '2026-12-21', false)).toBe('Followed most of it · Your trainer has not reviewed it yet')
    expect(checkInSummary({ ...report, needsReview: false }, '2026-12-21', true)).toBe('Followed most of it')
  })
  it('never passes an older report off as this week’s', () => {
    expect(checkInSummary(report, '2026-12-28', false)).toMatch(/^You have not sent one this week\. Last one, week of Mon, 21 Dec( 2026)?: followed most of it · Your trainer has not reviewed it yet$/)
    expect(checkInSummary(report, '2026-12-28', true)).toMatch(/^No check-in for this week\. Last one, week of Mon, 21 Dec( 2026)?: followed most of it · needs your review$/)
  })
})
