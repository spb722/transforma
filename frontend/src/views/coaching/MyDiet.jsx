import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import ContactTrainer from '../../components/coaching/ContactTrainer.jsx'
import { Answers, clock, hours, kcal, Mark, MealTrouble, nameOf, number, useMyMeals, wordOf } from '../../components/coaching/Meals.jsx'
import { caloriesOf, markOf, soFar, textOf } from '../../lib/coaching/meals.js'
import { loadProblem } from '../../lib/coaching/words.js'
import { useOwnWorkspace } from '../../lib/coaching/use-own-workspace.js'
import { enablePush, pushPermission } from '../../lib/push.js'
import { keepFocus } from '../../lib/focus.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { Button } from '../../components/ui.jsx'
import { useSeen } from '../../lib/coaching/use-seen.js'
import { dateLocale, t } from '../../lib/i18n.js'

const NUTRIENTS = [['calories', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g'], ['fibre', 'Fibre', 'g']]
const when = instant => new Date(instant).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', ...hours() })

export default function MyDiet() {
  const { relationshipId } = useParams(), nav = useNavigate(), [params, setParams] = useSearchParams()
  const { workspace, error, load } = useOwnWorkspace(relationshipId), my = useMyMeals(workspace)
  const diet = workspace?.diet, day = my?.on(params.get('day') === 'yesterday' ? my.yesterday : my.today)
  const targets = day?.kind === 'rest' && diet.content.rest?.targets || diet?.content.targets
  // Not only on the pages where meals are marked: with this answer nobody shows calories to the client.
  const showCalories = workspace?.meals?.showCalories !== false
  useSeen(workspace, 'diet')

  return <CoachingShell mode="client" title={t('My diet')} eyebrow={t('Coaching')} action={<Button icon="chevronLeft" onClick={() => nav(`/coaching/${relationshipId}`)}>{t('Back')}</Button>}>
    {error && <div className="coaching-error" role="alert"><p>{t(loadProblem(error))}</p>{workspace && <p>{t('Showing the diet saved on this device. It may be out of date.')}</p>}<div className="coaching-actions"><Button onClick={load}>{t('Try again')}</Button></div></div>}
    {!workspace ? !error && <section className="coaching-panel"><p role="status">{t('Loading…')}</p></section>
      : !diet ? <section className="coaching-panel coaching-empty"><h2>{t('No diet yet')}</h2><p>{t('Contact your trainer if you expected one.')}</p><ContactTrainer number={workspace.trainer?.whatsAppNumber} /></section>
        : <>
          {my && <Day {...{ my, day }} onDay={name => setParams(name ? { day: name } : {}, { replace: true })} />}
          <section className="coaching-panel"><h2>{targets ? t('Daily targets') : diet.content.name}</h2><p>{t('Updated {0}', when(diet.publishedAt))}</p>{diet.content.notes && <p>{diet.content.notes}</p>}
            {targets && <><dl className="diet-targets">{NUTRIENTS.filter(([key]) => targets[key] > 0 && (showCalories || key !== 'calories')).map(([key, label, unit]) =>
              <div key={key}><dt>{t(label)}</dt><dd>{number(targets[key])} {unit}</dd></div>)}</dl><p>{t('These numbers are estimates. Home cooking differs.')}</p></>}</section>
          {!my && diet.content.meals.map(meal => <section className="coaching-panel" key={meal.id}><Food {...{ meal, showCalories }} /></section>)}
        </>}
  </CoachingShell>
}

function Food({ meal, showCalories }) {
  const calories = showCalories ? caloriesOf(meal) : null
  return <>
    <div><h2>{nameOf(meal)}</h2>{(meal.time || calories > 0) && <p>{[meal.time && clock(meal.time), calories > 0 && t('about {0} kcal', number(calories))].filter(Boolean).join(' · ')}</p>}{meal.notes && <p>{meal.notes}</p>}</div>
    {meal.items.length > 0 && <div>{meal.items.map((item, i) => <div className="coaching-food" key={i}><div><strong>{item.name}</strong>{item.notes && <p className="coaching-muted">{item.notes}</p>}</div><span>{item.portion.replace(/(\d) g\b/g, '$1\u00a0g')}</span></div>)}</div>}
  </>
}

// One day of the diet: today or yesterday, each meal with its three answers until it is marked.
function Day({ my, day, onDay }) {
  const nav = useNavigate(), [opened, setOpened] = useState(null)
  const { showCalories } = my, { eaten, planned, open } = soFar(my.content, day, day.marks)
  const smaller = [...new Set(day.meals.flatMap(meal => meal.smaller || []).map(food => food.name))]
  const today = day.date === my.today
  const row = (mark, name, foods) => <>
    <Mark kind={mark.kind} />
    <span className="n"><b>{name}</b><span className="dm-sub">{[mark.items?.length ? textOf(mark) : wordOf(mark.kind), showCalories && mark.calories > 0 && kcal(mark.calories)].filter(Boolean).join(' · ')}</span>
      {foods?.length > 0 && <span className="dm-sub">{t('Planned: {0}', foods.join(', '))}</span>}
      {mark.note && <span className="meal-quote">“{mark.note}”</span>}</span>
  </>
  return <div className="meals">
    <MealTrouble />
    <div className="dm-seg" role="group" aria-label={t('Day')}>{[[false, 'Yesterday'], [true, 'Today']].map(([now, word]) =>
      <button key={word} type="button" aria-pressed={today === now} onClick={() => onDay(now ? null : 'yesterday')}>{t(word)}</button>)}</div>
    <div className="meal-sofar">
      <div className="meal-line">
        {showCalories && (planned != null || eaten > 0) && <b>{planned != null ? t('About {0} of {1} kcal', number(eaten), number(planned)) : t('About {0} kcal', number(eaten))}</b>}
        {day.kind && <span className="meal-kind">{t(day.kind === 'rest' ? 'Rest day' : 'Workout day')}</span>}
      </div>
      {showCalories && planned > 0 && <span className="dm-track"><i style={{ width: `${Math.min(100, eaten / planned * 100)}%` }} /></span>}
      {showCalories && open && (planned != null || eaten > 0) && <p className="dm-sub">{t('Some food is not counted, because we have no calories for it.')}</p>}
    </div>
    {smaller.length > 0 && <div className="dm-say"><span>{t('On rest days your trainer gives you a little less: {0}.', smaller.join(', '))}</span></div>}
    <div className="meal-list">
      {day.meals.map(meal => {
        const mark = markOf(day.marks, day.date, meal.id), place = `${day.date} ${meal.id}`
        if (mark && opened !== place) return <button key={meal.id} type="button" className="meal-done" data-meal={place} aria-label={`${nameOf(meal)}, ${wordOf(mark.kind)}. ${t('Change')}`} onClick={() => { setOpened(place); keepFocus(`[data-open="${CSS.escape(meal.id)}"] [aria-pressed=true]`) }}>
          {row(mark, nameOf(meal))}<span className="meal-change">{t('Change')}</span></button>
        return <section key={meal.id} className="coaching-panel meal-panel" data-open={meal.id}>
          <Food {...{ meal, showCalories }} />
          <Answers {...{ my, meal, mark }} date={day.date} onAnswer={() => setOpened(null)} />
          {mark?.kind === 'other' && <button type="button" className="dm-link" onClick={() => my.tap(day.date, meal, 'other')}>{t('Change what you ate')}</button>}
          {mark?.kind === 'skip' && <button type="button" className="dm-link" onClick={() => { my.askNote(day.date, meal, mark.note || ''); setOpened(null) }}>{t(mark.note ? 'Change the note' : 'Add a note')}</button>}
        </section>
      })}
      {/* The trainer has sent another diet since these were marked. */}
      {day.others.map(mark => <div key={mark.mealId} className="meal-done">{row(mark, t(mark.planned.name), mark.planned.foods)}</div>)}
    </div>
    <p className="dm-sub">{t('Your trainer sees what you mark here.')}{showCalories && ` ${t('Calories are estimates.')}`}</p>
    <Reminder id={my.id} on={!!my.reminder} />
  </div>
}

function Reminder({ id, on }) {
  const [busy, setBusy] = useState(false), [silent, setSilent] = useState(false), setMealReminder = useCoachingStore(store => store.setMealReminder)
  const turn = async () => {
    if (busy) return
    setBusy(true)
    const { toast } = useUI.getState()
    try {
      await setMealReminder(id, !on)
      // It is saved for every device; this one may still have to be allowed to show it.
      const shown = on || (pushPermission() === 'default' ? await enablePush().then(() => true, () => false) : pushPermission() === 'granted')
      setSilent(!shown)
    } catch (error) { toast(t(loadProblem(error))) } finally { setBusy(false) }
  }
  return <><button type="button" className="meal-switch" role="switch" aria-checked={on} aria-busy={busy} onClick={turn}>
    <span className="n"><b>{t('Remind me at 9 PM')}</b><span className="dm-sub">{t('Only when a meal of the day is not marked')}</span></span><span className={`sw${on ? ' on' : ''}`} aria-hidden="true"><span className="knob" /></span></button>
    {silent && <p className="meal-trouble" role="status">{t('The reminder is on, but this browser may not show notifications.')}</p>}</>
}
