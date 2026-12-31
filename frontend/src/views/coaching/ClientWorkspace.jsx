import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { coachingMutation } from '../../lib/coaching/api.js'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import ContactTrainer from '../../components/coaching/ContactTrainer.jsx'
import ContactClient from '../../components/coaching/ContactClient.jsx'
import TrainerClient from '../../components/coaching/TrainerClient.jsx'
import TodayWorkoutCard from '../../components/coaching/TodayWorkoutCard.jsx'
import DetailsCard from '../../components/coaching/DetailsCard.jsx'
import WorkoutDetails from '../../components/coaching/WorkoutDetails.jsx'
import { dateInZone, mondayInZone } from '../../lib/coaching/dates.js'
import { loadProblem, niceDay, zoneNote } from '../../lib/coaching/words.js'
import { Button, Skeleton } from '../../components/ui.jsx'
import { checkInSummary } from '../../lib/coaching/check-in-form.js'
import { confirmSheet } from '../../sheets.jsx'
import { backTo } from '../../lib/nav.js'
import { ownAssignmentSchedule } from '../../lib/coaching/schedule.js'

export default function ClientWorkspace({ mode }) {
  const { relationshipId } = useParams()
  const nav = useNavigate()
  const store = useCoachingStore()
  const accountId = store.userId
  const [failure, setFailure] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const requestId = useRef(0)
  const mounted = useRef(false)
  const workspaceError = failure?.accountId === accountId && failure.relationshipId === relationshipId && failure.mode === mode ? failure.error : null
  const loaded = mode === 'trainer' ? store.trainerWorkspace : store.ownViewedWorkspace
  const connectionFailure = workspaceError && (workspaceError.status == null || workspaceError.status === 0 || workspaceError.status === 408 || workspaceError.status >= 500)
  const cached = mode === 'client' && connectionFailure && store.ownWorkspace?.relationship?.id === relationshipId ? store.ownWorkspace : null
  const workspace = loaded?.relationship?.id === relationshipId ? loaded : cached
  const [ending, setEnding] = useState(false)
  const [startError, setStartError] = useState('')
  const [selectedOccurrenceId, setSelectedOccurrenceId] = useState(null)
  useEffect(() => { setSelectedOccurrenceId(null); setStartError('') }, [accountId, relationshipId, mode])
  const load = mode === 'trainer' ? store.loadTrainerWorkspace : store.loadOwnWorkspace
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
      if (current()) setFailure({ accountId, relationshipId, mode, error })
    } finally {
      if (current()) setRefreshing(false)
    }
  }, [accountId, load, relationshipId, mode])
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
        const instead = { replace: true }
        if (mode === 'trainer') backTo('/studio', instead); else nav('/coaching', instead)
      } catch (error) { setStartError(error.message) } finally { setEnding(false) }
    }
  })
  const visibleSchedule = workspace ? ownAssignmentSchedule(workspace) : { upcoming: [], canceled: [], past: [] }
  const rows = workspace?.occurrences || workspace?.workout?.occurrences || []
  const selectedOccurrence = rows.find(item => item.id === selectedOccurrenceId)
  const relevantOccurrences = [...visibleSchedule.upcoming.slice(0, 10), ...visibleSchedule.canceled.slice(0, 4), ...visibleSchedule.past.slice(0, 4)]
  const trainer = mode === 'trainer'
  const active = workspace?.relationship.status === 'active'
  const open = page => nav(`/coaching/${relationshipId}/${page}`)
  const progress = () => open('progress')
  const today = workspace ? dateInZone(new Date(), workspace.relationship.timeZone) : ''
  const planText = () => workspace.workout ? `${workspace.workout.content.name} · ${workspace.workout.content.days.length} training ${workspace.workout.content.days.length === 1 ? 'day' : 'days'}` : 'No weekly plan yet. One-time workouts show in the schedule.'
  const dietPanel = () => <section className="coaching-panel"><h2>Diet</h2><p>{workspace.diet ? `${workspace.diet.content.name} · Updated ${niceDay(dateInZone(new Date(workspace.diet.publishedAt), workspace.relationship.timeZone))}` : 'Your trainer has not sent a diet yet.'}</p><div className="coaching-actions">{workspace.diet ? <Button onClick={() => open('diet')}>View diet</Button> : null}</div></section>
  const checkInPanel = () => <section className="coaching-panel"><h2>Weekly check-in</h2><p>{checkInSummary(workspace.checkIn, mondayInZone(new Date(), workspace.relationship.timeZone), false)}</p><Button onClick={() => open('check-in')}>Open check-in</Button></section>
  const feesPanel = () => {
    const unpaid = workspace.fees?.filter(x => x.status === 'unpaid').length || 0
    const overdue = workspace.fees?.filter(x => x.overdue).length || 0
    return <section className="coaching-panel"><h2>Fees</h2><p>{!workspace.fees?.length ? 'No fees have been added.' : unpaid ? `${unpaid} unpaid${overdue ? ` · ${overdue} overdue` : ''}` : 'Nothing to pay.'}</p><Button onClick={() => open('fees')}>View fees</Button></section>
  }
  const rowStatus = item => item.statusLabel || (item.state === 'canceled' ? 'Day off' : item.state === 'started' ? 'In progress' : item.state === 'completed' ? 'Completed' : item.scheduledDate < today ? 'Missed' : 'Scheduled')
  const schedulePanel = () => (workspace.workout || rows.length > 0) && <section className="coaching-panel"><h2>Schedule</h2>{workspace.workout && <p>Your plan: {planText()}</p>}<p>Upcoming workouts, days off and recent results{zoneNote(workspace.relationship.timeZone)}.</p><div className="coaching-schedule">{relevantOccurrences.length ? relevantOccurrences.map(item => <div key={item.id}><span>{niceDay(item.scheduledDate)}</span><button className="coaching-schedule-name" onClick={() => { setSelectedOccurrenceId(item.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>{item.prescription?.dayName || 'Workout'}</button><small>{rowStatus(item)}{item.oneTime ? ' · One-time' : ''}{item.customized ? ' · Customized' : ''}{item.overrideDate ? ` · Moved from ${niceDay(item.originalDate)}` : ''}</small></div>) : <p>No upcoming workouts are scheduled.</p>}</div></section>
  // Matches the consent the client gave when joining.
  const counts = `${workspace?.personalSummary?.workouts || 0} workouts and ${workspace?.personalSummary?.weighIns || 0} weigh-ins`
  const sharing = !active ? 'Coaching has ended, so your trainer can no longer see your records. They stay with you.'
    : `While coaching is active, your trainer can see your workout and weight history, the plans they gave you, the meals you mark, your check-ins and fees. Your history has ${counts}.`
  // A client's own page is not titled with their own name. The trainer's list knows a name before the page has loaded.
  const listed = trainer && store.trainerOverview?.items.find(item => item.relationship.id === relationshipId)
  const title = trainer ? (workspace || listed)?.client?.name || 'Client' : 'Your coaching'
  const eyebrow = trainer ? 'Client' : workspace?.trainer?.displayName ? `With ${workspace.trainer.displayName}` : 'Coaching'
  return <CoachingShell mode={mode} title={title} eyebrow={eyebrow} back={() => trainer ? backTo('/studio') : nav('/coaching')}>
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
    ) : trainer ? <TrainerClient key={`${accountId}:${relationshipId}`} workspace={workspace} refresh={refreshWorkspace} ending={ending} problem={startError} onEnd={end} /> : <>
      {workspace.relationship.status === 'ended' && <div className="coaching-banner"><div><strong>Coaching has ended</strong><p>Nothing here can be changed. The client keeps these records.</p></div></div>}
      <DetailsCard workspace={workspace} />
      {workspace.relationship.status === 'active' && <TodayWorkoutCard key={`${accountId}:${relationshipId}`} workspace={workspace} mode={mode} onProgress={progress} />}
      {selectedOccurrence && <WorkoutDetails occurrence={selectedOccurrence} timeZone={workspace.relationship.timeZone} today={dateInZone(new Date(), workspace.relationship.timeZone)} daySummary={selectedOccurrence.day} onClose={() => setSelectedOccurrenceId(null)} />}
      {workspace.relationship.status === 'ended' && workspace.workout && <section className="coaching-panel"><h2>Workout plan you received</h2>{workspace.workout.content.days.map(day => <div key={day.id}><h3>{day.name}</h3>{day.exercises.map(exercise => <p key={exercise.entryId}>{exercise.name}: {exercise.sets.map(set => exercise.mode === 'reps' ? `${set.weight || 0} ${workspace.workout.content.unit} × ${set.reps}` : exercise.mode === 'time' ? `${set.seconds} seconds` : `${set.minutes} minutes`).join(', ')}</p>)}</div>)}</section>}
      <div className="coaching-section-grid coaching-client-grid">{checkInPanel()}{dietPanel()}{feesPanel()}</div>
      {schedulePanel()}
      <section className="coaching-panel"><h2>Progress</h2><p>See which workouts were done, the weights lifted and body weight.</p><Button onClick={progress}>View progress</Button></section>
      <section className="coaching-panel"><h2>What your trainer can see</h2><p>{sharing}</p></section>
      <ContactClient key={`contact:${accountId}:${relationshipId}:${mode}`} workspace={workspace} mode={mode} />
      <section className="coaching-panel"><h2>Contact trainer</h2><ContactTrainer number={workspace.trainer?.whatsAppNumber} /></section>
      {startError && <p className="coaching-error" role="alert">{startError}</p>}
      <div className="coaching-danger"><Button disabled={ending || workspace.relationship.status === 'ended'} onClick={end}>{ending ? 'Ending…' : 'End coaching'}</Button></div>
    </>}
  </CoachingShell>
}
