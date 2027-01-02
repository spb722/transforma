import { useLocation, useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { fmtDate } from '../lib/format.js'
import { WorkoutRow, calendarSheet, workoutDetailSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, BackButton } from '../components/ui.jsx'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { hasActiveCoachPlan } from '../lib/coaching/schedule.js'
import { assignedOutbox, willSend } from '../lib/coaching/outbox.js'

export default function History() {
  const nav = useNavigate(), fromHome = useLocation().state?.back === '/home'
  const S = useStore(s => s.S)
  const userId = useStore(s => s.user?.id)
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState('')
  const coached = hasActiveCoachPlan(useCoachingStore(s => s.ownWorkspace))
  const pending = userId ? assignedOutbox.pending(userId) : []
  const refused = pending.filter(item => item.attention), waiting = pending.length - refused.length
  const titleOf = item => {
    const w = S.workouts.find(one => one.assignedSessionId === item.sessionId), day = w?.d || item.clientFinishedAt?.slice(0, 10)
    return [w?.name || t('From your trainer'), day && fmtDate(day, true)].filter(Boolean).join(' · ')
  }
  const retrySync = async () => {
    setSyncing(true); setSyncError('')
    try {
      await useCoachingStore.getState().syncAssignedResults()
      await useStore.getState().sync()
    } catch (error) { setSyncError(error.message || 'Reconnect and retry synchronization.') }
    finally { setSyncing(false) }
  }
  return <>
    <BackButton label={t(fromHome ? 'Home' : 'Stats')} onClick={() => nav(fromHome ? '/home' : '/stats')} />
    <div className="hdr">
      <div><h1>{t('History')}</h1><div className="sub">{t(S.workouts.length === 1 ? '{0} workout' : '{0} workouts', S.workouts.length)}</div></div>
      <button className="iconbtn" onClick={() => calendarSheet()} aria-label={t('Calendar')}><Icon name="calendar" /></button></div>
    {pending.length > 0 && <section className="card" role="status">
      {waiting > 0 && <>
        <strong>{t('Saved on this device, waiting to sync')}</strong>
        <p className="muted small">{waiting} {t('assigned result(s) are waiting for a server receipt.')}</p>
      </>}
      {refused.map(item => <div key={item.sessionId}>
        <strong>{titleOf(item)}</strong>
        <p className="small">{t('The server did not accept this workout, so your trainer does not have it. It is safe on this device.')}</p>
      </div>)}
      {syncError && <p role="alert" style={{ color: 'var(--red-text)' }}>{syncError}</p>}
      {pending.some(willSend) && <Button onClick={retrySync} disabled={syncing}>{syncing ? t('Syncing…') : t('Retry sync')}</Button>}
    </section>}
    {!coached && <Button icon="plus" style={{ marginBottom: 14 }} onClick={() => nav('/history/new')}>{t('Add past workout')}</Button>}
    {S.workouts.length ? <div className="list">{[...S.workouts].reverse().map(w => <WorkoutRow key={w.id} w={w} onClick={() => workoutDetailSheet(w)} />)}</div>
      : <div className="empty"><div className="ico"><Icon name="history" /></div>{t('No workouts yet.')}</div>}
  </>
}
