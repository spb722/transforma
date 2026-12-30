import { useSyncExternalStore } from 'react'
import { useStore } from '../store/useStore.js'
import { assignedOutbox } from './coaching/outbox.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { t } from './i18n.js'

// The word in the header. An unknown or failed sync gets no badge rather than a comforting one.
export function syncBadge({ signedIn, synced, online, unsent }) {
  if (!signedIn) return 'On this device'
  return synced && online && !unsent ? 'Synced' : null
}

// Unsent coach results wait in localStorage, which announces nothing in its own tab.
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
  const synced = useStore(s => s.synced)
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => false)
  const unsent = useSyncExternalStore(
    subscribe,
    () => !!userId && assignedOutbox.pending(userId).length > 0,
    () => true
  )
  const mealsWait = useCoachingStore(s => Object.keys(s.mealTaps || {}).length > 0)
  const label = syncBadge({ signedIn: !!userId, synced, online, unsent: unsent || mealsWait })
  return label && t(label)
}
