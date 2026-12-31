import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exCount, fmtDate, todayISO } from '../lib/format.js'
import { dateLocale, t } from '../lib/i18n.js'
import { doneOn, effectiveRoutine } from '../lib/history.js'
import { loadPlans, usePlans } from '../lib/plans-file.js'
import { exercisesFor, startProgram, startToday } from '../lib/ready-plans.js'
import { PlanCard, PlanRow, daysOf } from '../views/ReadyPlans.jsx'
import Icon from './Icon.jsx'

// The parts of Home that belong to a ready-made plan. `now` is programState for today.
const toast = words => useUI.getState().toast(words)
const Bar = ({ now, lighter, done }) => <div className="plans-weeks" role="img" aria-label={done ? t('Finished') : t('Week {0} of {1}', now.week, now.of)}>
  {Array.from({ length: now.of }, (_, i) => <i key={i} className={[done || i + 1 < now.week ? 'past' : i + 1 === now.week && now.state === 'on' ? 'now' : '', lighter.includes(i + 1) ? 'light' : ''].join(' ')} />)}
</div>
const FirstDays = () => <p className="plans-warn">{t('In the first workouts you find your weights. Start light. After each set the app asks how many more you could do.')}</p>
// Not when somebody does the plan again: then the weights are known.
const findsWeights = S => {
  const ids = Object.values(S.program.routines)
  return S.routines.some(routine => ids.includes(routine.id) && routine.ex?.some(ex => ex.autoWeight)) && !S.workouts.some(w => ids.includes(w.routineId) && w.d < S.program.start)
}

// Nobody trains this person and nothing is planned: what do they want?
export function ChoosePlan({ coach, onEmpty, onTrainer }) {
  const nav = useNavigate()
  return <section className="home-plan" style={{ marginTop: 18 }}>
    <div className="trainer-block plans-best">
      <h2>{t('What will you train?')}</h2>
      <p className="plans-text">{t('Answer three short questions and get a plan that fits you.')}</p>
      <button className="trainer-cta" onClick={() => nav('/plans')}><span>{t('Find my plan')}</span><Icon name="arrowRight" /></button>
    </div>
    <PlanRow title={t('See all plans')} sub={t('From the first day to advanced')} onClick={() => nav('/plans/all')} />
    <PlanRow title={t('I have a trainer')} sub={t('Open the invitation link')} onClick={onTrainer} />
    <PlanRow title={t('Train without a plan')} sub={t('Choose exercises as you go')} onClick={onEmpty} />
    {coach && <PlanRow title={t('Let the Coach build it')} onClick={coach} />}
  </section>
}

// A client whose trainer has sent no plan yet: the plan comes from the trainer, so these two stay quiet.
export function BeforeTrainersPlan({ onEmpty }) {
  const nav = useNavigate()
  return <section className="home-plan" style={{ marginTop: 22 }}>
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
      update(s => startProgram(s, plan, { days: daysOf(s), start: today })); toast(t('Your plan starts again'))
    }, () => toast(t('Could not load the plans. Check your internet, then try again.')))
    const next = program.next.map(id => plans?.find(plan => plan.id === id)).filter(Boolean)
    return <section className="home-plan" style={{ marginTop: 18 }}>
      <div className="trainer-block plans-best">
        <div><h2>{t('You finished your plan')}</h2><p className="plans-text">{program.name}: {t(now.workouts > now.total ? '{0} weeks, {1} workouts.' : '{0} weeks, {1} of {2} workouts.', now.of, now.workouts, now.total)}</p></div>
        <Bar now={now} lighter={program.lighter} done />
      </div>
      {next.length > 0 && <><h2 className="home-plan-h">{t('What fits next')}</h2>{next.map(plan => <PlanCard key={plan.id} plan={plan} note={plan.short} />)}</>}
      <div style={{ height: 8 }} />
      <PlanRow title={t('Do this plan again')} sub={t('You go on with the weights you have now')} onClick={again} />
      <PlanRow title={t('Answer the questions again')} sub={t('If your level, place or days changed')} onClick={() => nav('/plans')} />
    </section>
  }
  if (!first) return null
  const trainedToday = S.workouts.some(w => w.d === today && Object.values(program.routines).includes(w.routineId))
  return <section className="home-plan" style={{ marginTop: 18 }}>
    <div className="trainer-block plans-best">
      <div><p className="plans-text row" style={{ gap: 6, fontWeight: 600 }}><Icon name="checkCircle" />{t('Your plan is ready')}</p>
        <h2>{program.name}</h2>
        <p className="plans-text">{t('Starts on {0}', new Date(`${first.iso}T12:00:00`).toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div>
      {now.state === 'soon' && !trainedToday && <div className={quiet ? 'trainer-quiet' : undefined}><button className={quiet ? undefined : 'trainer-cta'} onClick={() => { update(s => startToday(s, today)); toast(t('Your plan starts now')) }}><span>{t('Start today instead')}</span>{!quiet && <Icon name="arrowRight" />}</button></div>}
    </div>
  </section>
}

// What today's card adds for a workout of the plan: "6 exercises, about 45 minutes".
export function todayOfPlan(S, now) {
  const today = todayISO(), routine = effectiveRoutine(S, today)
  if (now?.state !== 'on' || !routine || !Object.values(S.program.routines).includes(routine.id) || doneOn(S, today, routine)) return null
  const count = exCount(exercisesFor(S, routine, today).length), { minutes } = S.program
  return minutes > 0 ? t('{0}, about {1} minutes', count, now.light ? Math.round(minutes * .6 / 5) * 5 : minutes) : count
}

// Under the seven days: what comes first, and then how far the plan is.
export function ProgramRow({ now, first }) {
  const nav = useNavigate(), S = useStore(s => s.S)
  if (first) {
    const { weeks, days, minutes } = S.program, count = first.routine && exCount(first.routine.ex.length)
    return <section className="home-plan" style={{ marginTop: 2 }}>
      {first.routine && <div className="plans-row"><span><b>{fmtDate(first.iso, true)} · {first.routine.name}</b><small>{minutes > 0 ? t('{0}, about {1} minutes', count, minutes) : count}</small></span></div>}
      <PlanRow title={t('Look at my plan')} sub={t('{0} weeks, {1} days a week', weeks, days)} onClick={() => nav('/plans/mine')} />
      {findsWeights(S) && <FirstDays />}
    </section>
  }
  return <section className="home-plan" style={{ marginTop: 2 }}>
    <PlanRow title={S.program.name} sub={weekLine(now)} onClick={() => nav('/plans/mine')} />
    <Bar now={now} lighter={S.program.lighter} />
    {now.light && <p className="plans-warn">{t('This is a lighter week, with about half the sets. Your body uses it to rest. Next week goes on as usual.')}</p>}
    {now.week === 1 && findsWeights(S) && <FirstDays />}
  </section>
}
export const weekLine = now => [t('Week {0} of {1}', now.week, now.of), now.phase?.name].filter(Boolean).join(' · ')
