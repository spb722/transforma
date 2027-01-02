import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { DAYN, todayISO, uid, exCount, fmtDate, fmtWeek } from '../lib/format.js'
import { dateLocale, t } from '../lib/i18n.js'
import { useSyncBadge } from '../lib/sync-badge.js'
import { dayAssignSheet, planToolsSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, StatusBadge, EmptyState, ScreenHeader } from '../components/ui.jsx'
import { glyphOf } from '../lib/glyphs.js'
import { coachAvailable } from '../lib/coach.js'
import { DEMO } from '../lib/demo.js'
import { MOBILE } from '../lib/mobile.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { hasActiveCoachPlan, ownAssignmentSchedule, shiftDay } from '../lib/coaching/schedule.js'
import { movedByTrainer } from '../lib/coaching/swap.js'
import { useToday } from '../lib/use-today.js'
import { useSeen } from '../lib/coaching/use-seen.js'
import { zoneNote } from '../lib/coaching/words.js'
import { choicesFor, firstWorkout, shownWeek, weekRows } from '../lib/own-week.js'
import { exercisesFor, programState } from '../lib/ready-plans.js'
import { DayOf } from '../components/coaching/SwapDays.jsx'
import { openSwapDay } from '../components/SwapDay.jsx'
import { PlanRow } from './ReadyPlans.jsx'
import { assignedTargetLabel } from '../lib/coaching/logger.js'

export default function Plan() {
  const syncLabel = useSyncBadge()
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const config = useStore(s => s.config)
  const coachOn = coachAvailable(config, user, { demo: DEMO, mobile: MOBILE })
  const ownWorkspace = useCoachingStore(s => s.ownWorkspace)
  const assigned = ownAssignmentSchedule(ownWorkspace)
  const coachPlanActive = hasActiveCoachPlan(ownWorkspace)

  const program = coachPlanActive ? null : programState(S, todayISO())
  const own = choicesFor(S)                                     // without those of a ready-made plan
  // Nothing is stored before something is entered there.
  const addRoutine = () => nav('/plan/r/' + uid(), { state: { fresh: true } })

  return <div className="narrow">
    <ScreenHeader
      title={t('Plan')}
      below={[syncLabel, !coachPlanActive && t('Your weekly routine')].filter(Boolean).join(' · ')}
      action={!coachPlanActive && <div className="row" style={{ gap: 10 }}>
        {coachOn && <button className="iconbtn" onClick={() => nav('/coach')} aria-label={t('Coach')} title={t('Coach')}><Icon name="sparkles" /></button>}
        <button className="iconbtn" onClick={planToolsSheet} aria-label={t('Share your plan')} title={t('Share your plan')}><Icon name="upload" /></button>
      </div>}
    />
    {coachPlanActive ? <CoachAssignedPlan workspace={ownWorkspace} assigned={assigned} /> : <>
      {program
        ? <PlanRow title={S.program.name} sub={program.state === 'done' ? t('Finished') : [t('{0} weeks, {1} days a week', S.program.weeks, S.program.days), program.state === 'on' && program.phase?.name].filter(Boolean).join(' · ')} onClick={() => nav('/plans/mine')} />
        : <PlanRow title={t('Ready-made plans')} sub={t('Answer three short questions and get a plan that fits you.')} onClick={() => nav('/plans')} />}
      {program && program.state !== 'done' ? <PlanWeek S={S} /> : <>
        <h4 className="sect-t">{t('Week schedule')}</h4>
        <div className="blocklist">
          {weekRows(S).map(({ day: d, routine: r, ofPlan }) => <button key={d} className="row between" style={{ width: '100%', textAlign: 'left' }} onClick={() => ofPlan ? nav('/plans/mine') : dayAssignSheet(d)}>
            <div className="grow" style={{ fontSize: 15, fontWeight: 600, flex: '1 0 auto' }}>{t(DAYN[d])}</div>
            {r ? <span className="tag acc"><Icon name={glyphOf(r.emoji)} />{r.name}</span> : <span className="tag">{t('Rest')}</span>}
            <Icon name="chevronRight" className="chev" /></button>)}
        </div>
      </>}

      <div className="row between" style={{ flexWrap: 'wrap', gap: '0 12px' }}>
        <h4 className="sect-t">{t('My own workouts')}</h4>
        <Button size="sm" variant="ghost" icon="plus" style={{ marginLeft: -16 }} onClick={addRoutine}>{t('New')}</Button>
      </div>
      {own.length ? <div className="blocklist">{own.map(r => <button key={r.id} className="row between" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/plan/r/' + r.id)}>
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
        <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
        <Icon name="chevronRight" className="chev" /></button>)}</div> : program ? <p className="muted" style={{ fontSize: 15 }}>{t('Workouts you make yourself appear here.')}</p> : (
        <EmptyState
          className="bcell"
          icon="clipboard"
          title={t('No routines yet.')}
          description={t('Create one, or take a ready-made plan.')}
        />
      )}
      {program && <section className="plans-list" style={{ marginTop: 26 }}><PlanRow title={t('Ready-made plans')} onClick={() => nav('/plans')} /></section>}
    </>}
  </div>
}

// The week while a ready-made plan runs, or waits for its first day: one row per date.
function PlanWeek({ S }) {
  const nav = useNavigate(), today = useToday(), monday = shownWeek(S, today), sunday = shiftDay(monday, 6), { week, of } = programState(S, sunday, today)
  // The plan begins with its first workout, also when that was moved into the week after.
  const first = firstWorkout(S, today)?.iso
  return <>
    <h4 className="sect-t">{first > sunday ? t('This week') : t('Week {0} of {1}', first ? 1 : week, of)}<small>{fmtWeek(monday, sunday)}</small></h4>
    <div className="blocklist">
      {weekRows(S).map(({ day, routine, ofPlan }, i) => {
        const iso = shiftDay(monday, i), sub = [routine && exCount(exercisesFor(S, routine, iso).length), iso === today && t('Today')].filter(Boolean).join(' · ')
        return <button key={day} data-date={iso} className="swap-day" aria-label={[fmtDate(iso, true), routine ? routine.name : t('Rest'), sub].filter(Boolean).join(', ')}
          onClick={() => routine ? nav('/plan/day/' + iso) : openSwapDay(iso, { everyWeek: !ofPlan })}>
          <DayOf date={iso} /><span className={'swap-name' + (routine ? '' : ' muted')}>{routine ? routine.name : t('Rest')}{sub && <small>{sub}</small>}</span>
          <Icon name="chevronRight" className="chev" /></button>
      })}
      <button className="swap-day" onClick={() => nav('/plans/days')}>
        <span className="swap-date"><Icon name="calendar" /></span><span className="swap-name">{t('Change my training days')}</span><Icon name="chevronRight" className="chev" /></button>
    </div>
  </>
}

function CoachAssignedPlan({ workspace, assigned }) {
  useSeen(workspace, 'plan')
  const plan = workspace.workout?.content || { name: 'One-time workouts', days: [] }
  return <>
    <div className="bcell">
      <div className="eyebrow eyebrow-trainer"><Icon name="personCircle" />{t('From your trainer')}</div>
      <h2 className="headline" style={{ fontSize: 25 }}>{plan.name}</h2>
      <div className="muted" style={{ fontSize: 15, marginTop: 6 }}>{t('Your trainer plans this. You can swap days.')}</div>
      {workspace.cachedAt && <p className="small dim" style={{ marginTop: 10 }}>{t('Last loaded: {0}', new Date(workspace.cachedAt).toLocaleString(dateLocale()))}</p>}
    </div>

    {plan.days.map(day => {
      return <section key={day.id} aria-label={day.name}>
        <div className="row between" style={{ alignItems: 'baseline', flexWrap: 'wrap', gap: '0 12px' }}>
          <h4 className="sect-t">{day.name}</h4>
          <div className="muted" style={{ fontSize: 15 }}>{(day.weekdays || []).map(coachWeekday).join(' · ')}</div>
        </div>
        <div className="blocklist">{day.exercises.map(exercise => <div className="row between" key={exercise.entryId || exercise.id}>
          <div className="grow" style={{ fontSize: 16, fontWeight: 600 }}>
            <span className="capitalize">{exercise.name}</span>
            {exercise.notes && <div style={{ fontSize: 14, color: 'var(--label-2)', marginTop: 2, fontWeight: 400 }}>{exercise.notes}</div>}
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums', textAlign: 'right', flexShrink: 0 }}>
            {exercise.sets.map((set, index) => <div key={index}>{t('Set')} {index + 1}: {assignedTargetLabel(exercise, set, plan.unit)}</div>)}
            <div className="small dim">{exercise.restSec || 0}s {t('rest')}</div>
          </div>
        </div>)}</div>
      </section>
    })}

    <h4 className="sect-t">{t('Dates')}</h4>
    {assigned.upcoming.length ? <div className="blocklist">{assigned.upcoming.slice(0, 12).map(item => {
      const label = item.state === 'started' ? t('In progress')
        : item.customized && movedByTrainer(item) ? t('Changed and moved by your trainer')
          : item.customized ? t('Changed by your trainer')
            : movedByTrainer(item) ? t('Moved by your trainer')
              : item.scheduledDate === assigned.relationshipDate ? t('Today') : t('Scheduled')
      const statusKey = item.state === 'started' ? 'in-progress'
        : item.customized ? 'customized'
          : movedByTrainer(item) ? 'rescheduled' : 'scheduled'
      return <div className="row between" key={item.id}>
        <div className="grow"><div className="tt">{item.prescription.dayName}</div><div className="ss">{fmtCoachDate(item.scheduledDate)}{zoneNote(workspace.relationship.timeZone) && ' · ' + workspace.relationship.timeZone}</div></div>
        <StatusBadge status={statusKey} label={label} />
      </div>
    })}</div> : <div className="bcell"><EmptyState icon="calendar" description={t('Your trainer has not planned any dates yet.')} /></div>}
    {assigned.canceled.length > 0 && <>
      <h4 className="sect-t">{t('Day off')}</h4>
      <div className="blocklist">{assigned.canceled.slice(0, 12).map(item => <div className="row between" key={item.id}>
        <div className="grow"><div className="tt">{item.prescription.dayName}</div><div className="ss">{fmtCoachDate(item.scheduledDate)}{zoneNote(workspace.relationship.timeZone) && ' · ' + workspace.relationship.timeZone}</div></div>
        <StatusBadge status="day-off" label={t('Day off')} />
      </div>)}</div>
    </>}
  </>
}

function coachWeekday(value) {
  return t(DAYN[Number(value) % 7])
}

function fmtCoachDate(value) {
  return new Date(`${value}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
}
