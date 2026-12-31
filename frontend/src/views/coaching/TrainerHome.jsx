import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import JoinAlerts from '../../components/coaching/JoinAlerts.jsx'
import Icon from '../../components/Icon.jsx'
import { lastPage } from '../../lib/nav.js'
import { Button, EmptyState, SkeletonRow } from '../../components/ui.jsx'
import { attentionReasons, sortClients } from '../../lib/coaching/attention.js'
import { dateInZone } from '../../lib/coaching/dates.js'
import { loadProblem, niceDay, niceTime, zoneNote } from '../../lib/coaching/words.js'
import './trainer-today.css'

const feeLabel = totals => totals?.length ? totals.map(item => new Intl.NumberFormat(undefined, { style: 'currency', currency: item.currency }).format(item.amountMinor / 10 ** item.exponent)).join(' · ') : 'None'
const trainingToday = item => item.today && !['day_off', 'no_workout'].includes(item.today.state)
const needsAttention = item => attentionReasons(item).length > 0
const awaitingCheckIn = item => item.checkInMissing
const matches = { all: () => true, attention: needsAttention, training: trainingToday, checkin: awaitingCheckIn }
const emptyTitle = { attention: 'Nothing needs attention', training: 'No workouts today', checkin: 'Everyone has checked in' }
// Nothing for a client on an older server.
const mealsLine = meals => meals === undefined ? '' : meals ? `Meals today: ${meals.marked} of ${meals.planned} marked` : 'No diet yet'
const dayText = ({ today, meals }, urgent) => meals?.kind === 'rest' && (!today || today.state === 'no_workout') ? 'Rest day'
  : today?.workoutName ? `${today.workoutName} · ${today.label.toLowerCase()}${urgent && today.state === 'scheduled' ? ' today' : ''}`
    : today?.state === 'day_off' ? 'Day off' : today?.reason === 'planned_rest_day' ? 'Planned rest day' : today?.reason === 'no_plan' ? 'No assigned plan' : 'No workout scheduled'
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone
// When it was started and finished, and the date only beside that or where it is another day than here.
const timesOf = today => {
  const clock = (word, instant) => instant && `${word} ${niceTime(instant, today.timeZone).split(', ').at(-1)}`, times = today ? [clock('Started', today.startedAt), clock('Finished', today.finishedAt)].filter(Boolean) : []
  return today && (times.length || today.date !== dateInZone(new Date(), HERE)) ? [niceDay(today.date), ...times].join(' · ') + zoneNote(today.timeZone) : ''
}
const GROUPS = ['Needs attention', 'Training today', 'Everyone else']
const groupOf = item => GROUPS[needsAttention(item) ? 0 : trainingToday(item) ? 1 : 2]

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
      if (current()) setOverviewState(previous => ({ ...previous, profileError: loadProblem(error), data: [401, 403, 404].includes(error.status) ? null : previous.data }))
    })
    const refresh = async () => {
      const request = ++sequence
      setOverviewState(previous => ({ ...previous, loading: true }))
      try {
        const data = await loadTrainerOverview()
        if (current() && request === sequence) setOverviewState(previous => ({ ...previous, data: data || previous.data, loading: false, error: '' }))
      } catch (error) {
        if (current() && request === sequence) setOverviewState(previous => ({
          ...previous, loading: false, error: loadProblem(error),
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
  // Only the whole list has headings, and without anybody who trains or needs something there is nothing to tell apart.
  const groups = filter === 'all' && clients.some(item => groupOf(item) !== GROUPS[2])
    ? GROUPS.map(heading => ({ heading, items: clients.filter(item => groupOf(item) === heading) })).filter(group => group.items.length) : [{ items: clients }]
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
  return <CoachingShell mode="trainer" title="Clients" eyebrow="Trainer Studio" action={<Button variant="primary" icon="plus" onClick={() => nav(needsSetup ? '/studio/settings?next=invite' : '/studio/invitations')}>{needsSetup ? 'Set up and invite' : 'Invite client'}</Button>}>
    {error && <div className="coaching-error" role="alert"><p>{error}</p>{overview && <p>Showing the last loaded overview. It may be out of date.</p>}<div className="coaching-actions"><Button disabled={state.loading} onClick={() => setRetry(value => value + 1)}>Try again</Button></div></div>}
    {needsSetup && <div className="coaching-banner"><div><strong>Complete your studio profile</strong><p>Set your business name, time zone and optional WhatsApp number before inviting clients.</p></div></div>}
    {/* Without a client there is nothing to search. */}
    {overview && !allClients.length ? !needsSetup && <EmptyState icon="person" title="No clients yet" description="Invite a client. Whoever accepts appears here." /> : <>
      <div className="trainer-today-tools">
        <label className="coaching-search"><Icon name="magnifier" /><input aria-label="Search clients" value={search} onChange={e => keep({ search: e.target.value })} placeholder="Search clients" /></label>
        <div className="trainer-today-filters" role="group" aria-label="Filter clients">{filters.map(option => <button key={option.id} type="button" aria-pressed={filter === option.id} onClick={() => keep({ filter: option.id })}>{option.label}<span>{overview ? option.count : '—'}</span></button>)}</div>
      </div>
      {!overview ? (
        state?.loading ? <div className="coaching-client-list" role="status" aria-label="Loading clients"><SkeletonRow /><SkeletonRow /><SkeletonRow /></div> : <p>Client data is unavailable.</p>
      ) : clients.length === 0 ? (
        <EmptyState icon="person" title={search ? 'No matching clients' : emptyTitle[filter]} description={search ? 'Try a different name or filter.' : filter === 'training' ? 'Choose All clients to assign a workout or view a rest day.' : filter === 'checkin' ? 'This week’s check-ins are all in.' : 'You’re up to date with your clients.'} />
      ) : <div ref={list}>
        {groups.map(({ heading, items }) => <Fragment key={heading}>{heading && <h2 className="trainer-today-group">{heading}</h2>}<div className="coaching-client-list">{items.map(item => {
          const reasons = attentionReasons(item), times = timesOf(item.today)
          return <button className="trainer-today-row" key={item.relationship.id} data-id={item.relationship.id} onClick={e => { keep({ opened: { id: item.relationship.id, top: e.currentTarget.offsetTop, y: window.scrollY } }); nav(`/studio/clients/${item.relationship.id}`) }} aria-label={`Open ${item.client.name}’s day: ${[dayText(item), mealsLine(item.meals), ...reasons].filter(Boolean).join(', ')}`}>
            <span className="coaching-avatar" aria-hidden="true">{item.client.name.slice(0, 1).toUpperCase()}</span>
            <span className="trainer-today-client">
              <strong>{item.client.name}</strong>
              {reasons.length > 0 && <span className="trainer-today-reasons">{reasons.map(reason => <span key={reason}><Icon name="warning" />{reason}</span>)}</span>}
              <span className="trainer-today-workout">{dayText(item, reasons.length > 0)}</span>
              {times && <small>{times}</small>}
              <small>{[mealsLine(item.meals), `${item.weekly.completed} of ${item.weekly.scheduled} this week`].filter(Boolean).join(' · ')}</small>
            </span>
            <Icon name="chevronRight" />
          </button>
        })}</div></Fragment>)}
      </div>}
      {overview && <section className="coaching-panel trainer-today-fees"><h2>Outstanding fees</h2><p>{feeLabel(overview.feeTotals)}</p></section>}
    </>}
    {bootstrap?.trainerProfile && <JoinAlerts />}
  </CoachingShell>
}
