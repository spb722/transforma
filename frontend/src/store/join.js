// Joining two copies on one device; between a device and the server it is lib/merge-states.js alone.
import { isMap, same } from '../lib/state.js'
import { mergeStates } from '../lib/merge-states.js'

export { mergeStates }

const done = active => (Array.isArray(active?.entries) ? active.entries : []).flatMap((entry, at) =>
  (Array.isArray(entry?.sets) ? entry.sets : []).flatMap((set, n) => (set?.done ? [JSON.stringify([entry.id, set.w || 0, set.r || 0, set.sec || 0, set.min || 0]) + `@${at}.${n}`] : [])))
const values = sets => sets.map(set => set.slice(0, set.lastIndexOf('@')))
/* The workout in progress, from two tabs or two versions of the page. Only one can go on: the one
   that was changed since `base` (undefined: nobody knows), or of one workout the copy with more in
   it. If the other has sets this one lacks, it is a clash. */
export function joinActive(base, mine, theirs, workouts, clashes) {
  const open = active => {
    const session = active && (active.assignedSessionId || active.id), finished = session && workouts.find(w => w.id === session || w.assignedSessionId === session)
    if (!finished) return active
    const there = values(done(finished))
    if (values(done(active)).some(set => !there.includes(set))) clashes.push({ list: 'workouts', id: String(session), kept: finished, other: active })
    return null
  }
  if (same(mine, theirs)) return open(mine)
  mine = open(mine); theirs = open(theirs)
  if (base !== undefined && same(theirs, base)) return mine
  if (!mine || (base !== undefined && same(mine, base))) return theirs
  if (!theirs) return mine
  const [a, b] = [done(mine), done(theirs)]
  const [kept, other, more, less] = mine.id === theirs.id && b.length > a.length ? [theirs, mine, b, a] : [mine, theirs, a, b]
  if (less.some(set => !more.includes(set))) clashes.push({ list: 'active', id: String(kept.id ?? ''), kept, other })
  return kept
}

const PRINT = 'print:'                                       // no version of a server has a colon in it
/* A fingerprint of what an older server holds. It has no versions, only a time, and two different
   copies can have the same time. Results it adds by itself and what it never keeps do not count. */
export function print(state) {
  if (!isMap(state)) return null
  const { active, _ts, _rev, capabilities, relationships, trainer, coaching, ...rest } = state
  return PRINT + hash(JSON.stringify({ ...rest, workouts: (rest.workouts || []).filter(w => !w?.assignedReceivedAt).sort((a, b) => (String(a?.id) < String(b?.id) ? -1 : 1)) }))
}
export function hash(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57                         // cyrb53
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return text.length + '-' + (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}
export const versionOf = base => (base && !base.startsWith(PRINT) ? base : null)
