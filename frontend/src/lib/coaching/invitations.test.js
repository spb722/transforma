import { describe, expect, it } from 'vitest'
import { describeInvitation, shareText } from './invitations.js'

const now = new Date('2026-12-24T12:00:00')
const at = day => new Date(`2026-12-${day}T09:05:00`).toISOString()
const item = extra => ({ id: 'i1', state: 'pending', createdAt: at(24), expiresAt: at(31), acceptedAt: null, clientName: 'Rahul', joinedName: null, ...extra })
const show = extra => describeInvitation(item(extra), now)

describe('describeInvitation', () => {
  it('says who a pending invitation is for, when it was sent and when it runs out', () => {
    expect(show()).toEqual({ title: 'Rahul', label: 'Pending', detail: 'Sent 24 Dec, 9:05 am · Expires 31 Dec, 9:05 am' })
  })
  it('marks invitations made before names existed', () => {
    expect(show({ clientName: null }).title).toBe('No name')
  })
  it('shows the account that joined when it differs from the typed name', () => {
    const joined = { state: 'accepted', acceptedAt: at(25) }
    expect(show({ ...joined, joinedName: 'Rahul S' })).toEqual({ title: 'Rahul', label: 'Joined', detail: 'Joined 25 Dec, 9:05 am as Rahul S' })
    expect(show({ ...joined, joinedName: 'rahul' }).detail).toBe('Joined 25 Dec, 9:05 am')
    expect(show({ ...joined, joinedName: 'Priya', clientName: null })).toEqual({ title: 'Priya', label: 'Joined', detail: 'Joined 25 Dec, 9:05 am' })
    expect(show(joined).detail).toBe('Joined 25 Dec, 9:05 am')
  })
  it('does not promise a future for expired or revoked links', () => {
    expect(show({ state: 'expired', expiresAt: at(23) })).toMatchObject({ label: 'Expired', detail: 'Sent 24 Dec, 9:05 am · Expired 23 Dec, 9:05 am' })
    expect(show({ state: 'revoked' })).toMatchObject({ label: 'Revoked', detail: 'Sent 24 Dec, 9:05 am' })
  })
})

it('the message carries the link once and how long it works, but not the private name', () => {
  const shareUrl = 'https://example.com/#/join/secret', text = shareText({ shareUrl, clientName: 'Asha', expiresAt: '2027-01-04T06:00:00Z' }, now, 'Asia/Kolkata')
  expect(text).toContain('until 4 Jan 2027, 11:30 am (Asia/Kolkata time)')
  expect(text.split(shareUrl)).toHaveLength(2)
  expect(text).not.toContain('Asha')
})
