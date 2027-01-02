// The one page of a client's own coaching: /coaching is the trainer of now, /coaching/:relationshipId also one of before.
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { coachingMutation } from '../../lib/coaching/api.js'
import { dateInZone, mondayInZone } from '../../lib/coaching/dates.js'
import { coachingDoor } from '../../lib/coaching/doors.js'
import { assignedTargetLabel } from '../../lib/coaching/logger.js'
import { loadProblem, zoneNote } from '../../lib/coaching/words.js'
import { capital } from '../../lib/format.js'
import { dateLocale, t } from '../../lib/i18n.js'
import { confirmSheet } from '../../sheets.jsx'
import ContactClient from '../../components/coaching/ContactClient.jsx'
import ContactTrainer from '../../components/coaching/ContactTrainer.jsx'
import DetailsCard from '../../components/coaching/DetailsCard.jsx'
import { Head } from '../../components/coaching/SwapDays.jsx'
import { BackButton, Button, EmptyState, ScreenHeader, Skeleton } from '../../components/ui.jsx'
import { PlanRow } from '../ReadyPlans.jsx'

// The saved one comes first: it is loaded again every half minute.
const coachingOf = (store, id) => [store.ownWorkspace, store.ownViewedWorkspace].find(item => id && item?.relationship?.id === id) || null
const openSheet = render => useUI.getState().openSheet(render)
const longDay = date => new Date(`${date}T12:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
const endedOn = ({ endedAt, timeZone }) => endedAt ? t('Ended {0}', longDay(dateInZone(new Date(endedAt), timeZone))) : t('Coaching has ended')

// The quiet line of each row.
function linesOf({ relationship, checkIn, diet, fees = [] }) {
  const unpaid = fees.filter(fee => fee.status === 'unpaid').length, overdue = fees.filter(fee => fee.overdue).length, meals = diet?.content.meals?.length
  return {
    checkIn: relationship.status !== 'active' ? checkIn ? t('Last one, week of {0}', longDay(checkIn.weekStart)) : t('None sent')
      : t(checkIn?.weekStart === mondayInZone(new Date(), relationship.timeZone) ? 'Sent this week' : 'Not sent this week'),
    diet: diet ? [diet.content.name, meals && t(meals === 1 ? '{0} meal' : '{0} meals', meals)].filter(Boolean).join(', ') : t('No diet yet'),
    fees: unpaid ? [t('{0} unpaid', unpaid), overdue && t('{0} overdue', overdue)].filter(Boolean).join(' · ') : t('Nothing to pay')
  }
}

export default function ClientHome() {
  const nav = useNavigate(), { relationshipId } = useParams(), store = useCoachingStore()
  const { bootstrap, ownWorkspace, refreshOwnCoaching, loadOwnWorkspace, startRevalidation, stopRevalidation } = store
  const [failure, setFailure] = useState(null), [busy, setBusy] = useState(false)
  // The trainer of now comes with everything else. Only coaching that has ended is asked for by itself.
  const refresh = useCallback(async () => {
    setBusy(true)
    try {
      const own = await refreshOwnCoaching()
      if (relationshipId && relationshipId !== own?.workspace?.relationship.id) await loadOwnWorkspace(relationshipId)
      setFailure(null)
    } catch (error) { setFailure(error) } finally { setBusy(false) }
  }, [relationshipId, refreshOwnCoaching, loadOwnWorkspace])
  useEffect(() => { refresh(); startRevalidation(refresh); return stopRevalidation }, [refresh, startRevalidation, stopRevalidation])

  const id = relationshipId || coachingDoor(ownWorkspace, bootstrap).relationshipId, workspace = coachingOf(store, id)
  // The app reloads coaching too, and only the last of two requests says what went wrong.
  const problem = failure || store.error, ended = workspace?.relationship.status === 'ended'
  const before = ended ? [] : bootstrap?.relationships?.filter(item => item.status === 'ended') || []
  const zone = workspace && zoneNote(workspace.relationship.timeZone) && workspace.relationship.timeZone.replaceAll('_', ' ')
  const lines = workspace && linesOf(workspace), open = page => () => nav(`/coaching/${id}/${page}`), plan = ended && workspace.workout?.content

  return <div className="narrow my-coaching">
    {ended && <BackButton label={t('Back')} onClick={() => nav('/coaching')} />}
    <ScreenHeader title={t('Coaching')} below={[workspace?.trainer?.displayName && t('With {0}', workspace.trainer.displayName), zone].filter(Boolean).join(' · ')} />
    {problem && <section className="coaching-panel">
      <p role="alert">{t(loadProblem(problem))}</p>
      {workspace?.cachedAt && <p>{t('Last loaded: {0}', new Date(workspace.cachedAt).toLocaleString(dateLocale()))}</p>}
      <div className="coaching-actions"><Button disabled={busy} onClick={refresh}>{t('Try again')}</Button></div>
    </section>}
    {ended && <section className="coaching-panel"><h2>{t('Coaching has ended')}</h2><p>{t('Nothing here can be changed. You keep these records.')}</p></section>}
    {workspace ? <>
      <DetailsCard workspace={workspace} />
      <div className="plans-list">
        <PlanRow title={t('Weekly check-in')} sub={lines.checkIn} onClick={open('check-in')} />
        <PlanRow title={t('Diet')} sub={lines.diet} onClick={open('diet')} />
        <PlanRow title={t('Fees')} sub={lines.fees} onClick={open('fees')} />
        <PlanRow title={t('Progress')} sub={t('Your workouts and weights')} onClick={open('progress')} />
      </div>
      <div className="plans-list">
        <PlanRow title={t('Message your trainer')} onClick={() => openSheet(close => <div className="my-coaching"><Head title={t('Message your trainer')} close={close} /><ContactTrainer number={workspace.trainer?.whatsAppNumber} /></div>)} />
        <PlanRow title={t('What your trainer can see')} onClick={() => openSheet(close => <WhatTheySee first={workspace} close={close} onEnded={() => { setFailure(null); nav('/coaching', { replace: true }) }} />)} />
      </div>
    </> : id || !bootstrap ? !problem && <section className="coaching-panel" role="status" aria-label={t('Loading…')}><Skeleton style={{ display: 'block', height: 20, width: '55%' }} /><Skeleton style={{ display: 'block', height: 14, width: '75%', marginTop: 12 }} /></section>
      : <EmptyState className="coaching-panel" icon="personCircle" title={t('No active trainer')} description={t('Open the link your trainer sent you.')} />}
    {plan && <section className="coaching-panel"><h2>{t('Workout plan')}</h2>{plan.name && <p>{plan.name}</p>}{plan.days.map(day => <div key={day.id}><h3>{day.name}</h3>
      {day.exercises.map(exercise => <p key={exercise.entryId}>{capital(exercise.name)}: {exercise.sets.map(set => assignedTargetLabel(exercise, set, plan.unit)).join(', ')}</p>)}</div>)}</section>}
    {before.length > 0 && <div className="plans-list">{before.map(item => <PlanRow key={item.id} title={t('Past coaching')} sub={endedOn(item)} onClick={() => nav(`/coaching/${item.id}`)} />)}</div>}
  </div>
}

// Also where the client shares a number with the trainer, and where coaching ends.
function WhatTheySee({ first, close, onEnded }) {
  // It can change, or end, while this is open.
  const workspace = useCoachingStore(store => coachingOf(store, first.relationship.id)) || first
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), { relationship, personalSummary } = workspace, active = relationship.status === 'active'
  const end = async () => {
    setBusy(true); setProblem('')
    try {
      await coachingMutation('/relationships/end', { relationshipId: relationship.id, expectedVersion: relationship.version })
      await useCoachingStore.getState().refreshOwnCoaching().catch(() => {})
      close(); onEnded()
    } catch (error) { setProblem(error.status ? error.message : loadProblem(error)); setBusy(false) }
  }
  return <div className="my-coaching">
    <Head title={t('What your trainer can see')} close={close} />
    {active ? <>
      <p>{t('While coaching is active, your trainer can see your workout and weight history, the plans they gave you, the meals you mark, the details you fill in, your check-ins and fees.')}</p>
      <p className="muted small">{t('Your history has {0} workouts and {1} weigh-ins.', personalSummary?.workouts || 0, personalSummary?.weighIns || 0)}</p>
    </> : <p>{t('Coaching has ended, so your trainer can no longer see your records. They stay with you.')}</p>}
    <ContactClient workspace={workspace} mode="client" />
    {problem && <p className="coaching-error" role="alert">{t(problem)}</p>}
    {active && <Button variant="danger" loading={busy} onClick={() => confirmSheet({ title: t('End coaching?'), message: t('From that moment your trainer can see nothing. You keep your records.'), confirmText: t('End coaching'), danger: true, onConfirm: end })}>{t('End coaching')}</Button>}
  </div>
}
