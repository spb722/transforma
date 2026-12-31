import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import JoinAlerts from '../../components/coaching/JoinAlerts.jsx'
import Icon from '../../components/Icon.jsx'
import { lastPage } from '../../lib/nav.js'
import { Button, EmptyState, SkeletonRow } from '../../components/ui.jsx'
import { attentionReasons, sortClients } from '../../lib/coaching/attention.js'
import { niceDay, zoneNote } from '../../lib/coaching/words.js'
import './trainer-today.css'

const feeLabel = totals => totals?.length ? totals.map(item => new Intl.NumberFormat(undefined, { style: 'currency', currency: item.currency }).format(item.amountMinor / 10 ** item.exponent)).join(' · ') : 'None'
const trainingToday = item => item.today && !['day_off', 'no_workout'].includes(item.today.state)
const timeLabel = (value, timeZone) => new Date(value).toLocaleTimeString(undefined, { timeZone, hour: 'numeric', minute: '2-digit' })
const needsAttention = item => attentionReasons(item).length > 0
const awaitingCheckIn = item => item.checkInMissing
const matches = { all: () => true, attention: needsAttention, training: trainingToday, checkin: awaitingCheckIn }
const emptyTitle = { attention: 'Nothing needs attention', training: 'No workouts today', checkin: 'Everyone has checked in' }
const weekNote = item => item.checkInMissing ? ' · awaiting check-in' : item.checkIn?.needsReview ? '' : ' · check-in reviewed'
// Nothing for a client on an older server.
const mealsLine = meals => meals === undefined ? '' : meals ? `Meals today: ${meals.marked} of ${meals.planned} marked` : 'No diet yet'
const dayLabel = ({ today, meals }) => meals?.kind === 'rest' && (!today || today.state === 'no_workout') ? 'Rest day' : today?.label || 'No workout'
const emptyDayLabel = today => today?.reason === 'planned_rest_day' ? 'Planned rest day' : today?.reason === 'no_plan' ? 'No assigned plan' : 'No workout scheduled'

export default function TrainerHome() {
  const nav = useNavigate()
  const { userId, bootstrap, trainerOverview, trainerList, loadBootstrap, loadTrainerOverview, startRevalidation, stopRevalidation } = useCoachingStore()
  // Kept for this place in the browser's history, so the way back finds it and a new visit starts empty.
  // In memory only: names have no place in the address.
  const { key } = useLocation()
  const { search, filter, opened } = trainerList?.key === key ? trainerList : { search: '', filter: 'all' }
  const keep = next => useCoachingStore.setState({ trainerList: { key, search, filter, ...next } })
  const [retry, setRetry] = useState(0)
  const [overviewState, setOverviewState] = useState(() => ({ userId, data: trainerOverview, loading: true, error: '', profileError: '' }))
  useEffect(() => {
    let active = true
    let sequence = 0
    const current = () => active && useCoachingStore.getState().userId === userId
    setOverviewState(previous => ({ userId, data: previous.userId === userId ? previous.data : null, loading: true, error: '', profileError: '' }))
    loadBootstrap().catch(error => {
      if (current()) setOverviewState(previous => ({ ...previous, profileError: error.message, data: [401, 403, 404].includes(error.status) ? null : previous.data }))
    })
    const refresh = async () => {
      const request = ++sequence
      setOverviewState(previous => ({ ...previous, loading: true }))
      try {
        const data = await loadTrainerOverview()
        if (current() && request === sequence) setOverviewState(previous => ({ ...previous, data: data || previous.data, loading: false, error: '' }))
      } catch (error) {
        if (current() && request === sequence) setOverviewState(previous => ({
          ...previous, loading: false, error: error.message,
          // Keep the last successful view through a connection failure only.
          data: [401, 403, 404].includes(error.status) ? null : previous.data
        }))
      }
    }
    refresh()
    startRevalidation(refresh)
    return () => { active = false; stopRevalidation() }
  }, [userId, retry, loadBootstrap, loadTrainerOverview, startRevalidation, stopRevalidation])
  const state = overviewState.userId === userId ? overviewState : null
  const overview = state?.data
  const error = state?.error || state?.profileError
  const allClients = overview?.items || []
  const clients = useMemo(() => sortClients((overview?.items || []).filter(item => item.client.name.toLowerCase().includes(search.trim().toLowerCase()) && matches[filter](item))), [overview, search, filter])
  // Back from a client: their row is where it was on the screen, also when the list has another order by now, and lights up.
  const list = useRef(null), placed = useRef(null)
  const place = () => {
    const row = list.current?.querySelector(`[data-id="${opened.id}"]`)
    window.scrollTo(0, opened.y + (row ? row.offsetTop - opened.top : 0))
    placed.current = window.scrollY
    return row
  }
  useEffect(() => {
    if (!opened || !overview || placed.current !== null) return
    // After the shell has put the new page at its top.
    const frame = requestAnimationFrame(() => place()?.animate([{ backgroundColor: 'color-mix(in srgb, var(--trainer-text) 24%, var(--surface))' }, {}], { duration: 1100, easing: 'ease-in' }))
    return () => cancelAnimationFrame(frame)
  }, [overview])
  useLayoutEffect(() => {
    if (!opened || placed.current === null || state?.loading) return
    if (window.scrollY === placed.current) place()           // not when they have scrolled on meanwhile
    keep()
  }, [state?.loading])
  // What is tapped before anybody can have seen the list was meant for the client's page before it, like a second tap on its arrow.
  const [before] = useState(lastPage)
  useEffect(() => {
    if (!before?.startsWith('/studio/clients/')) return
    const shown = performance.now(), early = event => { if (event.timeStamp - shown < 400) { event.stopPropagation(); event.preventDefault() } }
    const stop = () => window.removeEventListener('click', early, true)
    window.addEventListener('click', early, true)
    setTimeout(stop, 1000)                                    // whatever time a click says it has
    return stop
  }, [])
  const count = id => allClients.filter(matches[id]).length
  const filters = [
    { id: 'all', label: 'All clients', count: count('all') },
    { id: 'attention', label: 'Needs attention', count: count('attention') },
    { id: 'training', label: 'Training today', count: count('training') },
    { id: 'checkin', label: 'Awaiting check-in', count: count('checkin') }
  ]
  // Invitations need a studio profile, so without one the button goes there first and comes back.
  const needsSetup = bootstrap && !bootstrap.trainerProfile
  return <CoachingShell mode="trainer" title="Client overview" eyebrow="Trainer Studio" action={<Button variant="primary" icon="plus" onClick={() => nav(needsSetup ? '/studio/settings?next=invite' : '/studio/invitations')}>{needsSetup ? 'Set up and invite' : 'Invite client'}</Button>}>
    {error && <div className="coaching-error" role="alert"><p>{error}</p>{overview && <p>Showing the last loaded overview. It may be out of date.</p>}<div className="coaching-actions"><Button disabled={state.loading} onClick={() => setRetry(value => value + 1)}>Try again</Button></div></div>}
    {needsSetup && <div className="coaching-banner"><div><strong>Complete your studio profile</strong><p>Set your business name, time zone and optional WhatsApp number before inviting clients.</p></div></div>}
    {bootstrap?.trainerProfile && <JoinAlerts />}
    <div className="coaching-stat-grid">
      <article><span>Active clients</span><strong>{overview?.items?.length ?? '—'}</strong></article>
      <article><span>Training today</span><strong>{overview ? count('training') : '—'}</strong></article>
      <article><span>Needs attention</span><strong>{overview ? count('attention') : '—'}</strong></article>
    </div>
    <section className="coaching-panel">
      <div className="coaching-panel-head"><div><h2>Today</h2><p>Each client’s day uses their coaching time zone. Open a client to view or assign a workout.</p></div><label className="coaching-search"><Icon name="magnifier" /><input aria-label="Search clients" value={search} onChange={e => keep({ search: e.target.value })} placeholder="Search clients" /></label></div>
      <div className="trainer-today-filters" role="group" aria-label="Filter clients">{filters.map(option => <button key={option.id} type="button" aria-pressed={filter === option.id} onClick={() => keep({ filter: option.id })}>{option.label}<span>{overview ? option.count : '—'}</span></button>)}</div>
      {!overview ? (
        state?.loading ? <div className="coaching-client-list" role="status" aria-label="Loading clients"><SkeletonRow /><SkeletonRow /><SkeletonRow /></div> : <p>Client data is unavailable.</p>
      ) : clients.length === 0 ? (
        <EmptyState icon="person" title={!allClients.length ? 'No clients yet' : search ? 'No matching clients' : emptyTitle[filter]} description={!allClients.length ? 'Create a secure invitation when you are ready.' : search ? 'Try a different name or filter.' : filter === 'training' ? 'Choose All clients to assign a workout or view a rest day.' : filter === 'checkin' ? 'This week’s check-ins are all in.' : 'You’re up to date with your clients.'} />
      ) : <div ref={list} className="coaching-client-list">
        {clients.map((item, i) => {
          const reasons = attentionReasons(item), before = i ? needsAttention(clients[i - 1]) : null
          // Those who need something come first; without anybody like that there is nothing to tell apart.
          const heading = filter !== 'all' ? '' : reasons.length ? before === null && 'Needs attention' : before && 'Everyone else'
          return <Fragment key={item.relationship.id}>{heading && <h3 className="trainer-today-group">{heading}</h3>}<button className="trainer-today-row" data-id={item.relationship.id} onClick={e => { keep({ opened: { id: item.relationship.id, top: e.currentTarget.offsetTop, y: window.scrollY } }); nav(`/studio/clients/${item.relationship.id}`) }} aria-label={`Open ${item.client.name}’s day: ${[dayLabel(item), mealsLine(item.meals), ...reasons].filter(Boolean).join(', ')}`}>
            <span className="coaching-avatar" aria-hidden="true">{item.client.name.slice(0, 1).toUpperCase()}</span>
            <span className="trainer-today-client">
              <span className="trainer-today-heading"><strong>{item.client.name}</strong><span className={`trainer-today-status trainer-today-status-${item.today?.state || 'no_workout'}`}>{dayLabel(item)}</span></span>
              {reasons.length > 0 && <span className="trainer-today-reasons">{reasons.map(reason => <span key={reason}>{reason}</span>)}</span>}
              <span className="trainer-today-workout">{item.today?.workoutName || emptyDayLabel(item.today)}</span>
              {mealsLine(item.meals) && <span className="trainer-today-meals">{mealsLine(item.meals)}</span>}
              {item.today && <small>{niceDay(item.today.date)}{item.today.startedAt ? ` · Started ${timeLabel(item.today.startedAt, item.today.timeZone)}` : ''}{item.today.finishedAt ? ` · Finished ${timeLabel(item.today.finishedAt, item.today.timeZone)}` : ''}{zoneNote(item.today.timeZone)}</small>}
              <small>{item.weekly.completed} of {item.weekly.scheduled} this week{weekNote(item)}</small>
            </span>
            <Icon name="chevronRight" />
          </button></Fragment>
        })}
      </div>}
    </section>
    <section className="coaching-panel"><h2>Outstanding fees</h2><p>{overview ? feeLabel(overview.feeTotals) : state?.loading ? 'Loading fees…' : 'Fees unavailable.'}</p></section>
  </CoachingShell>
}
