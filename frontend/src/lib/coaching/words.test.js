import { describe, expect, it } from 'vitest'
import { feeEvent, followed, loadProblem, niceDay, niceTime, zoneNote } from './words.js'

const now = new Date('2026-12-23T10:29:00.751Z')

describe('everyday words and dates', () => {
  it('writes a day the way people say it, and adds the year only when it is needed', () => {
    expect(niceDay('2026-12-21', now)).toBe('Mon, 21 Dec')
    expect(niceDay('2025-12-21', now)).toBe('Sun, 21 Dec 2025')
  })
  it('does not invent a date from an empty or broken value', () => {
    for (const value of [null, undefined, '', 'soon']) expect(niceDay(value, now)).toBe('')
    for (const value of [null, undefined, '', 'soon']) expect(niceTime(value, 'UTC', now)).toBe('')
  })
  it('writes a moment in the coaching time zone', () => {
    expect(niceTime('2026-12-23T10:29:00.751Z', 'Asia/Kolkata', now)).toBe('23 Dec, 3:59 pm')
    expect(niceTime('2025-01-02T00:05:00Z', 'UTC', now)).toBe('2 Jan 2025, 12:05 am')
  })
  it('mentions the time zone only when the clocks differ', () => {
    expect(zoneNote('Asia/Kolkata', now, 'Asia/Calcutta')).toBe('')
    expect(zoneNote('Asia/Kolkata', now, 'Europe/London')).toBe(' · Asia/Kolkata time')
    expect(zoneNote('America/New_York', now, 'UTC')).toBe(' · America/New York time')
    expect(zoneNote(undefined, now, 'UTC')).toBe('')
  })
  it('says check-in answers and fee events in plain words, and never hides an unknown one', () => {
    expect(['all', 'mostly', 'some', 'none'].map(followed)).toEqual(['Followed all of it', 'Followed most of it', 'Followed some of it', 'Followed none of it'])
    expect(['created', 'confirmed', 'corrected', 'voided'].map(feeEvent)).toEqual(['Fee added', 'Payment confirmed', 'Payment undone', 'Fee cancelled'])
    expect(followed('other')).toBe('other')
    expect(feeEvent('other')).toBe('other')
  })
})

describe('loadProblem', () => {
  it('explains a lost connection instead of showing the browser’s own words', () => {
    expect(loadProblem(new TypeError('Failed to fetch'))).toBe('Could not connect. Check your internet, then try again.')
    expect(loadProblem({ status: 503, message: 'x' })).toBe('The server is not answering right now. Try again in a moment.')
    expect(loadProblem({ status: 404, message: 'Record not found' })).toBe('Record not found')
  })
})
