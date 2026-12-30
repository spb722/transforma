// "Asha's meals": what one client marked in the last seven days. The rules are in lib/coaching/meals.js; this only draws them.
import { useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { MARK_WORDS, MealMark } from '../../components/coaching/MealMark.jsx'
import { coachingApi } from '../../lib/coaching/api.js'
import { dateInZone } from '../../lib/coaching/dates.js'
import { mealsOn, signText, soFar, textOf, weekOf } from '../../lib/coaching/meals.js'
import { shiftDay } from '../../lib/coaching/schedule.js'
import { loadProblem, niceDay, zoneNote } from '../../lib/coaching/words.js'
import { keepFocus } from '../../lib/focus.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'

const fmt = n => Math.round(n).toLocaleString('en-US')
const dayWord = (date, today) => date === today ? 'Today' : date === shiftDay(today, -1) ? 'Yesterday' : ''
// 'Today', 'Sat 26'
const shortDay = (date, today) => dayWord(date, today) || `${niceDay(date).slice(0, 3)} ${Number(date.slice(8))}`
// 'Today, 29 Dec', 'Sat, 26 Dec'
const longDay = (date, today) => dayWord(date, today) ? `${dayWord(date, today)}, ${niceDay(date).slice(5)}` : niceDay(date)
const kindWord = (day, rest, workout = '') => day.kind === 'rest' ? rest : day.kind === 'workout' ? `${workout}${day.workout || 'Workout'}` : ''

// Before the first diet nothing could be marked. Of a later one it is not known what was there before.
const beforeDiet = ({ diet, relationship }, date) => diet?.version === 1 && date < dateInZone(new Date(diet.publishedAt), relationship.timeZone)
// The meals the diet of now has on that day, or null when an earlier one counted then.
const planOn = ({ diet, relationship }, { date, kind }) => diet && date >= dateInZone(new Date(diet.publishedAt), relationship.timeZone) ? mealsOn(diet.content, kind) : null

export default function ClientMeals() {
  const { relationshipId } = useParams(), nav = useNavigate()
  const { trainerWorkspace, loadTrainerWorkspace, startRevalidation, stopRevalidation } = useCoachingStore()
  const workspace = trainerWorkspace?.relationship?.id === relationshipId ? trainerWorkspace : null
  const [problem, setProblem] = useState('')
  const load = useCallback(() => loadTrainerWorkspace(relationshipId).then(() => setProblem('')).catch(error => setProblem(loadProblem(error))), [relationshipId, loadTrainerWorkspace])
  useEffect(() => { load(); startRevalidation(load); return stopRevalidation }, [load, startRevalidation, stopRevalidation])

  const client = `/studio/clients/${relationshipId}`
  if (workspace && workspace.meals === undefined) return <Navigate to={client} replace />     // an older server
  const name = workspace?.client?.name?.split(' ')[0] || 'Client'
  return <CoachingShell mode="trainer" title={`${name}’s meals`} eyebrow={`Last 7 days${zoneNote(workspace?.relationship.timeZone)}`} action={<Button icon="chevronLeft" onClick={() => nav(client)}>Back</Button>}>
    {problem && <div className="coaching-error" role="alert"><p>{problem}</p>{workspace && <p>Showing what was last loaded. It may be out of date.</p>}<div className="coaching-actions"><Button onClick={load}>Try again</Button></div></div>}
    {workspace ? <div className="mw">{workspace.meals ? <Week {...{ workspace, name }} diet={() => nav(`${client}/diet`)} />
      : <><h2>No diet yet</h2><p className="mw-sub">Send {name} a diet, then you see here what was eaten.</p><Button variant="primary" onClick={() => nav(`${client}/diet`)}>Make a diet</Button></>}</div>
      : !problem && <p role="status">Loading…</p>}
  </CoachingShell>
}

function Week({ workspace, name, diet }) {
  const { meals, relationship } = workspace, today = dateInZone(new Date(), relationship.timeZone)
  const { columns, rows, asPlanned, marked, different } = weekOf(meals, workspace.diet?.content)
  const open = date => useUI.getState().openSheet(close => <DaySheet {...{ workspace, date, today, close }} />)
  const hot = column => column.hot ? 'mw-hot' : undefined
  return <>
    {meals.signs.length > 0 && <Signs {...{ meals, name, diet }} relationshipId={relationship.id} />}
    <p className="mw-count" tabIndex={-1}>{marked ? <><b>{asPlanned} of {marked}</b> marked meals were eaten as planned.</> : 'Nothing is marked in these 7 days.'}</p>
    <div className="mw-week" lang="en" style={{ '--meals': columns.length }}>
      <div className="mw-head" aria-hidden="true"><span className="mw-day" />{columns.map(column => <span key={column.id} className={hot(column)}><span>{column.name}</span></span>)}</div>
      {rows.map(({ cells, leftOut, ...day }) => {
        const none = beforeDiet(workspace, day.date), plan = planOn(workspace, day)
        const claimed = (column, i) => cells[i] || (plan ? plan.some(meal => meal.id === column.id) : !none && !leftOut.includes(column.id))
        const words = columns.flatMap((column, i) => claimed(column, i) ? [`${column.name} ${MARK_WORDS[cells[i]?.kind] || 'Not marked'}`] : []).join(', ')
        return <button type="button" className="mw-row" key={day.date} onClick={() => open(day.date)}
        aria-label={`${[longDay(day.date, today), kindWord(day, 'rest day')].filter(Boolean).join(', ')}: ${words || (none ? 'no diet yet' : 'no meals')}`}>
        <span className="mw-day">{shortDay(day.date, today)}<small>{kindWord(day, 'Rest day')}</small></span>
        {columns.map((column, i) => <span key={column.id} className={hot(column)}>{claimed(column, i) && <MealMark kind={cells[i]?.kind} />}</span>)}
      </button> })}
    </div>
    <div className="mw-legend">{['ate', 'other', 'skip', null].map(kind => <span key={kind}><MealMark kind={kind} />{MARK_WORDS[kind] || 'Not marked'}</span>)}</div>
    {different.length > 0 && <section><h2>What was different</h2><div className="mw-list">{different.map(({ date, name, mark }) => <div key={`${date} ${mark.mealId}`}>
      <span className="mw-sub">{shortDay(date, today)}, {name.toLowerCase()} · {MARK_WORDS[mark.kind]}</span>
      {mark.items.length > 0 && <>{textOf(mark)}{mark.calories > 0 && <span className="mw-sub">about {fmt(mark.calories)} kcal{mark.open && ', not everything is known'}{mark.planned.calories > 0 && `, planned ${fmt(mark.planned.calories)}`}</span>}</>}
      {mark.note && <span className="mw-quote">“{mark.note}”</span>}
    </div>)}</div></section>}
    {!meals.signs.length && <Button onClick={diet}>Change the diet</Button>}
  </>
}

function Signs({ meals: { signs }, name, diet, relationshipId }) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('')
  const missed = signs.filter(sign => sign.type === 'missed')
  const seen = async () => {
    setBusy(true); setProblem('')
    try {
      // Only what is on the page is seen; a new sign may have come meanwhile, and is in the answer.
      const { signs: left } = await coachingApi('/meal-signs/seen', { method: 'POST', body: { relationshipId, signs: signs.map(sign => sign.id) } })
      useCoachingStore.setState(({ trainerWorkspace: now }) => now?.relationship.id === relationshipId && now.meals ? { trainerWorkspace: { ...now, meals: { ...now.meals, signs: left } } } : {})
      keepFocus('.mw-count')
    } catch (error) { setProblem(loadProblem(error)) } finally { setBusy(false) }
  }
  const text = missed.length ? `Hi ${name}, ${missed[0].name.toLowerCase()} did not go as planned a few times this week. Shall we change it?` : `Hi ${name}, how are your meals going?`
  // The client shares their number for workout follow-up only, so this draft goes without it.
  const message = () => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer')
  return <section className="mw-alert">
    <div className="mw-alert-head"><Icon name="warning" /><h2>{signs.map(signText).join('. ')}</h2></div>
    <p>{!missed.length ? `Ask ${name} how it is going.` : missed.length > 1 ? `Maybe these meals don’t fit ${name}’s day.` : `Maybe this meal doesn’t fit ${name}’s day.`}</p>
    {problem && <p className="coaching-error" role="alert">{problem}</p>}
    <Button variant="primary" onClick={diet}>Change the diet</Button>
    <div className="mw-two"><Button onClick={message}>Message {name}</Button><Button disabled={busy} onClick={seen}>Seen</Button></div>
    <p className="mw-sub">“Message” opens WhatsApp with a draft. You choose {name} there.</p>
  </section>
}

export function DaySheet({ workspace, date, today, close }) {
  const { meals, diet } = workspace, none = beforeDiet(workspace, date)
  const day = meals.days.find(day => day.date === date), { columns, rows } = weekOf(meals, diet?.content), { cells, leftOut } = rows.find(row => row.date === date)
  // What an earlier diet had planned is only known for a meal that was marked.
  const plan = planOn(workspace, day), known = !!plan
  const shown = columns.map((column, i) => ({ ...column, mark: cells[i], foods: cells[i]?.planned.foods || plan?.find(meal => meal.id === column.id)?.items.map(item => item.name) }))
    .filter(({ id, mark, foods }) => mark || foods || (!known && !none && !leftOut.includes(id)))
  const { eaten, planned, open } = soFar(diet?.content, day, meals.marks)
  const sum = known && planned ? `about ${fmt(eaten)} of ${fmt(planned)} kcal` : eaten ? `about ${fmt(eaten)} kcal` : ''
  return <div className="mw">
    <div><h2>{longDay(date, today)}</h2><p className="mw-sub">{[kindWord(day, 'Rest day', 'Workout: '), sum && `${sum}${open || shown.some(({ mark }) => !mark) ? ', not everything is known' : ''}`].filter(Boolean).join(' · ')}</p></div>
    {none && !shown.length && <p>There was no diet yet.</p>}
    <div className="mw-list">{shown.map(({ id, name, mark, foods }) => <div className="mw-meal" key={id}><MealMark kind={mark?.kind} /><div>
      <b>{mark?.planned.name || name}</b>
      <span className="mw-sub">{!mark ? 'Not marked' : mark.items.length ? `Ate: ${textOf(mark)}` : MARK_WORDS[mark.kind]}</span>
      {foods?.length > 0 && <span className="mw-sub">Planned: {foods.join(', ')}</span>}
      {mark?.note && <span className="mw-quote">“{mark.note}”</span>}
    </div></div>)}</div>
    <Button variant="secondary" onClick={close}>Close</Button>
  </div>
}
