// For tests only: /api/me and /api/data in memory. `merges` follows docs/SYNC.md; without it, it is
// the older server, which keeps whatever it is sent last. e2e/08-unsent-work.mjs uses the real one.
import { mergeStates, sameOnServer } from '../lib/merge-states.js'

const copy = value => JSON.parse(JSON.stringify(value))
const refuse = (status, code, more) => { throw Object.assign(new Error(code || 'HTTP ' + status), { status, code, ...more }) }

export function standIn(merges) {
  const versions = {}, ops = {}, current = {}
  const keep = (who, state) => {
    const rev = `rev-${Object.keys(versions).length + 1}`
    versions[rev] = { who, state }
    current[who] = rev
    server.states[who] = state
  }
  const now = who => {
    const state = server.states[who] || null
    // Put there by something else, like a restored folder: no earlier version counts any more.
    if (state && versions[current[who]]?.state !== state) { for (const rev in versions) if (versions[rev].who === who) versions[rev].void = true; keep(who, state) }
    const rev = state ? current[who] : null, results = server.results[who] || []
    const all = state || results.length ? { ...copy(state || {}), workouts: [...(state?.workouts || []).filter(w => !results.some(r => r.id === w.id)), ...results] } : null
    return { state: all && rev ? { ...all, _rev: rev } : all, rev, owner: who }
  }
  const save = (who, body) => {
    const before = now(who), known = ops[body.op], text = JSON.stringify(body)
    if (body.owner !== who || (versions[body.base] && versions[body.base].who !== who)) refuse(409, 'OTHER_ACCOUNT')
    if (!/^[\w-]{16,64}$/.test(body.op) || !body.state || Array.isArray(body.state)) refuse(422, 'INVALID')
    if (known && known.text !== text) refuse(422, 'OP_REUSED')
    if (known) return { ok: true, ts: 1, ...before, clashes: known.clashes, moreClashes: 0, repeat: true }
    if (body.replace && body.base !== before.rev) refuse(409, 'CHANGED', { rev: before.rev })
    const { active, _rev, ...sent } = copy(body.state), base = versions[body.base]
    const { state, clashes } = body.replace || !server.states[who] ? { state: sent, clashes: [] } : mergeStates(base && !base.void && !base.old ? base.state : null, sent, server.states[who])
    if (!server.states[who] || !sameOnServer(state, server.states[who])) keep(who, state)
    ops[body.op] = { text, clashes }
    return { ok: true, ts: 1, ...now(who), clashes, moreClashes: server.moreClashes || 0 }
  }
  const answer = (name, path, { method = 'GET', body, headers } = {}) => {
    if (server.offline) throw new TypeError('Failed to fetch')
    if (path === '/api/config') return {}
    const who = server.session[name]
    server.calls.push(method + ' ' + path)
    if (!who) refuse(401)
    // Whose page asks. Somebody else is signed in: nothing is done or answered.
    const person = headers?.['X-Transforma-Person']
    if (server.checks && person && person !== who) refuse(409, 'OTHER_ACCOUNT')
    server.asked.push({ who, person, path, method, body })
    if (path === '/api/me') return { user: { id: who, name: who } }
    if (path === '/api/data/merge' && !server.merges) refuse(404)
    if (!path.startsWith('/api/data')) { if (path.startsWith('/api/logout')) server.session[name] = null; return { ok: true } }
    const base = path.split('?base=')[1], found = versions[base && decodeURIComponent(base)]
    if (server.merges && found && found.who !== who) refuse(409, 'OTHER_ACCOUNT')
    if (method !== 'PUT') return server.merges ? { ...now(who), baseKnown: found?.who === who && !found.void && !found.old, ...(server.tellsAge ? { baseOld: found?.who === who && !found.void && !!found.old } : {}) } : { state: copy(server.states[who] || null) }
    server.bodies.push(body)
    if (server.refusePut) refuse(server.refusePut.status, server.refusePut.code, server.refusePut)
    const parsed = JSON.parse(body)
    let result = { ok: true, ts: 1 }
    if (path === '/api/data/merge') result = save(who, parsed)
    // The address of older websites: nothing is saved, and they have to be reloaded.
    else if (server.merges) refuse(426, 'RELOAD')
    else { const { active, ...state } = parsed.state; server.states[who] = state }
    if (server.loseAnswer) { server.loseAnswer = false; throw new TypeError('Failed to fetch') }
    return result
  }
  const server = {
    merges, states: {}, results: {}, session: {}, calls: [], bodies: [], asked: [], checks: true, tellsAge: true,
    request: async (...request) => answer(...request),
    // Time passes: the server no longer has the versions before the one of now, only that they were there.
    forget(who) { for (const rev in versions) if (versions[rev].who === who && rev !== current[who]) versions[rev].old = true },
    // Another device of the same person, which has seen everything the server has.
    elsewhere(who, change, more = {}) {
      const { state, rev } = now(who), next = copy(state)
      change(next)
      next._ts = Date.now()
      if (server.merges) save(who, { op: `elsewhere-${Math.random().toString(36).slice(2)}-0000000000`, owner: who, base: rev, state: next, ...more })
      else { delete next._rev; server.states[who] = next }
    }
  }
  return server
}
