import { useSyncExternalStore } from 'react'
import { useStore } from '../store/useStore.js'
import { assignedOutbox } from './coaching/outbox.js'
import { t } from './i18n.js'

// The word in the header. An unknown or failed sync gets no badge rather than a comforting one.
export function syncBadge({ signedIn, reached, online, unsent }) {
  if (!signedIn) return 'On this device'
  return reached && online && !unsent ? 'Synced' : null
}

// A failed save only leaves a mark in localStorage, which announces nothing in its own tab.
function subscribe(changed) {
  const timer = setInterval(changed, 2000)
  window.addEventListener('online', changed)
  window.addEventListener('offline', changed)
  return () => {
    clearInterval(timer)
    window.removeEventListener('online', changed)
    window.removeEventListener('offline', changed)
  }
}

export function useSyncBadge() {
  const userId = useStore(s => s.user?.id)
  // The server's config is only there once it has answered since the app opened.
  const reached = useStore(s => s.ready && !!s.config)
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => false)
  const unsent = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem('gym_dirty') === '1' || (!!userId && assignedOutbox.pending(userId).length > 0),
    () => true
  )
  const label = syncBadge({ signedIn: !!userId, reached, online, unsent })
  return label && t(label)
}
