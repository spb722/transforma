import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { coachingMutation } from '../../lib/coaching/api.js'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import TrainerClient from '../../components/coaching/TrainerClient.jsx'
import { loadProblem } from '../../lib/coaching/words.js'
import { Button, Skeleton } from '../../components/ui.jsx'
import { confirmSheet } from '../../sheets.jsx'
import { backTo } from '../../lib/nav.js'

// What the trainer sees of one client. The client's own page is ClientHome.jsx.
export default function ClientWorkspace() {
  const { relationshipId } = useParams()
  const store = useCoachingStore()
  const accountId = store.userId
  const [failure, setFailure] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const requestId = useRef(0)
  const mounted = useRef(false)
  const workspaceError = failure?.accountId === accountId && failure.relationshipId === relationshipId ? failure.error : null
  const workspace = store.trainerWorkspace?.relationship?.id === relationshipId ? store.trainerWorkspace : null
  const [ending, setEnding] = useState(false)
  const [startError, setStartError] = useState('')
  useEffect(() => { setStartError('') }, [accountId, relationshipId])
  const load = store.loadTrainerWorkspace
  // Another coaching request can clear the shared error before this screen renders it.
  const refreshWorkspace = useCallback(async () => {
    if (!accountId) return
    const request = ++requestId.current
    const current = () => mounted.current && request === requestId.current && useCoachingStore.getState().userId === accountId
    setRefreshing(true)
    try {
      const updated = await load(relationshipId)
      if (current() && updated) setFailure(null)
    } catch (error) {
      if (current()) setFailure({ accountId, relationshipId, error })
    } finally {
      if (current()) setRefreshing(false)
    }
  }, [accountId, load, relationshipId])
  useEffect(() => {
    mounted.current = true
    refreshWorkspace()
    store.startRevalidation(refreshWorkspace)
    return () => {
      mounted.current = false
      requestId.current += 1
      store.stopRevalidation()
    }
  }, [refreshWorkspace, store.startRevalidation, store.stopRevalidation])
  // Was a native window.confirm() — the one unstyled, unthemed dialog left in the
  // coaching surface, and the most destructive action in it. Matches the rest of
  // the app's confirmSheet pattern (e.g. "Give day off" in the schedule manager).
  const end = () => confirmSheet({
    title: 'End this coaching relationship?',
    message: 'The client keeps their records and trainer access stops immediately.',
    confirmText: 'End coaching',
    danger: true,
    onConfirm: async () => {
      setEnding(true)
      try {
        await coachingMutation('/relationships/end', { relationshipId, expectedVersion: workspace.relationship.version })
        store.clearTrainerData()
        backTo('/studio', { replace: true })
      } catch (error) { setStartError(error.message) } finally { setEnding(false) }
    }
  })
  // The trainer's list knows a name before the page has loaded.
  const listed = store.trainerOverview?.items.find(item => item.relationship.id === relationshipId)
  return <CoachingShell mode="trainer" title={(workspace || listed)?.client?.name || 'Client'} eyebrow="Client" back={() => backTo('/studio')}>
    {workspaceError && <section className="coaching-panel">
      <p className="coaching-error" role="alert">{loadProblem(workspaceError) || 'Could not load this page.'}</p>
      {workspace && <p className="coaching-muted">Showing what was last loaded. It may be out of date.</p>}
      <div className="coaching-actions"><Button disabled={refreshing} onClick={refreshWorkspace}>Try again</Button></div>
    </section>}
    {!workspace ? workspaceError ? null : (
      <section className="coaching-panel" style={{ display: 'grid', gap: 10 }}>
        <p role="status">Loading…</p>
        <div aria-hidden="true" style={{ display: 'grid', gap: 10 }}>
          <Skeleton style={{ height: 14, width: '30%' }} />
          <Skeleton style={{ height: 20, width: '55%' }} />
          <Skeleton style={{ height: 12, width: '75%' }} />
        </div>
      </section>
    ) : <TrainerClient key={`${accountId}:${relationshipId}`} workspace={workspace} refresh={refreshWorkspace} ending={ending} problem={startError} onEnd={end} />}
  </CoachingShell>
}
