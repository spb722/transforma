import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import TodayWorkoutCard from '../../components/coaching/TodayWorkoutCard.jsx'
import DetailsCard from '../../components/coaching/DetailsCard.jsx'
import MealCard from '../../components/coaching/Meals.jsx'
import { Button, EmptyState, Skeleton } from '../../components/ui.jsx'
import { dateInZone } from '../../lib/coaching/dates.js'
import { niceDay } from '../../lib/coaching/words.js'

const endedOn = relationship => relationship.endedAt ? niceDay(dateInZone(new Date(relationship.endedAt), relationship.timeZone)) : ''

export default function ClientHome() {
  const nav = useNavigate()
  const { userId, bootstrap, ownWorkspace, error, loading, loadBootstrap, loadOwnWorkspace, startRevalidation, stopRevalidation } = useCoachingStore()
  const [failure, setFailure] = useState(null)
  const refreshHome = useCallback(async () => {
    try {
      const fresh = await loadBootstrap()
      if (useCoachingStore.getState().userId !== userId) return
      const relationship = fresh?.relationships?.find(item => item.status === 'active')
      if (relationship) await loadOwnWorkspace(relationship.id)
      if (useCoachingStore.getState().userId === userId) setFailure(null)
    } catch (error) {
      if (useCoachingStore.getState().userId === userId) setFailure({ userId, error })
    }
  }, [loadBootstrap, loadOwnWorkspace, userId])
  // Workspace refreshes share the store error field. Keep this screen's failed
  // bootstrap visible until its own retry succeeds.
  const homeError = (failure?.userId === userId ? failure.error : null) || error
  useEffect(() => { refreshHome(); startRevalidation(refreshHome); return stopRevalidation }, [refreshHome, startRevalidation, stopRevalidation])
  const active = bootstrap?.relationships?.find(x => x.status === 'active')
  const activeWorkspace = ownWorkspace?.relationship?.id === active?.id && ownWorkspace?.relationship?.status === 'active' ? ownWorkspace : null
  const archived = bootstrap?.relationships?.filter(x => x.status === 'ended') || []

  return <CoachingShell mode="client" title="Your coaching" eyebrow="Today">
    {homeError && <section className="coaching-panel">
      <p className="coaching-error" role="alert">{homeError.message}</p>
      {bootstrap && <p className="coaching-muted">Showing the last loaded coaching information.</p>}
      <Button disabled={loading} onClick={refreshHome}>Try again</Button>
    </section>}
    {!bootstrap ? homeError ? null : (
      // Loading and "no trainer yet" used to share one .coaching-empty treatment,
      // making a slow request look identical to a real empty state (FR-026).
      <section className="coaching-hero">
        <div style={{ width: '100%', display: 'grid', gap: 10 }}>
          <Skeleton style={{ height: 12, width: '35%' }} />
          <Skeleton style={{ height: 22, width: '65%' }} />
          <Skeleton style={{ height: 12, width: '85%' }} />
        </div>
      </section>
    ) : !active ? (
      <EmptyState
        className="coaching-panel"
        icon="personCircle"
        title="No active trainer"
        description="Open an invitation link from your trainer to connect. Your personal workouts remain available."
        action={<Button onClick={() => nav('/home')}>Open my workouts</Button>}
      />
    ) : <>
      <DetailsCard workspace={activeWorkspace} />
      <MealCard workspace={activeWorkspace} />
      {activeWorkspace ? <TodayWorkoutCard key={`${userId}:${active.id}`} workspace={activeWorkspace} onProgress={() => nav(`/coaching/${active.id}/progress`)} /> : <section className="coaching-panel"><p role="status">{homeError ? 'Today’s workout is unavailable. Try loading your coaching again.' : 'Loading today’s workout…'}</p>{!homeError && <Skeleton style={{ height: 24, width: '65%' }} />}</section>}
      <section className="coaching-hero"><div><span>With your trainer</span><h2>{activeWorkspace?.workout?.content?.name || 'Your plan and progress'}</h2><p>See your diet, send your weekly check-in, look at your fees and follow your progress.</p></div><Button variant="primary" onClick={() => nav(`/coaching/${active.id}`)}>Diet, check-ins and fees</Button></section>
      <div className="coaching-stat-grid"><article><span>Coaching</span><strong>Active</strong></article><article><span>Unpaid fees</span><strong>{activeWorkspace ? activeWorkspace.fees?.filter(item=>item.status==='unpaid').length || 0 : '—'}</strong></article><article><span>Coaching time zone</span><strong className="coaching-small-value">{active.timeZone.replaceAll('_', ' ')}</strong></article></div>
    </>}
    {archived.length > 0 && <section className="coaching-panel"><h2>Past coaching</h2><p>You can still see the plans, check-ins and fees from coaching that has ended.</p>{archived.map(relationship => <div className="coaching-actions" key={relationship.id}><span>Ended {endedOn(relationship)}</span><Button onClick={() => nav(`/coaching/${relationship.id}`)}>See past records</Button></div>)}</section>}
  </CoachingShell>
}
