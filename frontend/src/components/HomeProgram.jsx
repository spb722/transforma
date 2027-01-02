import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exCount, fmtDate, todayISO } from '../lib/format.js'
import { dateLocale, t } from '../lib/i18n.js'
import { doneOn, effectiveRoutine } from '../lib/history.js'
import { loadPlans, usePlans } from '../lib/plans-file.js'
import { exercisesFor, programState } from '../lib/ready-plans.js'
import { beginPlan, beginToday } from '../lib/own-week.js'
import { PlanCard, PlanRow, daysOf } from '../views/ReadyPlans.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'
import { Parts } from './Plate.jsx'

// The parts of Home that belong to a ready-made plan. `now` is programState for today.
const toast = words => useUI.getState().toast(words)
const Bar = ({ now, done }) => <div className="plan-bar" role="img" aria-label={done ? t('Finished') : t('Week {0} of {1}', now.week, now.of)}>
  <Parts parts={now.of} lit={done ? now.of : now.week - 1} now={now.state === 'on' ? now.week - 1 : undefined} />
</div>
export const FirstDays = () => <p className="plans-warn">{t('In the first workouts you find your weights. Start light. After each set the app asks how many more you could do.')}</p>
// Not when somebody does the plan again: then the weights are known.
export const findsWeights = S => {
  const ids = Object.values(S.program.routines)
  return S.routines.some(routine => ids.includes(routine.id) && routine.ex?.some(ex => ex.autoWeight)) && !S.workouts.some(w => ids.includes(w.routineId) && w.d < S.program.start)
}

// Nobody trains this person and nothing is planned: what do they want?
export function ChoosePlan({ coach, onEmpty, onTrainer }) {
  const nav = useNavigate()
  return <section className="home-plan">
    <div className="now-card">
      <h2>{t('What will you train?')}</h2>
      <p>{t('Answer three short questions and get a plan that fits you.')}</p>
      <Button variant="primary" onClick={() => nav('/plans')}>{t('Find my plan')}</Button>
    </div>
    <div className="plans-list">
      <PlanRow title={t('See all plans')} sub={t('From the first day to advanced')} onClick={() => nav('/plans/all')} />
      <PlanRow title={t('I have a trainer')} sub={t('Open the invitation link')} onClick={onTrainer} />
      <PlanRow title={t('Train without a plan')} sub={t('Choose exercises as you go')} onClick={onEmpty} />
      {coach && <PlanRow title={t('Let the Coach build it')} onClick={coach} />}
    </div>
  </section>
}

// A client whose trainer has sent no plan yet: the plan comes from the trainer, so these two stay quiet.
export function BeforeTrainersPlan({ onEmpty }) {
  const nav = useNavigate()
  return <section className="plans-list">
    <PlanRow title={t('Train without a plan')} sub={t('Choose exercises as you go')} onClick={onEmpty} />
    <PlanRow title={t('Ready-made plans')} sub={t('From the first day to advanced')} onClick={() => nav('/plans/all')} />
  </section>
}

// Above today's card: a plan whose `first` workout is still to come, or one that is over. `quiet`: today has a workout with the main button.
export function ProgramAhead({ now, first, quiet }) {
  const nav = useNavigate(), S = useStore(s => s.S), update = useStore(s => s.update), { program } = S, today = todayISO(), over = now.state === 'done', { plans } = usePlans(over)
  if (over) {
    const again = () => loadPlans().then(all => {
      const plan = all.find(one => one.id === program.id)
      if (!plan) return nav('/plans/all')
      update(s => beginPlan(s, plan, { days: daysOf(s), start: today })); toast(t('Your plan starts again'))
    }, () => toast(t('Could not load the plans. Check your internet, then try again.')))
    const next = program.next.map(id => plans?.find(plan => plan.id === id)).filter(Boolean)
    return <section className="home-plan">
      <div className="now-card">
        <h2>{t('You finished your plan')}</h2><p>{program.name}: {t(now.workouts > now.total ? '{0} weeks, {1} workouts.' : '{0} weeks, {1} of {2} workouts.', now.of, now.workouts, now.total)}</p>
        <Bar now={now} done />
      </div>
      {next.length > 0 && <><h2 className="home-plan-h">{t('What fits next')}</h2><div className="plans-list">{next.map(plan => <PlanCard key={plan.id} plan={plan} note={plan.short} />)}</div></>}
      <div className="plans-list">
        <PlanRow title={t('Do this plan again')} sub={t('You go on with the weights you have now')} onClick={again} />
        <PlanRow title={t('Answer the questions again')} sub={t('If your level, place or days changed')} onClick={() => nav('/plans')} />
      </div>
    </section>
  }
  if (!first) return null
  const trainedToday = S.workouts.some(w => w.d === today && Object.values(program.routines).includes(w.routineId))
  return <section className="now-card">
    <p className="eyebrow">{t('Your plan is ready')}</p>
    <h2>{program.name}</h2>
    <p>{t('Starts on {0}', new Date(`${first.iso}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
    {now.state === 'soon' && !trainedToday && <Button variant={quiet ? 'secondary' : 'primary'} onClick={() => { update(s => beginToday(s)); toast(t('Your plan starts now')) }}>{t('Start today instead')}</Button>}
  </section>
}

// A workout on a date: "6 exercises, about 45 minutes". How long it takes is known only of the plan's.
export function aboutWorkout(S, routine, iso) {
  const count = exCount(exercisesFor(S, routine, iso).length), now = programState(S, iso, todayISO())
  const minutes = now && Object.values(S.program.routines).includes(routine.id) ? S.program.minutes : 0
  return minutes > 0 ? t('{0}, about {1} minutes', count, now.light ? Math.round(minutes * .6 / 5) * 5 : minutes) : count
}
// What today's card adds for a workout of the plan.
export function todayOfPlan(S, now) {
  const today = todayISO(), routine = effectiveRoutine(S, today)
  if (now?.state !== 'on' || !routine || !Object.values(S.program.routines).includes(routine.id) || doneOn(S, today, routine)) return null
  return aboutWorkout(S, routine, today)
}

// Under the seven days: what comes first, and then how far the plan is.
export function ProgramRow({ now, first }) {
  const nav = useNavigate(), S = useStore(s => s.S)
  if (first) {
    const { weeks, days, minutes } = S.program, count = first.routine && exCount(first.routine.ex.length)
    return <section className="plans-list">
      {first.routine && <div className="plans-row"><span><b>{fmtDate(first.iso, true)} · {first.routine.name}</b><small>{minutes > 0 ? t('{0}, about {1} minutes', count, minutes) : count}</small></span></div>}
      <PlanRow title={t('Look at my plan')} sub={t('{0} weeks, {1} days a week', weeks, days)} onClick={() => nav('/plans/mine')} />
    </section>
  }
  return <>
    <button className="bcell home-program" onClick={() => nav('/plans/mine')}>
      <span className="row"><span className="grow"><b>{S.program.name}</b><small>{weekLine(now)}</small></span><Icon name="chevronRight" className="chev" /></span>
      <Bar now={now} />
    </button>
    {now.light && <p className="plans-warn">{t('This is a lighter week, with about half the sets. Your body uses it to rest. Next week goes on as usual.')}</p>}
  </>
}
export const weekLine = now => [t('Week {0} of {1}', now.week, now.of), now.phase?.name].filter(Boolean).join(' · ')
