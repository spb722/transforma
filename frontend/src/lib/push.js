// Web Push subscribe/unsubscribe — requires a signed-in profile (subscriptions are stored
// server-side per user, same as everything else under /api).
import { t } from './i18n.js'
import { api } from './api.js'
import { useStore } from '../store/useStore.js'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const pushPermission = () => (pushSupported() ? Notification.permission : 'unsupported')

const urlBase64ToUint8Array = b64 => {
  const padded = (b64 + '='.repeat((4 - b64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)))
}

async function subscribe() {
  if (!pushSupported()) throw new Error('Push notifications are not supported in this browser')
  const owner = useStore.getState().user?.id             // the browser may ask the person for a while
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Notifications permission was not granted')
  const reg = await navigator.serviceWorker.ready
  const { key } = await api('/api/push/public-key')
  const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) })
  await api('/api/push/subscribe', { owner, method: 'POST', body: JSON.stringify({ subscription: subscription.toJSON() }) })
}

export async function enablePush() {
  try { await subscribe() }
  catch (e) {
    if (e.status !== 422) throw e
    // The server does not send to this browser's push service. The switch in Settings shows what
    // the browser holds, so nothing may stay behind there.
    await disablePush().catch(() => {})
    throw new Error(t('Notifications from this app are not supported in this browser.'))
  }
}

export async function disablePush() {
  if (!pushSupported()) return
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return
  await sub.unsubscribe()
  await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {})
}

export const sendTestPush = () => api('/api/push/test', { method: 'POST', body: '{}' })
