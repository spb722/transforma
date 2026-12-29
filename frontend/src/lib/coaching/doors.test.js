import { describe, expect, it } from 'vitest'
import { coachingDoor, detailsPath, landingPath } from './doors.js'

describe('landingPath', () => {
  it('opens the client list for trainers and Home for everyone else', () => {
    expect(landingPath({ id: 't', capabilities: { trainer: true } })).toBe('/studio')
    expect(landingPath({ id: 'c', capabilities: { trainer: false, client: true } })).toBe('/home')
    expect(landingPath({ id: 'old-cache' })).toBe('/home')
    expect(landingPath(null)).toBe('/home')
  })
  it('returns a trainer to the workout they are in the middle of', () => {
    expect(landingPath({ id: 't', capabilities: { trainer: true } }, true)).toBe('/workout')
  })
})

describe('coachingDoor', () => {
  const workspace = { relationship: { id: 'r1', status: 'active' } }

  it('stays shut for guests and people who never had a trainer', () => {
    const shut = { active: false, relationshipId: null, any: false }
    expect(coachingDoor(null, null)).toEqual(shut)
    expect(coachingDoor(null, { relationships: [] })).toEqual(shut)
  })
  it('opens from the saved workspace alone, so it works offline', () => {
    expect(coachingDoor(workspace, null)).toEqual({ active: true, relationshipId: 'r1', any: true })
  })
  it('opens as soon as the relationship list arrives, before the workspace does', () => {
    const bootstrap = { relationships: [{ id: 'old', status: 'ended' }, { id: 'r2', status: 'active' }] }
    expect(coachingDoor(null, bootstrap)).toEqual({ active: true, relationshipId: 'r2', any: true })
  })
  it('keeps old records reachable once coaching has ended, without an active door', () => {
    expect(coachingDoor(null, { relationships: [{ id: 'old', status: 'ended' }] })).toEqual({ active: false, relationshipId: null, any: true })
    expect(coachingDoor({ relationship: { id: 'old', status: 'ended' } }, null)).toEqual({ active: false, relationshipId: null, any: true })
  })
  it('shuts at once when coaching ends, even while the saved workspace still says active', () => {
    expect(coachingDoor(workspace, { relationships: [{ id: 'r1', status: 'ended' }] })).toEqual({ active: false, relationshipId: null, any: true })
  })
  it('trusts a new workspace the relationship list has not caught up with', () => {
    expect(coachingDoor(workspace, { relationships: [] }).active).toBe(true)
  })
})

describe('where Settings opens "Your details"', () => {
  const own = (status, detailsFilled) => ({ relationship: { id: 'r1', status }, detailsFilled })
  const list = (status, detailsFilled) => ({ relationships: [{ id: 'r1', status, detailsFilled }] })
  it('is the shared answers while the trainer has some, and the own ones otherwise', () => {
    expect(detailsPath(own('active', true), list('active', true))).toBe('/coaching/r1/details')
    expect(detailsPath(own('active', false), null)).toBe('/details')
    expect(detailsPath(own('active', false), list('active', true))).toBe('/coaching/r1/details')
    expect(detailsPath(own('active', true), list('ended', true))).toBe('/details')
    expect(detailsPath(null, null)).toBe('/details')
  })
})
