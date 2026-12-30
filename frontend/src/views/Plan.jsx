import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { DAYN, isoOf, todayISO, uid, exCount } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { useSyncBadge } from '../lib/sync-badge.js'
import { dayAssignSheet, planToolsSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, StatusBadge, EmptyState, ScreenHeader } from '../components/ui.jsx'
import { glyphOf, DEFAULT_GLYPH } from '../lib/glyphs.js'
import { coachAvailable } from '../lib/coach.js'
import { DEMO } from '../lib/demo.js'
import { MOBILE } from '../lib/mobile.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { hasActiveCoachPlan, ownAssignmentSchedule } from '../lib/coaching/schedule.js'
import { movedByTrainer } from '../lib/coaching/swap.js'
import { useSeen } from '../lib/coaching/use-seen.js'
import { zoneNote } from '../lib/coaching/words.js'
import { programRoutineId, programState } from '../lib/ready-plans.js'
import { weekLine } from '../components/HomeProgram.jsx'
import { PlanRow } from './ReadyPlans.jsx'
import { assignedTargetLabel } from '../lib/coaching/logger.js'

export default function Plan() {
  const syncLabel = useSyncBadge()
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const config = useStore(s => s.config)
  const update = useStore(s => s.update)
  const coachOn = coachAvailable(config, user, { demo: DEMO, mobile: MOBILE })
  const ownWorkspace = useCoachingStore(s => s.ownWorkspace)
  const assigned = ownAssignmentSchedule(ownWorkspace)
  const coachPlanActive = hasActiveCoachPlan(ownWorkspace)

  const program = coachPlanActive ? null : programState(S, todayISO())
  // This week's date of a day (0 is Sunday). With a ready-made plan the days take turns, so the week in the data is not always this one.
  const dateOf = d => { const date = new Date(); date.setDate(date.getDate() - (date.getDay() + 6) % 7 + (d + 6) % 7); return isoOf(date) }

  const addRoutine = () => {
    const r = { id: uid(), name: t('New routine'), emoji: DEFAULT_GLYPH, ex: [] }
    update(s => { s.routines.push(r) })
    nav('/plan/r/' + r.id)
  }

  return <div className="narrow">
    <ScreenHeader
      title={t('Plan')}
      subtitle={coachPlanActive ? t('Your coach-assigned schedule') : t('Your weekly routine')}
      syncLabel={syncLabel}
      action={!coachPlanActive && <div className="row" style={{ gap: 14 }}>
        {coachOn && <button className="iconbtn" style={{ width: 32, height: 32 }} onClick={() => nav('/coach')} aria-label={t('Coach')} title={t('Coach')}><Icon name="sparkles" /></button>}
        <button className="iconbtn" style={{ width: 32, height: 32 }} onClick={planToolsSheet} aria-label={t('Share your plan')} title={t('Share your plan')}><Icon name="upload" /></button>
      </div>}
    />
    {coachPlanActive ? <CoachAssignedPlan workspace={ownWorkspace} assigned={assigned} /> : <>
      <div style={{ marginTop: 18 }}>{program
        ? <PlanRow title={S.program.name} sub={program.state === 'soon' ? t('{0} weeks, {1} days a week', S.program.weeks, S.program.days) : program.state === 'done' ? t('Finished') : weekLine(program)} onClick={() => nav('/plans/mine')} />
        : <PlanRow title={t('Ready-made plans')} sub={t('Answer three short questions and get a plan that fits you.')} onClick={() => nav('/plans')} />}</div>
      <h4 className="eyebrow" style={{ margin: '22px 0 2px' }}>{t('Week schedule')}</h4>
      <div className="blocklist">
        {[1, 2, 3, 4, 5, 6, 0].map(d => {
          const planned = program ? programRoutineId(S, dateOf(d)) : undefined, ofPlan = program && Object.values(S.program.routines).includes(S.week[d])
          const r = S.routines.find(x => x.id === (planned === undefined ? S.week[d] : planned))
          return <button key={d} className="row between" style={{ width: '100%', textAlign: 'left', flexWrap: 'wrap' }} onClick={() => ofPlan ? nav('/plans/days') : dayAssignSheet(d)}>
            <div className="grow" style={{ fontSize: 15, fontWeight: 600, flexBasis: 'auto', minWidth: 'auto' }}>{t(DAYN[d])}</div>
            {r ? <span className="tag acc"><Icon name={glyphOf(r.emoji)} />{r.name}</span> : <span className="tag">{t('Rest')}</span>}
            <Icon name="chevronRight" className="chev" /></button>
        })}
      </div>

      <div className="row between" style={{ marginTop: 22, marginBottom: 2 }}>
        <h4 className="eyebrow">{t('Routines')}</h4>
        <Button size="sm" variant="tinted" icon="plus" onClick={addRoutine}>{t('New')}</Button>
      </div>
      {S.routines.length ? <div className="blocklist">{S.routines.map(r => <button key={r.id} className="row between" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/plan/r/' + r.id)}>
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
        <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
        <Icon name="chevronRight" className="chev" /></button>)}</div> : (
        <EmptyState
          className="bcell"
          icon="clipboard"
          title={t('No routines yet.')}
          description={t('Create one, or take a ready-made plan.')}
        />
      )}
    </>}
  </div>
}

function CoachAssignedPlan({ workspace, assigned }) {
  useSeen(workspace, 'plan')
  const plan = workspace.workout?.content || { name: 'One-time workouts', days: [] }
  return <>
    {/* Trainer-authored content carries the dedicated trainer-authority eyebrow
        colour, not the client's personal accent — the signal must read the same
        regardless of which of the 8 accent colors this client has chosen
        (FR-007, contracts/ui-component-contract.md §1). */}
    <div className="bcell" style={{ marginTop: 18 }}>
      <div className="row between" style={{ alignItems: 'flex-start', gap: 12 }}>
        <div>
          <div className="eyebrow eyebrow-trainer"><Icon name="personCircle" />{t('Coach-assigned plan')}</div>
          <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-.02em', marginTop: 2 }}>{plan.name}</div>
          <div style={{ fontSize: 13, color: 'var(--label-2)', marginTop: 4 }}>{t('Your trainer plans this. You can swap days.')}</div>
        </div>
      </div>
      {workspace.cachedAt && <p className="small dim" style={{ marginTop: 10 }}>{t('Last refreshed')}: {new Date(workspace.cachedAt).toLocaleString()}</p>}
    </div>

    <h4 className="eyebrow" style={{ margin: '22px 0 2px' }}>{t('Training plan')}</h4>
    {plan.days.map((day, i) => {
      // "All sets rest Xs" only if every timed/reps exercise in the day actually
      // agrees on X — a real plan's rest periods vary far more than the design's
      // single-example mockup, so a wrong specific number would be worse than
      // dropping it.
      const restValues = new Set(day.exercises.map(e => e.restSec).filter(v => v != null))
      const restNote = restValues.size === 1 ? t('All sets rest {0}s · targets are your trainer\'s.', [...restValues][0]) : t("Targets are your trainer's.")
      const nextDay = plan.days[i + 1]
      return <div key={day.id} style={{ marginBottom: 2 }}>
        <div className="row between" style={{ alignItems: 'baseline', marginTop: 20, paddingBottom: 8, borderBottom: '2px solid var(--label)' }}>
          <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-.01em' }}>{day.name}</div>
          <div className="eyebrow" style={{ fontSize: 11 }}>{(day.weekdays || []).map(coachWeekday).join(' · ')}</div>
        </div>
        <div className="blocklist" style={{ marginTop: 2 }}>{day.exercises.map(exercise => <div className="row between" key={exercise.entryId || exercise.id}>
          <div className="grow" style={{ fontSize: 15, fontWeight: 600 }}>
            {exercise.name}
            {exercise.notes && <div style={{ fontSize: 13, color: 'var(--label-2)', marginTop: 2, fontWeight: 400 }}>{exercise.notes}</div>}
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums', textAlign: 'right', flexShrink: 0 }}>
            {exercise.sets.map((set, index) => <div key={index}>{t('Set')} {index + 1}: {assignedTargetLabel(exercise, set, plan.unit)}</div>)}
            <div className="small dim">{exercise.restSec || 0}s {t('rest')}</div>
          </div>
        </div>)}</div>
        <div className="row between" style={{ gap: 12, fontSize: 12, color: 'var(--label-3)', marginTop: 6 }}>
          <span>{restNote}</span>
          {nextDay && <span style={{ whiteSpace: 'nowrap' }}>{t('{0} below ↓', nextDay.name)}</span>}
        </div>
      </div>
    })}

    <h4 className="eyebrow" style={{ margin: '22px 0 2px' }}>{t('Coach schedule')}</h4>
    {assigned.upcoming.length ? <div className="blocklist">{assigned.upcoming.slice(0, 12).map(item => {
      const label = item.state === 'started' ? t('In progress')
        : item.customized && movedByTrainer(item) ? t('Customized · Rescheduled')
          : item.customized ? t('Customized')
            : movedByTrainer(item) ? t('Rescheduled')
              : item.scheduledDate === assigned.relationshipDate ? t('Today') : t('Scheduled')
      const statusKey = item.state === 'started' ? 'in-progress'
        : item.customized ? 'customized'
          : movedByTrainer(item) ? 'rescheduled' : 'scheduled'
      return <div className="row between" key={item.id}>
        <div className="grow"><div className="tt">{item.prescription.dayName}</div><div className="ss">{fmtCoachDate(item.scheduledDate)}{zoneNote(workspace.relationship.timeZone) && ' · ' + workspace.relationship.timeZone}</div></div>
        <StatusBadge status={statusKey} label={label} />
      </div>
    })}</div> : <div className="bcell"><EmptyState icon="calendar" description={t('No upcoming workouts are scheduled.')} /></div>}
    {assigned.canceled.length > 0 && <>
      <h4 className="eyebrow" style={{ margin: '22px 0 2px' }}>{t('Days off')}</h4>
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
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
