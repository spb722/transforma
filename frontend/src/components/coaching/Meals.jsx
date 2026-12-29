// The client says how each meal of the diet went. The rules are in lib/coaching/meals.js; a tap is kept and sent by store/useCoachingStore.js.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { dateInZone } from '../../lib/coaching/dates.js'
import { caloriesOf, markOf, mealsOn, nextMeal, otherMarks, withTaps } from '../../lib/coaching/meals.js'
import { shiftDay } from '../../lib/coaching/schedule.js'
import { useFoods } from '../../lib/coaching/use-foods.js'
import { keepFocus } from '../../lib/focus.js'
import { dateLocale, getLang, t } from '../../lib/i18n.js'
import { Button } from '../ui.jsx'
import Icon from '../Icon.jsx'
import './diet-maker.css'
import './meals.css'

export const KINDS = [['ate', 'check', 'Ate it'], ['other', 'swap', 'Something else'], ['skip', 'minus', 'Skipped']]
export const wordOf = kind => t(KINDS.find(([id]) => id === kind)[2])
export const nameOf = meal => meal.slot ? t(meal.name) : meal.name
export const number = value => value.toLocaleString(dateLocale())
// English writes 1:30 pm, the other languages what is usual there.
export const hours = () => ({ hour: 'numeric', minute: '2-digit', hour12: dateLocale().startsWith('en') || undefined })
// '8:00 AM' as this language writes it.
export const clock = time => { const date = new Date(`2000/01/01 ${time}`); return Number.isNaN(date.getTime()) ? time : date.toLocaleTimeString(dateLocale(), hours()) }
export const kcal = calories => t('{0} kcal', number(Math.round(calories / 10) * 10))
const placeOf = (date, mealId) => `[data-meal="${CSS.escape(`${date} ${mealId}`)}"]`

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date()), timer = setInterval(tick, 30_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [])
  return now
}

/* { foods, today, yesterday, on(date), tap(date, meal, kind), save(date, mealId, change) }, or null when there is nothing to mark.
   on(date): { date, kind, meals, marks, others }, with what was tapped here already in it. */
export function useMyMeals(workspace) {
  const { relationship, diet, meals } = workspace || {}, open = !!meals && !!diet && relationship.status === 'active'
  const nav = useNavigate(), now = useNow(), foods = useFoods(open)
  const taps = useCoachingStore(store => store.mealTaps)?.[relationship?.id], tapMeal = useCoachingStore(store => store.tapMeal)
  if (!open) return null
  const { content } = diet, { id, timeZone } = relationship
  const today = dateInZone(now, timeZone), yesterday = shiftDay(today, -1)
  const marks = taps ? withTaps(meals.marks, taps, content, meals.days, foods) : meals.marks
  const save = (date, mealId, change) => { tapMeal(id, { date, mealId, ...change }) }
  const on = date => {
    const day = meals.days.find(one => one.date === date) || { date, kind: null, workout: null }
    return { ...day, meals: mealsOn(content, day.kind), marks, others: otherMarks(content, date, marks, day.kind) }
  }
  const tap = (date, meal, kind) => {
    const before = markOf(marks, date, meal.id)
    if (before?.kind !== kind) save(date, meal.id, { kind })
    if (kind === 'other') {
      useUI.setState({ toastMsg: '', toastAction: null })          // it would lie over the button of the next page
      return nav(`/coaching/${id}/diet/${date}/${encodeURIComponent(meal.id)}`, { state: { inside: true } })
    }
    keepFocus(placeOf(date, meal.id), '.meal-answers button', '.meal-card button')
    if (before?.kind === kind) return
    const undo = { label: t('Undo'), run: () => save(date, meal.id, before ? { kind: before.kind, note: before.note, items: before.items } : { kind: null }) }
    const note = { label: t('Add a note'), run: () => askNote(date, meal, '') }
    useUI.getState().toast(`${nameOf(meal)}: ${wordOf(kind)}`, kind === 'skip' ? [note, undo] : undo)
  }
  const askNote = (date, meal, note) => useUI.getState().openSheet(close => <NoteSheet {...{ note, close }} line={t(date === today ? '{0}, today. Your trainer can read it.' : '{0}, yesterday. Your trainer can read it.', nameOf(meal))}
    onSave={note => { save(date, meal.id, { kind: 'skip', note }); keepFocus(placeOf(date, meal.id)) }} />)
  return { id, content, foods, today, yesterday, showCalories: meals.showCalories !== false, reminder: meals.reminder, on, tap, save, askNote }
}

function NoteSheet({ line, note, onSave, close }) {
  const [text, setText] = useState(note)
  const save = text => { close(); if (text !== note) onSave(text) }
  return <form className="meal-note" onSubmit={event => { event.preventDefault(); save(text.trim()) }}>
    <h3>{t('Add a note')}</h3><p className="dm-sub">{line}</p>
    <input className="input" value={text} onChange={event => setText(event.target.value)} maxLength={200} aria-label={t('Add a note')} placeholder={t('For example: came home late')} autoComplete="off" />
    <Button variant="primary">{t('Save note')}</Button>
    <Button type="button" onClick={() => save('')}>{t('No note')}</Button>
  </form>
}

// A second tap right after the first on the same place was not meant for the meal that has moved there.
let last = {}
function twice({ timeStamp, clientX, clientY }) {
  const before = last
  last = { timeStamp, clientX, clientY }
  return timeStamp - before.timeStamp < 500 && Math.hypot(clientX - before.clientX, clientY - before.clientY) < 30
}

export function Answers({ my, date, meal, mark, onAnswer }) {
  return <div className="meal-answers" role="group" aria-label={nameOf(meal)}>{KINDS.map(([kind, icon]) =>
    <button key={kind} type="button" aria-pressed={mark?.kind === kind} onClick={event => { if (twice(event)) return; my.tap(date, meal, kind); onAnswer?.() }}><Icon name={icon} /><span>{wordOf(kind)}</span></button>)}</div>
}

export const Mark = ({ kind }) => <span className={`meal-mark ${kind}`}><Icon name={KINDS.find(([id]) => id === kind)[1]} /></span>

// Says when a tap has not reached the server.
export function MealTrouble() {
  const trouble = useCoachingStore(store => store.mealTrouble)
  if (!trouble) return null
  return <p className="meal-trouble" role="status">{t(trouble === 'refused' ? 'This could not be saved.' : trouble === 'offline' ? 'No internet. Your taps are kept and sent later.' : 'Your taps are kept and sent later.')}</p>
}

// On Home: the next meal of today, and what is still open from yesterday.
export default function MealCard({ workspace }) {
  const nav = useNavigate(), my = useMyMeals(workspace)
  if (!my) return null
  const day = my.on(my.today), next = nextMeal(my.content, day, day.marks), marked = day.meals.filter(meal => markOf(day.marks, day.date, meal.id)).length
  const before = my.on(my.yesterday), open = before.meals.filter(meal => !markOf(before.marks, before.date, meal.id))
  // Somebody who got the diet today had nothing to eat from it yesterday.
  const known = open.length < before.meals.length || dateInZone(new Date(workspace.diet.publishedAt), workspace.relationship.timeZone) < my.today
  if (!day.meals.length) return null
  // English writes a meal of ours small inside a sentence.
  const name = open.length === 1 && (getLang() === 'en' && open[0].slot ? open[0].name.toLowerCase() : nameOf(open[0]))
  const diet = `/coaching/${my.id}/diet`
  return <>
    <section className="meal-card" aria-label={t('Your meals')}>
      <MealTrouble />
      <div className="meal-line"><h2>{t('Your meals')}</h2><span className="dm-sub">{t('{0} of {1} marked', marked, day.meals.length)}</span></div>
      {next ? <><div data-meal={`${day.date} ${next.id}`}><h3>{nameOf(next)}</h3><p className="dm-sub">{[next.time && clock(next.time), next.items.map(item => item.name).join(', ')].filter(Boolean).join(' · ')}</p></div>
        <Answers my={my} date={day.date} meal={next} /></>
        : <div className="meal-line all"><Mark kind="ate" /><h3>{t('All meals are marked')}</h3></div>}
      <button type="button" className="dm-link" onClick={() => nav(diet)}>{t('Open my diet')}</button>
    </section>
    {known && open.length > 0 && <button type="button" className="meal-nudge" onClick={() => nav(`${diet}?day=yesterday`)}>
      <span>{open.length === 1 ? t('Yesterday’s {0} is not marked', name) : t('{0} meals of yesterday are not marked', open.length)}</span><Icon name="chevronRight" /></button>}
  </>
}
