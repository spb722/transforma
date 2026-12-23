import { describe, expect, it } from 'vitest'
import { clientNews, markSeen } from './news.js'

const now = new Date('2026-12-23T06:00:00Z')
const workspace = (over = {}) => ({
  relationship: { id: 'rel', status: 'active', timeZone: 'Asia/Kolkata' },
  workout: { revisionId: 'w1', publishedAt: '2026-12-22T06:00:00Z' },
  diet: { revisionId: 'd1', publishedAt: '2026-12-22T06:00:00Z' },
  checkIn: { id: 'c1', response: { version: 1, updatedAt: '2026-12-22T06:00:00Z' } },
  fees: [], ...over
})

describe('clientNews', () => {
  it('flags what the trainer changed', () => expect(clientNews(workspace(), undefined, now)).toEqual({ plan: true, diet: true, reply: true, fee: null }))
  it('stops once each page was opened', () => {
    const s = {}
    markSeen(s, workspace(), 'diet')
    expect(clientNews(workspace(), s.coachSeen, now)).toMatchObject({ plan: true, diet: false, reply: true })
    markSeen(s, workspace(), 'plan'); markSeen(s, workspace(), 'reply')
    expect(clientNews(workspace(), s.coachSeen, now)).toEqual({ plan: false, diet: false, reply: false, fee: null })
  })
  it('flags the next version again', () => {
    const s = {}
    markSeen(s, workspace(), 'diet'); markSeen(s, workspace(), 'reply')
    const next = workspace({ diet: { revisionId: 'd2', publishedAt: '2026-12-23T05:00:00Z' }, checkIn: { id: 'c1', response: { version: 2, updatedAt: '2026-12-23T05:00:00Z' } } })
    expect(clientNews(next, s.coachSeen, now)).toMatchObject({ diet: true, reply: true })
  })
  it('does not call something from last month new', () => {
    expect(clientNews(workspace({ diet: { revisionId: 'd0', publishedAt: '2026-11-01T06:00:00Z' } }), undefined, now).diet).toBe(false)
  })
  it('separates overdue fees from due ones', () => {
    const fee = (dueDate, status = 'unpaid') => ({ dueDate, status })
    expect(clientNews(workspace({ fees: [fee('2026-12-28')] }), undefined, now).fee).toBe('due')
    expect(clientNews(workspace({ fees: [fee('2026-12-28'), fee('2026-12-22')] }), undefined, now).fee).toBe('overdue')
    expect(clientNews(workspace({ fees: [fee('2026-12-23')] }), undefined, now).fee).toBe('due')
    expect(clientNews(workspace({ fees: [fee('2026-12-01', 'paid')] }), undefined, now).fee).toBe(null)
  })
  it('is quiet without active coaching', () => {
    for (const none of [null, workspace({ relationship: { id: 'rel', status: 'ended', timeZone: 'UTC' } }), { relationship: { id: 'rel', status: 'active', timeZone: 'UTC' } }]) {
      expect(clientNews(none, undefined, now)).toEqual({ plan: false, diet: false, reply: false, fee: null })
    }
  })
  it('says nothing changed when a page is opened twice', () => {
    const s = {}
    expect(markSeen(s, workspace(), 'diet')).toBe(true); expect(markSeen(s, workspace(), 'diet')).toBe(false)
  })
})
