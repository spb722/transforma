import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { doneOn, effectiveRoutine, effectiveRoutineId, nextPlanned, streakWeeks, lastBW, setsDone, setsSaid, setsDoneActive } from '../lib/history.js'
import { exCount, fmtNum, fmtDate, fmtWeek, todayISO, isoOf, weekKey, DAYS } from '../lib/format.js'
import { t, dateLocale } from '../lib/i18n.js'
import { bwSheet, goalSheet, dayOverrideSheet, calendarSheet, startFlow, bwDeltaColor, workoutDetailSheet } from '../sheets.jsx'
import LineChart from '../components/LineChart.jsx'
import Icon from '../components/Icon.jsx'
import { Button, ScreenHeader } from '../components/ui.jsx'
import { coachAvailable, hasConsent } from '../lib/coach.js'
import { useCoachStatus } from '../lib/coach-api.js'
import { DEMO } from '../lib/demo.js'
import { MOBILE } from '../lib/mobile.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { LATE_DAYS, canCatchUp, hasActiveCoachPlan, occurrenceOnDate, ownAssignmentSchedule, shiftDay } from '../lib/coaching/schedule.js'
import { clientNews } from '../lib/coaching/news.js'
import { movedByTrainer } from '../lib/coaching/swap.js'
import { exercisesSheet, SwapButton, useSwaps } from '../components/coaching/SwapDays.jsx'
import { enablePush, pushPermission } from '../lib/push.js'
import { coachingDoor, doorUnknown } from '../lib/coaching/doors.js'
import DetailsCard from '../components/coaching/DetailsCard.jsx'
import MealCard from '../components/coaching/Meals.jsx'
import { useSyncBadge } from '../lib/sync-badge.js'
import { beginAssignedWorkout } from '../sheets.jsx'
import { useUI } from '../store/useUI.js'
import { usePlans } from '../lib/plans-file.js'
import { exercisesFor, programState } from '../lib/ready-plans.js'
import { firstWorkout, shownWeek } from '../lib/own-week.js'
import { daysToSwap } from '../lib/own-swap.js'
import { useToday } from '../lib/use-today.js'
import { openSwapDay } from '../components/SwapDay.jsx'
import { BeforeTrainersPlan, ChoosePlan, ProgramAhead, ProgramRow, todayOfPlan } from '../components/HomeProgram.jsx'
import { letterOf } from './ReadyPlans.jsx'
import Plate, { Ring } from '../components/Plate.jsx'

function shiftIso(value, amount) {
  const date = new Date(`${value}T12:00:00`)
  date.setDate(date.getDate() + amount)
  return isoOf(date)
}

// A job in flight or a proposal waiting is the only reason the Coach interrupts Home. When it
// has nothing to say it renders nothing at all — and it only polls while Home is on screen.
function CoachCard({ nav }) {
  const S = useStore(s => s.S)
  const config = useStore(s => s.config)
  const { job, pending } = useCoachStatus(hasConsent(S, config))
  if (!hasConsent(S, config) || (!job && !pending)) return null
  const ready = !!pending
  return <button className="bcell row between" style={{ width: '100%', textAlign: 'left', marginTop: 10 }} onClick={() => nav(ready ? '/coach/proposal' : '/coach')}>
      <div className="row" style={{ minWidth: 0 }}>
        <span className="lrow-i"><Icon name="sparkles" /></span>
        <div style={{ minWidth: 0 }}>
          <div className="ss">{t('Coach')}</div>
          <div className="tt" style={{ fontWeight: 600 }}>{ready
            ? (pending.kind === 'create'
              ? t('Your plan is ready')
              : t(pending.changes?.length === 1 ? '{0} suggestion for you' : '{0} suggestions for you', pending.changes?.length || 0))
            : t('Reading your training…')}</div>
        </div>
      </div>
      {ready ? <span className="tag acc">{t('Review')}</span> : <Icon name="chevronRight" className="chev" />}
  </button>
}

// Home = what to do now + a quick glance. Deep charts & history live in Stats.
export default function Home() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  useToday()
  const user = useStore(s => s.user)
  const config = useStore(s => s.config)
  const ownWorkspace = useCoachingStore(s => s.ownWorkspace)
  const bootstrap = useCoachingStore(s => s.bootstrap)
  const coaching = coachingDoor(ownWorkspace, bootstrap), unknown = useCoachingStore(doorUnknown)
  const syncLabel = useSyncBadge()
  const coachOn = coachAvailable(config, user, { demo: DEMO, mobile: MOBILE })
  const assigned = ownAssignmentSchedule(ownWorkspace)
  const coachPlanActive = hasActiveCoachPlan(ownWorkspace)
  const [selectedCoachDate, setSelectedCoachDate] = useState(null)
  const coachDate = selectedCoachDate || assigned.relationshipDate || todayISO()
  // A coach workout finished on this phone counts as done straight away, even before the
  // server's copy of the schedule catches up (or while the result is still waiting to sync).
  // The saved copy keeps its session id and date but not the occurrence id, so match on those too.
  const finishedHere = occurrence => occurrence && S.workouts.find(w => w.occurrenceId === occurrence.id || (w.assignedSessionId && w.d === occurrence.scheduledDate))
  const withLocalState = occurrence => occurrence && finishedHere(occurrence) && occurrence.state !== 'canceled' ? { ...occurrence, state: 'completed' } : occurrence
  const selectedOccurrence = coachPlanActive ? withLocalState(occurrenceOnDate(ownWorkspace, coachDate)) : null
  const selectedIsToday = coachDate === assigned.relationshipDate
  const selectedIsLate = canCatchUp(selectedOccurrence, assigned.relationshipDate)
  const swaps = useSwaps(coachPlanActive ? ownWorkspace : null), toToday = !selectedIsToday && swaps.toToday(selectedOccurrence)
  const news = clientNews(ownWorkspace, S.coachSeen)
  const starting = useUI(s => s.starting)
  const hasNews = news.plan || news.diet || news.reply
  // Asked only where it is useful, and only until the phone has an answer.
  const [canAlert, setCanAlert] = useState(() => pushPermission() === 'default')
  const turnOnAlerts = () => enablePush().then(() => useUI.getState().toast(t('Notifications on')), error => useUI.getState().toast(error.message)).finally(() => setCanAlert(pushPermission() === 'default'))

  // With a trainer, days change in the trainer's time zone. While that is another date than here, the header names the zone.
  const thisDay = coachPlanActive ? assigned.relationshipDate : todayISO(), today = new Date(`${thisDay}T12:00:00`)
  const routine = coachPlanActive ? null : effectiveRoutine(S, todayISO())
  // Today's planned workout is finished, or there was no plan and something was trained anyway.
  const doneToday = !coachPlanActive && !S.active ? doneOn(S, todayISO(), routine) : null
  const todayOvr = S.dayPlan[todayISO()] !== undefined
  // A ready-made plan waits while a trainer's plan is active.
  const program = coachPlanActive ? null : programState(S, todayISO()), planIds = program ? Object.values(S.program.routines) : []
  const first = program && firstWorkout(S, todayISO())
  usePlans(!coachPlanActive)                                     // so that a plan can be found, and its exercises swapped, without the internet as well
  const bare = !coachPlanActive && !program && !S.routines.length, nothingPlanned = bare && !S.active, waiting = nothingPlanned && coaching.active
  const aboutToday = !S.active && todayOfPlan(S, program)
  const bw = lastBW(S)
  const prevBW = S.bodyweight.length > 1 ? S.bodyweight[S.bodyweight.length - 2] : null
  const delta = bw && prevBW ? bw.w - prevBW.w : null

  // As in the app, a workout counts only when a set was done in it.
  const trained = S.workouts.filter(w => setsDone(w) > 0), doneDays = new Set(trained.map(w => w.d))
  // While a plan waits, the week opens on its first one. Prev and Next go on from there, until the first workout is due or on another day.
  const thisMonday = shiftDay(todayISO(), -((today.getDay() + 6) % 7))
  const opensOn = first && !trained.some(w => w.d >= thisMonday) ? (Date.parse(shownWeek(S, todayISO())) - Date.parse(thisMonday)) / 6048e5 : 0
  const [moved, setMoved] = useState({ first: first?.iso }), weekOffset = moved.offset ?? opensOn
  if (moved.first !== first?.iso) setMoved({ first: first?.iso })
  const setWeekOffset = change => setMoved(value => ({ first: first?.iso, offset: change(value.offset ?? opensOn) }))
  const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) + weekOffset * 7)
  const strip = [], planned = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday); d.setDate(monday.getDate() + i)
    const iso = isoOf(d)
    const eff = effectiveRoutineId(S, iso), ovr = S.dayPlan[iso] !== undefined
    const routineHere = eff && !coachPlanActive ? S.routines.find(r => r.id === eff) : null
    if (weekOffset === 0 && routineHere) planned.push(iso)
    const coachOccurrence = coachPlanActive ? withLocalState(occurrenceOnDate(ownWorkspace, iso)) : null
    // A trainer's workout can be finished without a set. That is not a done day.
    const here = finishedHere(coachOccurrence), empty = coachOccurrence?.state === 'completed' && (here ? !setsDone(here) : coachOccurrence.day?.state === 'zero')
    const done = coachPlanActive ? coachOccurrence?.state === 'completed' && !empty : doneDays.has(iso)
    const missed = coachOccurrence?.state === 'scheduled' && iso < thisDay
    const dot = done ? ' has-done' : missed ? ' missed' : (coachPlanActive ? ['scheduled', 'started'].includes(coachOccurrence?.state) : eff && iso >= todayISO()) ? ' has-plan' : ''
    // With a trainer, every day says the same kind of thing (its status), never a mix of
    // workout names and the client's old personal plan. A done day has its tick, a rest day says nothing.
    const label = coachPlanActive
      ? (!coachOccurrence ? ''
        : coachOccurrence.state === 'completed' ? empty ? t('{0} sets', 0) : ''
          : coachOccurrence.state === 'canceled' ? t('Off')
            : coachOccurrence.state === 'started' ? t('Started')
              : missed ? t('Missed') : t('Train'))
      : ovr && !eff && !done ? t('Off')
        : routineHere ? planIds.includes(eff) && planIds.length > 1 ? letterOf(planIds, eff) : routineHere.name.split(' ')[0]
          : ''
    strip.push(<button key={i} data-day={iso} className={'daycell' + (iso === thisDay ? ' today' : '') + (coachPlanActive && iso === coachDate ? ' selected' : '') + dot}
      aria-label={`${fmtDate(iso, true)}, ${!done && routineHere?.name || (done ? t('Done') : label || t('Rest'))}`} onClick={coachPlanActive ? () => setSelectedCoachDate(iso) : () => dayOverrideSheet(iso)}>
      <span className="lbl">{t(DAYS[d.getDay()])}</span><span className="num">{done ? <><Ring lit={1} size={48} /><Icon name="check" /></> : d.getDate()}</span><span className="daylabel">{label}</span></button>)
  }
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6)
  const wkLabel = weekOffset === 0 ? t('This week') : fmtWeek(isoOf(monday), isoOf(sunday))

  const wThisWeek = S.workouts.filter(w => weekKey(w.d) === weekKey(todayISO())).length
  // With a ready-made plan the week in the data is not always this week.
  const plannedPerWeek = program ? weekOffset === 0 ? planned.length : 0 : coachPlanActive
    ? new Set((ownWorkspace.workout?.content?.days || []).flatMap(day => day.weekdays || [])).size
    : Object.keys(S.week).filter(k => S.week[k]).length
  const bwPoints = S.bodyweight.slice(-30).map(b => ({ t: b.t || new Date(b.d).getTime(), y: b.w, d: b.d }))

  const moveWeek = amount => {
    setWeekOffset(value => value + amount)
    if (coachPlanActive) setSelectedCoachDate(value => shiftIso(value || thisDay, amount * 7))
  }

  // In coached mode the card follows the selected calendar date. Today's workout can start, and one missed in the last week.
  const onPrimary = async () => {
    if (S.active) { nav('/workout'); return }
    if (coachPlanActive && doneWorkout) { workoutDetailSheet(doneWorkout); return }
    if (toToday) { if (await swaps.send(toToday)) { setSelectedCoachDate(null); setWeekOffset(() => 0) } return }
    if (coachPlanActive) {
      if (selectedIsLate || (selectedIsToday && ['scheduled', 'started'].includes(selectedOccurrence?.state))) {
        try { await beginAssignedWorkout(selectedOccurrence) } catch (error) { useUI.getState().toast(error.message || 'Reconnect and try again') }
      } else if (selectedOccurrence) nav('/plan')
      return
    }
    if (doneToday) { workoutDetailSheet(doneToday); return }
    if (routine) startFlow(routine.id); else dayOverrideSheet(todayISO())
  }

  const coachTitle = selectedOccurrence?.state === 'canceled' ? t('Day off') : selectedOccurrence ? selectedOccurrence.prescription?.dayName || t('Workout') : t('Rest day')
  // Only notes the client needs; "given by your trainer" is already in the line above the title.
  // A finished workout reads "Done ✓", unless the server knows it was partial or had no sets.
  // (Not the server label in general: a workout finished here may still be "Scheduled" there.)
  const coachStateLabel = selectedOccurrence?.state === 'completed'
    ? (['partial', 'zero'].includes(selectedOccurrence.day?.state) && selectedOccurrence.day.label ? t(selectedOccurrence.day.label) : t('Done ✓'))
    : selectedOccurrence?.state !== 'scheduled' ? null
      : selectedOccurrence.customized && movedByTrainer(selectedOccurrence) ? t('Changed and moved by your trainer')
        : selectedOccurrence.customized ? t('Changed by your trainer')
          : movedByTrainer(selectedOccurrence) ? t('Moved by your trainer') : null
  const doneWorkout = selectedOccurrence?.state === 'completed' ? finishedHere(selectedOccurrence) : null
  // Nothing to do on the selected day: an ordinary card, which says what comes next.
  const coachRest = coachPlanActive && !S.active && (!selectedOccurrence || selectedOccurrence.state === 'canceled')
  const nextOccurrence = (coachRest || selectedOccurrence?.state === 'completed') && assigned.upcoming.find(row => row.state === 'scheduled' && row.scheduledDate > coachDate && !finishedHere(row))
  const nextOwn = !coachPlanActive && !S.active && (doneToday || !routine) ? nextPlanned(S) : null
  // A plan that waits says its first workout itself.
  const next = nextOccurrence ? [nextOccurrence.scheduledDate, nextOccurrence.prescription?.dayName || t('Workout')] : nextOwn && nextOwn.d !== first?.iso && [nextOwn.d, nextOwn.routine.name]
  // Where today's workout has gone says it already.
  const nextLine = next && !(selectedIsToday && next[0] === swaps.movedTo) && t('Next: {0}', `${fmtDate(next[0], true)} · ${next[1]}`)
  const exerciseCount = selectedOccurrence?.prescription?.exercises?.length || 0

  const primaryLabel = S.active ? t('Continue workout')
    : coachPlanActive && (selectedIsToday || selectedIsLate) && selectedOccurrence?.state === 'started' ? t('Continue workout')
      : selectedIsLate || toToday ? t('Do it today')
      : coachPlanActive && selectedIsToday && selectedOccurrence?.state === 'scheduled' ? t('Start workout')
        : coachPlanActive && doneWorkout ? t('See what you did')
          : coachPlanActive && selectedOccurrence ? t('See the full plan')
          : coachPlanActive ? null
            : doneToday ? t('See what you did') : routine ? t('Start workout') : null
  const working = toToday ? swaps.busy : !!starting && starting === selectedOccurrence?.id
  // While another workout is being opened, a button that would start or move one is off.
  const mustWait = !!starting && !working && (toToday || selectedIsLate || (selectedIsToday && ['scheduled', 'started'].includes(selectedOccurrence?.state)))
  // Only the button starts or continues a workout, so that a tap beside it does nothing. A finished day opens as a whole, and a rest day with nothing to swap.
  const canTrain = S.active || (routine && !doneToday), canSwap = !coachPlanActive && !doneToday && daysToSwap(S, todayISO()).length > 0, Card = canTrain || canSwap ? 'div' : 'button'
  // While another workout is open than the one of today, the card is about that one.
  const canSee = canTrain && routine && (!S.active || S.active.routineId === routine.id)
  // The plate beside today's workout: one part for every set, lit as far as they are done.
  const coachToDo = toToday || selectedIsLate || (selectedIsToday && ['scheduled', 'started'].includes(selectedOccurrence?.state))
  const setsToday = S.active ? S.active.entries.reduce((n, e) => n + e.sets.length, 0)
    : coachPlanActive ? coachToDo ? (selectedOccurrence?.prescription?.exercises || []).reduce((n, ex) => n + (ex.sets?.length || 0), 0) : 0
      : canTrain ? exercisesFor(S, routine, todayISO()).reduce((n, ex) => n + (+ex.sets || 0), 0) : 0
  const plate = setsToday > 0 && <Plate size={212} parts={setsToday} lit={S.active ? setsDoneActive(S.active) : 0} />
  const todayTitle = S.active ? S.active.name : coachPlanActive ? coachTitle : doneToday ? t('Done.') : routine ? routine.name : t('Rest day')
  const rescheduled = !coachPlanActive && !doneToday && todayOvr && routine && !planIds.includes(routine.id) && t('Rescheduled')
  const openSets = S.active && setsToday > 0 && t('{0} of {1} sets', setsDoneActive(S.active), setsToday)
  const seeable = !S.active && !!selectedOccurrence && selectedOccurrence.state !== 'completed'
  const coachMeta = S.active ? openSets
    : [coachStateLabel, selectedOccurrence?.state !== 'canceled' && exerciseCount ? exCount(exerciseCount) : null].filter(Boolean).join(' · ')

  // Until this trainer's own data is here, nobody knows whether there is a plan.
  const known = ownWorkspace?.relationship?.status === 'active' && ownWorkspace.relationship.id === coaching.relationshipId
  // What the trainer sent and asks for. It comes first while the trainer's plan is still to come.
  const fromTrainer = coaching.active && (
    <section className="home-coaching">
      <h2 className="sect-t">{t('From your trainer')}</h2>
      <DetailsCard workspace={ownWorkspace} main={waiting} />
      {waiting && known && ownWorkspace.detailsFilled !== false && <div className="bcell home-news"><strong>{t('Workout plan')}</strong><span className="muted" style={{ marginLeft: 'auto' }}>{t('No plan yet')}</span></div>}
      {news.plan && <button className="bcell home-news" onClick={() => nav('/plan')}><span className="tag from">{t('New')}</span><strong>{t('Workout plan')}</strong><Icon name="chevronRight" className="chev" /></button>}
      <div className="bgrid bgrid-3">
        {[['diet', 'list', 'Diet', news.diet && t('New')], ['check-in', 'checkCircle', 'Weekly check-in', news.reply && t('New reply')], ['fees', 'clipboard', 'Fees', news.fee && (news.fee === 'overdue' ? t('Overdue') : t('To pay'))]].map(([page, icon, label, note]) => (
          <button key={page} className="bcell" onClick={() => nav(`/coaching/${coaching.relationshipId}/${page}`)}><Icon name={icon} />{t(label)}{note && <span className={'tag ' + (page === 'fees' && news.fee === 'overdue' ? 'bad' : 'from')}>{note}</span>}</button>
        ))}
      </div>
      {hasNews && canAlert && user && <button className="home-alerts" onClick={turnOnAlerts}><Icon name="bell" />{t('Know at once when something new arrives.')}</button>}
    </section>
  )

  const day = today.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' }) + (thisDay === todayISO() ? '' : ` · ${ownWorkspace.relationship.timeZone.replaceAll('_', ' ')}`)
  return <div className="narrow home">
    <ScreenHeader
      above={user && [day, syncLabel].filter(Boolean).join(' · ')}
      title={user ? t('Hi {0}', user.name) : day}
      below={!user && syncLabel}
      action={<button className="iconbtn" onClick={() => nav('/settings')} aria-label={t('Settings')}><Icon name="gear" /></button>}
    />

    {user?.capabilities?.trainer && (
      <button className="bcell home-clients" onClick={() => nav('/studio')}>
        <span className="lrow-i"><Icon name="person" /></span>
        <span className="grow"><strong>{t('Your clients')}</strong><small>{t('See who needs help today')}</small></span>
        <Icon name="chevronRight" className="chev" />
      </button>
    )}

    <MealCard workspace={ownWorkspace} />

    {program && <ProgramAhead now={program} first={first} quiet={canTrain} />}
    {nothingPlanned && !waiting && !unknown && <ChoosePlan onEmpty={() => startFlow(null)} coach={coachOn && (() => nav(hasConsent(S, config) ? '/coach/intake' : '/coach'))}
      onTrainer={() => user ? nav('/coaching') : useUI.getState().toast(t('Open the link your trainer sent you.'))} />}
    {waiting && fromTrainer}

    {coachPlanActive ? (
      <div className={'trainer-block' + (coachRest ? ' rest' : '')}>
        {plate}
        <div className="eyebrow">{selectedIsToday ? selectedOccurrence ? t('Today · given by your trainer') : t('Today') : fmtDate(coachDate, true)}</div>
        <h2>{todayTitle}</h2>
        {coachMeta && <div className="meta">{coachMeta}</div>}
        {selectedIsLate && selectedOccurrence.state === 'scheduled' && <div className="meta">{t('Missed. You can still do it until {0}.', fmtDate(shiftDay(selectedOccurrence.scheduledDate, LATE_DAYS), true))}</div>}
        {selectedIsToday && swaps.line && <div className="meta">{swaps.line}</div>}
        {nextLine && <div className="meta">{nextLine}</div>}
        {toToday?.other && <div className="meta">{t('{0} moves to {1}', toToday.other.prescription?.dayName, fmtDate(coachDate, true))}</div>}
        {primaryLabel && (
          <button className="trainer-cta" disabled={mustWait} aria-busy={working || undefined} aria-disabled={working || undefined} onClick={onPrimary}>
            <span>{primaryLabel}</span>{(working || toToday) && <Icon name={working ? 'loading' : 'swap'} />}
          </button>
        )}
        {(seeable || (selectedIsToday && swaps.back)) && <div className="trainer-quiet">
          {seeable && <button type="button" onClick={() => exercisesSheet(selectedOccurrence)}>{t('See exercises')}</button>}
          {selectedIsToday && <SwapButton swaps={swaps} />}
        </div>}
      </div>
    ) : (S.active || routine || doneToday || (program ? program.state === 'on' && (!first || todayOvr) : !nothingPlanned)) && (
      <Card className={'now-card' + (Card === 'div' ? '' : ' tap')} onClick={Card === 'div' ? undefined : onPrimary}>
        {plate}
        <span className="eyebrow">{t('Today')}</span>
        <h2>{todayTitle}</h2>
        {(rescheduled || openSets || aboutToday) && <p>{[rescheduled, openSets || aboutToday].filter(Boolean).join(' · ')}</p>}
        {doneToday && <p>{doneToday.name} · {setsSaid(doneToday)}</p>}
        {nextLine && <p>{nextLine}</p>}
        {canTrain ? <Button variant="primary" onClick={onPrimary}>{primaryLabel}</Button>
          : primaryLabel ? <span className="today-more">{primaryLabel}<Icon name="chevronRight" /></span> : !canSwap && <Icon name="plus" className="chev" />}
        {(canSee || canSwap) && <div className="trainer-quiet">
          {canSee && <button type="button" onClick={() => nav('/plan/day/' + todayISO())}>{t('See exercises')}</button>}
          {canSwap && <button type="button" data-swap="" aria-label={[t('Swap day'), routine?.name, fmtDate(todayISO(), true)].filter(Boolean).join(', ')} onClick={() => openSwapDay(todayISO())}><Icon name="swap" /><span>{t('Swap day')}</span></button>}
        </div>}
      </Card>
    )}

    {!waiting && fromTrainer}

    {(!bare || trained.length > 0) && <section className="home-week">
      <div className="week-head">
        <button onClick={() => moveWeek(-1)} aria-label="Previous week"><Icon name="chevronLeft" /></button>
        <h2>{wkLabel}</h2>
        <button onClick={() => moveWeek(1)} aria-label="Next week"><Icon name="chevronRight" /></button>
        {weekOffset === 0 && (plannedPerWeek > 0 || wThisWeek > 0) && <span aria-label={`${wThisWeek}${plannedPerWeek ? ' / ' + Math.max(plannedPerWeek, wThisWeek) : ''} ${t('this week')}`}>{plannedPerWeek ? t('{0} of {1}', wThisWeek, Math.max(plannedPerWeek, wThisWeek)) : wThisWeek}</span>}
      </div>
      <div className="weekdays">{strip}</div>
    </section>}
    {(program?.state === 'on' || first) && <ProgramRow now={program} first={first} />}
    {(waiting || (nothingPlanned && unknown)) && <BeforeTrainersPlan onEmpty={() => startFlow(null)} />}

    {coachOn && !coachPlanActive && <CoachCard nav={nav} />}

    {trained.length > 0 && <div className="bgrid bgrid-2">
      <div className="bcell">
        <div className="eyebrow">{t('Week streak')}</div>
        <div className="big">{streakWeeks(S)}</div>
      </div>
      <button className="bcell" style={{ textAlign: 'left' }} onClick={() => calendarSheet()} aria-label={`${t('Workouts')}: ${S.workouts.length} ${t('total · view calendar')}`}>
        <div className="eyebrow">{t('Workouts')}<Icon name="calendar" style={{ marginLeft: 'auto' }} /></div>
        <div className="big">{S.workouts.length}</div>
      </button>
    </div>}

    {(bw || trained.length > 0 || program?.state === 'on' || coachPlanActive) && <div className="bcell">
      <div className="row between" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
        <h2 className="eyebrow">{t('Body weight')}</h2>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Button variant="secondary" size="sm" icon={S.targetW ? 'target' : null} aria-label={S.targetW ? `${t('Goal')} ${fmtNum(S.targetW)} ${S.unit}` : undefined} onClick={goalSheet}>{S.targetW ? fmtNum(S.targetW) : t('Goal')}</Button>
          <Button variant="secondary" size="sm" icon="plus" onClick={() => bwSheet()}>{t('Log')}</Button>
        </div>
      </div>
      {bw ? <>
        <div className="row" style={{ gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <div className="big">{fmtNum(bw.w)} <span className="unit">{S.unit}</span></div>
          {/* only when it actually moved — an unchanged weight used to read as "− 0" */}
          {!!delta && (
            <span className="small row" style={{ gap: 2, fontWeight: 500, color: bwDeltaColor(delta, bw.w) }}>
              <Icon name={delta > 0 ? 'arrowUp' : 'arrowDown'} style={{ fontSize: 12 }} />
              {fmtNum(Math.abs(delta))}
            </span>
          )}
          <span className="dim small" style={{ flex: '1 1 0', minWidth: 'min-content', textAlign: 'right' }}>{fmtDate(bw.d, true)}</span>
        </div>
        {S.targetW && (
          <div className="small row" style={{ color: 'var(--yellow-text)', marginTop: 4, gap: 5 }}>
            <Icon name="target" style={{ fontSize: 13 }} />
            <span>{t('Goal')} {fmtNum(S.targetW)} {S.unit} · {Math.abs(S.targetW - bw.w) < 0.05 ? t('reached!') : t(S.targetW > bw.w ? '{0} to gain' : '{0} to lose', fmtNum(Math.abs(S.targetW - bw.w)) + ' ' + S.unit)}</span>
          </div>
        )}
        <div className="chart" style={{ marginTop: 8 }}><LineChart points={bwPoints} h={130} unit={S.unit} goal={S.targetW} /></div>
      </> : <div className="muted" style={{ fontSize: 15, lineHeight: 1.4 }}>{t("No entries yet — log your weight to start the curve. It's also asked before a workout, once a week at most.")}</div>}
    </div>}
  </div>
}
