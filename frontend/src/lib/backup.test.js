import { describe, expect, it } from 'vitest'
import { DEF } from './state.js'
import { backupOf, partFor } from './backup.js'

const own = { id: 'w', d: '2026-12-28', entries: [{ id: '0025', sets: [{ w: 60, r: 8, done: true, rir: 2 }] }] }
const S = { ...structuredClone(DEF), workouts: [own], routines: [{ id: 'r', name: 'Push', ex: [{ id: '0025' }] }], extra: { from: 'the app' } }
const prescription = { unit: 'lb', dayName: 'Push', exercises: [{ entryId: 'e1', exerciseId: '0025', sets: [{ weight: 100, reps: 8 }] }] }
const assigned = (id, over) => ({ id, d: '2026-12-28', name: 'Push', assignedSessionId: id, assignedPrescription: prescription, relationshipId: 'rel', occurrenceId: `o-${id}`, entries: [{ id: '0025', sets: [{ w: 100, r: 8, done: true }] }], ...over })
const theirs = { ...S, workouts: [own, assigned('waits', { assignedSync: 'waiting', vol: 800 }), assigned('sent', { assignedSync: 'synced' })], active: assigned('open', { assignedSync: 'started' }) }
const result = { sessionId: 'waits', state: 'finished', clientFinishedAt: '2026-12-28T10:00:00.000Z', actualWorkout: { id: 'waits' } }
const read = data => JSON.parse(JSON.stringify(data))
const file = read(backupOf(theirs, 'kim', [{ ...result, queuedAt: '2026-12-28T10:00:01.000Z', attention: { status: 409 } }])), nameless = read(theirs)

describe('a backup', () => {
  it('says whose it is and what waits to be sent, exactly as it would be sent', () => { expect(file._backup).toEqual({ owner: 'kim', results: [result] }) })
  it('of a guest says nothing about anybody', () => { expect(backupOf(S)).toEqual(S) })
  it('comes back as it was, without the part that is only for the file', () => { expect(partFor(read(backupOf(S, 'kim')), { id: 'kim' })).toEqual({ state: S, results: [], leftOut: false }) })
})

describe('a trainer’s workout in a backup', () => {
  it('comes back for its owner, with the result as it was', () => { expect(partFor(file, { id: 'kim' })).toEqual({ state: theirs, results: [result], leftOut: false }) })
  it.each([['somebody else', { id: 'lee', relationships: ['rel'] }], ['a guest', {}]])('is not opened, sent or marked for %s, but what was lifted stays', (_, who) => {
    const { state, results, leftOut } = partFor(file, who)
    expect([state.active, results, leftOut]).toEqual([null, [], true])
    expect(state.workouts.map(w => w.id)).toEqual(['w', 'waits', 'sent'])
    expect(JSON.stringify(state)).not.toMatch(/assigned|relationship|occurrence|_backup/)
    expect(state.workouts[1].entries[0].sets[0].w).toBeCloseTo(45.36, 1); expect(state.workouts[1].vol).toBeCloseTo(363, 0)
  })
  it('is left out without a word if only finished and received ones are in it', () => {
    expect(partFor(read(backupOf({ ...S, workouts: [own, assigned('sent', { assignedSync: 'synced' })] }, 'kim')), {}).leftOut).toBe(false)
  })
  it.each([['the open workout', { ...S, active: theirs.active }, []], ['a finished one', { ...S, workouts: [theirs.workouts[1]] }, []], ['a result', S, [result]]])('%s alone is reason enough to say so', (_, state, results) => {
    expect(partFor(read(backupOf(state, 'kim', results)), {}).leftOut).toBe(true); expect(partFor(read(backupOf(state, 'kim', results)), { id: 'kim' }).leftOut).toBe(false)
  })
  it('in a file that names nobody belongs to whoever has that trainer', () => {
    expect(partFor(nameless, { id: 'kim', relationships: ['rel'] })).toEqual({ state: theirs, results: [], leftOut: false })
    for (const who of [{ id: 'kim', relationships: ['other'] }, { id: 'kim' }, {}]) expect(partFor(nameless, who)).toMatchObject({ state: { active: null }, results: [], leftOut: true })
  })
  it('in a file that names nobody also belongs to who has its result already', () => {
    const { state, leftOut } = partFor(nameless, { id: 'kim', finished: ['sent'] })
    expect([state.workouts[1].assignedSessionId, state.workouts[2], state.active, leftOut]).toEqual([undefined, theirs.workouts[2], null, true])
    expect(JSON.stringify(partFor(file, { id: 'lee', finished: ['sent'] }).state)).not.toMatch(/assigned/)
  })
  it('that is finished by now is not opened a second time', () => {
    expect(partFor(file, { id: 'kim', finished: ['open'] })).toMatchObject({ state: { active: null }, leftOut: false })
    expect(partFor({ ...file, _backup: { owner: 'kim', results: [{ ...result, sessionId: 'open' }] } }, { id: 'kim' }).state.active).toBeNull()
  })
  it('a workout of one’s own stays open for anybody', () => {
    const open = { ...S, active: { id: 'own', name: 'Legs', entries: [] } }
    expect(partFor(read(backupOf(open, 'kim')), {})).toEqual({ state: open, results: [], leftOut: false })
  })
  it('a part that was changed by hand loses only what cannot be sent', () => {
    expect(partFor({ ...file, _backup: { owner: 'kim', results: [null, 5, {}, { sessionId: 7 }, result, result] } }, { id: 'kim' }).results).toEqual([result])
    expect(partFor({ ...file, _backup: 'x' }, { id: 'kim' }).leftOut).toBe(true)
    expect(partFor({ workouts: [own], routines: [] }, {}).state).toMatchObject({ workouts: [own], active: null, week: {} })
  })
})
