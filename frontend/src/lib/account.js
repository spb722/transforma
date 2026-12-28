// Agreeing to the terms, and deleting the account. The rules are on the server (api/account.js, api/legal.js).
import { useStore } from '../store/useStore.js'
import { api, passkeyDelete } from './api.js'

/* Members from before the terms, or before their newest version. `agreed` is missing for somebody whose
   page has not heard from a server that knows about it; they are not asked. Nobody is asked while they train. */
export const mustAgree = (config, user, state) => !!config?.terms && !!user && user.agreed !== undefined && user.agreed !== config.terms && !state.active

export async function agree(version) {
  const { id } = useStore.getState().user
  try {
    const { user } = await api('/api/agree', { method: 'POST', body: JSON.stringify({ version }) })
    if (useStore.getState().user?.id === id) useStore.getState().setUser(user)
  } catch (e) {
    // The texts are newer than this page: it asks again, about those.
    if (e.code !== 'TERMS_CHANGED') throw e
    useStore.setState({ config: await api('/api/config') })
  }
}

/** Asks for the passkey, deletes everything on the server, then everything of this person on this device. */
export async function deleteAccount() {
  const { id } = useStore.getState().user
  await passkeyDelete()
  useStore.getState().forgetDeleted(id)
}
