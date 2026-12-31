import { t } from './i18n.js'

/* The only way to the server; request.test.js fails if there is another. A page belongs to one person.
   Every request for an account says whose page it comes from, and the server answers only if that is
   who is signed in. A page whose person has left sends nothing and takes no answer. */

// Asked by anybody, or about who is signed in. The admin page has a sign-in of its own.
const ANYBODY = /^\/api\/(config|me|(login|register)\/(options|verify)|admin\/.+)$/
// Asked by a signed-in person like everything else, but also before anybody has signed in.
const NOBODY_YET = /^\/api\/coaching\/invitations\/preview$/

let page = { whose: () => ({ id: null }), lost: () => {} }
// `whose`: { id, other, nobody, since } at this moment; without an ID nothing may leave. `since` changes with every sign-in. `lost`: the server says the session is over ('ENDED') or somebody else's ('OTHER').
export const bindPage = bound => { page = bound }
export const mayAsk = () => !!page.whose().id

const away = (sent, other = page.whose().other) => Object.assign(
  new Error(`${t(other ? 'Somebody else is signed in on this browser now.' : 'You are signed out.')} ${t(sent ? 'Sign in again to see whether this was saved.' : 'This was not sent.')}`),
  { away: true, status: other ? 409 : 401, code: other ? 'OTHER_ACCOUNT' : 'SIGNED_OUT' })

/* { ok, status, headers, data }. `owner`: whose the content is, if that is not certain. `leaving`:
   signs out this person, who has left the page already. An error with `away` means that the page is
   not this person's any more: it locks or says so itself. */
export async function request(path, { owner, leaving, ...options } = {}) {
  const route = path.split('?')[0], { id, nobody, since } = page.whose(), who = leaving || id
  const open = ANYBODY.test(route) || (nobody && NOBODY_YET.test(route))
  if (!open && (!who || (owner && owner !== who))) throw away(false)
  const check = () => { if (!open && !leaving && page.whose().id !== who) throw away(true) }
  let response, data
  try {
    response = await fetch(path, open ? options : { ...options, headers: { ...options.headers, 'X-Transforma-Person': who } })
    data = await response.json().catch(() => null)
  } catch (error) {
    check()
    // The browser only says "Failed to fetch".
    throw error instanceof TypeError ? new TypeError(t('Could not connect. Check your internet, then try again.')) : error
  }
  check()
  const { ok, status, headers } = response
  // Not signed in when it was asked, but by now: the server has done nothing, so it is asked again.
  if (status === 401 && (!open || route === '/api/me') && !route.startsWith('/api/logout') && page.whose().since !== since) return request(path, { owner, leaving, ...options })
  // Signing out has its own answer to both, and a version in a save can belong to somebody else too.
  if (!open && !route.startsWith('/api/logout')) {
    const lost = status === 401 ? 'ENDED' : status === 409 && (data?.code || data?.error?.code) === 'OTHER_ACCOUNT' && !route.startsWith('/api/data') ? 'OTHER' : null
    if (lost) {
      page.lost(lost)
      throw away(false, lost === 'OTHER')
    }
  }
  return { ok, status, headers, data }
}
