// The trainer makes a diet in five short pages. What fits is worked out in lib/coaching/diet-maker.js; this only draws it.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { doubtText } from '../../components/coaching/DietMisfit.jsx'
import FoodSheet from '../../components/coaching/FoodSheet.jsx'
import RestDays, { restDaysOf } from '../../components/coaching/RestDays.jsx'
import { coachingApi, coachingMutation } from '../../lib/coaching/api.js'
import { ACTIVITIES, ALLERGIES, blankAnswers, careOf, DIETS, listed, measure, missingForDiet } from '../../lib/coaching/details.js'
import {
  addFood, allowedFood, canChangeTarget, canChooseDiet, capital, changeCount, changeTarget, checkDay, DIET_GOALS, DIET_MEALS, FOOD_GROUPS, fromContent, half, keepRestDay, limitsOf, lineOf, offersFor, OFTEN_FOODS, pickOffer, planOf, proteinHint,
  recommend, resetTarget, restCutOf, restDay, shareOf, shortName, targetsOf, targetsReady, titleOf, toContent, toggleGroup, toggleLeaveOut, toggleMeal, toggleUseOften, totalOf, typeTarget, unitName
} from '../../lib/coaching/diet-maker.js'
import { dateInZone } from '../../lib/coaching/dates.js'
import { dietDoubt, dietDraft, dropDietDraft, keepDietDraft, startDiet, withWeighIn } from '../../lib/coaching/diet-draft.js'
import { loadFoods } from '../../lib/coaching/foods.js'
import { endedText, saveProblem } from '../../lib/coaching/check-in-form.js'
import { loadProblem } from '../../lib/coaching/words.js'
import { keepFocus } from '../../lib/focus.js'
import { useLeaveGuard } from '../../lib/leave-guard.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { Button, ConflictBanner } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import { confirmSheet } from '../../sheets.jsx'
import '../../components/coaching/diet-maker.css'

const fmt = n => Math.round(n).toLocaleString('en-US')
const r10 = n => Math.round(n / 10) * 10
const and = list => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] || ''
const PAGES = ['Client', 'Targets', 'Foods', 'Meals', 'Day']

const Say = ({ tone = '', children }) => <div className={`dm-say ${tone}`}>{tone && <Icon name="warning" />}<span>{children}</span></div>
const Choices = ({ label, options, value, onChange }) => <div className="dm-seg" role="group" aria-label={label}>
  {options.map(option => <button key={option.id} aria-pressed={option.id === value} disabled={option.disabled} onClick={() => onChange(option.id)}>{option.label}</button>)}
</div>

export default function DietMaker({ workspace, load, onType }) {
  const { id: relationshipId, timeZone } = workspace.relationship, version = workspace.diet?.version || 0
  const nav = useNavigate(), [params, setParams] = useSearchParams()
  const userId = useCoachingStore(store => store.userId), save = useCoachingStore(store => store.save)
  const name = workspace.client?.name?.split(' ')[0] || 'your client'
  const [data, setData] = useState(null), [state, setState] = useState(null)
  const [loadError, setLoadError] = useState(''), [ended, setEnded] = useState(false), [problem, setProblem] = useState('')
  const [draftOf, setDraftOf] = useState(null)      // the version of the diet this draft started from; null: nothing changed yet
  const [kept, setKept] = useState(true), [sending, setSending] = useState(false), [sent, setSent] = useState(false)
  const title = useRef(null)

  const readDetails = useCallback(async () => {
    const [details, foods, progress] = await Promise.all([
      coachingApi(`/client-details?relationshipId=${encodeURIComponent(relationshipId)}`), loadFoods(),
      coachingApi(`/progress?relationshipId=${encodeURIComponent(relationshipId)}&weeks=24`)
    ])
    const { answers, changed } = details.details || {}
    return { ...details, foods, answers: withWeighIn(answers || blankAnswers(), changed?.weight && dateInZone(new Date(changed.weight), timeZone), progress?.weight) }
  }, [relationshipId, timeZone])
  const open = useCallback((found, diet) => {
    const draft = dietDraft(userId, relationshipId)
    setData(found); setDraftOf(draft ? draft.version : null)
    setState(startDiet(draft, found.answers, found.details?.changed, diet))
  }, [userId, relationshipId])
  // Nothing about a client whose coaching has ended stays on the device.
  const end = useCallback(() => { dropDietDraft(userId, relationshipId); setEnded(true) }, [userId, relationshipId])
  const start = useCallback(() => {
    setLoadError('')
    return readDetails().then(found => open(found, workspace.diet)).catch(error => error.status === 404 ? end() : setLoadError(loadProblem(error)))
  }, [readDetails, open, end])
  useEffect(() => { start() }, [start])

  // Only when the browser cannot keep the draft is there something to lose.
  useLeaveGuard(!kept && !sent && !ended, { message: `This diet has not been sent to ${name}. Your changes will be lost.` })

  const slot = params.get('meal')
  const careful = data && listed(careOf(data.answers)), targets = state && targetsOf(data.answers, state)
  const ready = state && targetsReady(data.answers, state)
  // An address can name any page, but not one before it can be worked out.
  const wanted = Math.min(5, Math.max(1, Number(params.get('page')) || 1))
  const page = !state ? 1 : wanted > 1 && !careful && !ready ? 1 : wanted > 2 && !ready ? 2 : wanted > 4 && !state.meals.length ? 4 : wanted
  const meal = page === 5 && state?.meals.includes(slot) ? DIET_MEALS.find(item => item.id === slot) : null
  const moved = useRef(false)
  useEffect(() => {
    if (!state) return
    if (moved.current) { window.scrollTo(0, 0); title.current?.focus({ preventScroll: true }) }
    moved.current = true
  }, [page, meal?.id, sent, !state])

  // With fewer calories on rest days the last page shows one kind of day, rest days first.
  const restDays = restDaysOf(workspace), cut = state && restDays !== undefined ? restCutOf(data.answers, state) : 0
  const twoDays = page === 5 && cut > 0, day = twoDays ? params.get('day') === 'workout' ? 'workout' : 'rest' : null
  const place = (page, meal) => ({ page, ...(meal && { meal }), ...(page === 5 && day && { day }) })
  const go = (page, meal) => nav({ search: `?${new URLSearchParams(place(page, meal))}` }, { state: { inside: true } })
  const back = () => {
    if (ended) nav('/studio')
    else if (sent || (page === 1 && !meal)) nav(`/studio/clients/${relationshipId}`)
    else if (window.history.state?.usr?.inside) nav(-1)
    else setParams(place(meal ? 5 : page - 1), { replace: true })
  }
  const store = state => setKept(keepDietDraft(userId, relationshipId, { version: draftOf ?? version, careAt: data.details?.changed?.care, state }))
  const change = next => {
    setState(next); setProblem(''); store(next)
    if (draftOf === null) setDraftOf(version)
  }
  const { toast } = useUI.getState()
  const ask = () => coachingMutation('/client-details/ask', { relationshipId })
    .then(({ askedAt }) => { setData(data => ({ ...data, askedAt })); toast(`${name} gets a message to fill in the details.`) }).catch(error => error.status === 404 ? end() : toast(loadProblem(error)))
  // The draft is what brings the trainer back to these pages.
  const editDetails = step => { store(state); nav(`/studio/clients/${relationshipId}/details?edit=${step}&back=diet`, { state: { weightKg: data.answers.weightKg } }) }

  // Typing drops what only the pages know.
  const type = () => {
    if (draftOf === null && !fromContent(workspace.diet?.content)) return onType()
    confirmSheet({ title: 'Type a diet yourself?', message: 'This makes it a typed diet. Targets and calories go away.', confirmText: 'Type it myself', cancelText: 'Keep the pages',
      onConfirm: () => { dropDietDraft(userId, relationshipId); onType() } })
  }

  const send = async () => {
    setSending(true); setProblem('')
    try {
      // What the client must not eat may have changed while the diet was made.
      const now = await readDetails()
      if (now.details?.version !== data.details?.version) {
        setData(now); setState(startDiet({ state, careAt: data.details?.changed?.care }, now.answers, now.details?.changed))
        setProblem(`${name}’s details have changed. Check the day again before you send it.`)
        return
      }
      const content = toContent(data.foods, data.answers, state, `Diet for ${name}`)
      await save(() => coachingMutation('/plans/publish', { relationshipId, kind: 'diet', expectedVersion: version, content }))
      dropDietDraft(userId, relationshipId)
      setKept(true); setDraftOf(null); setSent(true)
      await load()
    } catch (error) {
      if (error.status === 404) return end()
      setProblem(saveProblem(error))
      if (error.status === 409) await load()
    } finally { setSending(false) }
  }
  const confirmSend = () => confirmSheet({
    title: `Send this diet to ${name}?`, message: `${name} sees it straight away.${workspace.diet ? ' It replaces the diet they have now.' : ''}`,
    confirmText: `Send to ${name}`, cancelText: 'Not yet', onConfirm: send
  })

  if (!state || ended) return <CoachingShell mode="trainer" title={`Diet for ${name}`} eyebrow={workspace.client?.name} action={<Button icon="chevronLeft" onClick={back}>Back</Button>}>
    <section className="coaching-panel">{ended ? <p className="coaching-error" role="alert">{endedText(name)}</p> : loadError
      ? <div className="coaching-error" role="alert"><p>{loadError}</p><div className="coaching-actions"><Button onClick={start}>Try again</Button><Button onClick={type}>Type a diet yourself</Button></div></div>
      : <p role="status">Loading {name}’s details…</p>}</section>
  </CoachingShell>

  const { foods, answers } = data
  const planFor = state => { const plan = planOf(foods, answers, state), targets = targetsOf(answers, state); return { state, plan, targets, check: checkDay(targets, totalOf(plan), answers) } }
  const work = page === 5 && planFor(state), rest = twoDays && planFor(restDay(foods, answers, state)), shown = day === 'rest' ? rest : work, usual = day === 'rest' ? work.plan : null
  const next = ['Next: targets', 'Next: foods', 'Next: meals', 'See the day', `Send to ${name}`][page - 1]
  const stop = page === 1 ? !careful && !ready : page === 2 ? !ready : page === 4 ? !state.meals.length : page === 5 ? sending || [work, rest].some(day => day && day.plan.every(entry => !entry.items.length)) : false
  const shared = { data, state, change, name, targets, careful, title }
  const eyebrow = sent ? 'Sent' : meal ? 'Change a meal' : `${page} of 5${draftOf !== null && kept ? ', saved as a draft' : ''}`

  return <CoachingShell mode="trainer" title={`Diet for ${name}`} eyebrow={eyebrow} action={<Button icon="chevronLeft" onClick={back}>Back</Button>}>
    <div className="dm">
      <div className="dm-progress" aria-hidden="true">{PAGES.map((label, i) => <i key={label} className={i < page ? 'on' : ''} />)}</div>
      {draftOf !== null && draftOf !== version && !sent && <ConflictBanner className="coaching-draft-notice" message={`A newer diet was sent to ${name} while you were editing. Sending yours replaces it.`} reloadLabel="Use the newer one"
        onReload={() => { dropDietDraft(userId, relationshipId); if (fromContent(workspace.diet?.content)) open(data, workspace.diet); else onType() }} />}
      {sent ? <Sent name={name} title={title} rest={cut > 0} />
        : meal ? <MealPage {...shared} {...shown} day={day} usual={usual} meal={meal} change={day === 'rest' ? next => change(keepRestDay(state, next, meal.id)) : change} />
          : page === 1 ? <ClientPage {...shared} ask={ask} editDetails={editDetails} onType={type} doubt={dietDoubt(data.foods, data.details, workspace.diet)} />
            : page === 2 ? <TargetsPage {...shared} restDays={restDays} cut={cut} />
              : page === 3 ? <FoodsPage {...shared} editDetails={editDetails} />
                : page === 4 ? <MealsPage {...shared} />
                  : <DayPage {...shared} {...shown} day={day} usual={usual} other={day && (day === 'rest' ? work : rest)} openMeal={id => go(5, id)}
                    onDay={day => setParams({ page: 5, day }, { replace: true, state: window.history.state?.usr })} />}
      {problem && !sent && <p className="coaching-error" role="alert">{problem}</p>}
      <div className="dm-foot">{sent || meal ? <Button variant="primary" onClick={back}>Done</Button>
        : <Button variant="primary" disabled={stop} onClick={() => page === 5 ? confirmSend() : go(page + 1)}>{sending ? 'Sending…' : next}</Button>}</div>
    </div>
  </CoachingShell>
}

const Title = ({ title, children }) => <h2 ref={title} tabIndex={-1}>{children}</h2>

function Sent({ name, title, rest }) {
  return <><div className="dm-big"><Icon name="check" /><Title title={title}>Sent to {name}</Title><p>{name} sees the new diet now and gets a message on their phone.{rest && ' The smaller servings count from today, on every rest day.'}</p></div>
    <p className="dm-sub">You can change it any time from {name}’s page.</p></>
}

function ClientPage({ data, state, change, name, careful, title, ask, editDetails, onType, doubt }) {
  const { answers, details, askedAt } = data, missing = missingForDiet(answers), activity = ACTIVITIES[answers.activity]
  const tile = (step, label, value, wide) => <button className={wide ? 'wide' : ''} onClick={() => editDetails(step)}><small>{label}</small>{value ? <b>{value}</b> : <b className="add">Add</b>}</button>
  const asked = askedAt && Date.now() - new Date(askedAt) < 864e5
  return <>
    <Title title={title}>Who is it for?</Title>
    {doubt && <Say tone="warn">{doubtText(name, doubt)}</Say>}
    {careful ? <Say tone="stop"><b>{name}’s details say: {careful}.</b> The app won’t suggest numbers for them.</Say>
      : missing.length ? <><Say>{details ? `Still missing: ${and(missing)}. Ask ${name}, or add it yourself.` : `${name} hasn’t filled in their details yet. Ask them, or add them yourself.`}</Say>
        <Button disabled={!!asked} onClick={ask}>{asked ? `You asked ${name}` : `Ask ${name} to fill them in`}</Button></>
        : <p className="dm-sub">{details.filledBy === 'trainer' ? 'You filled this in.' : `${name} filled this in.`} Tap a box to correct it.</p>}
    <div className="dm-tiles">
      {tile('about', 'Age', answers.birthYear && `${new Date().getFullYear() - answers.birthYear} years`)}
      {tile('about', 'Sex', answers.sex && (answers.sex === 'f' ? 'Female' : 'Male'))}
      {tile('body', 'Height', measure('height', answers))}
      {tile('body', 'Weight', measure('weight', answers))}
      {tile('act', 'Daily activity', activity && (activity.theirLabel || activity.label), true)}
    </div>
    <div className="dm-label">Goal</div>
    <Choices label="Goal" options={DIET_GOALS} value={state.goal} onChange={goal => change({ ...state, goal, set: careful ? state.set : {} })} />
    <button className="dm-link" onClick={onType}>Type a diet yourself</button>
  </>
}

const ROWS = [['protein', 'Protein'], ['fat', 'Fat'], ['fibre', 'Fibre']]
function TargetsPage({ data, state, change, name, targets, careful, title, restDays, cut }) {
  const { answers } = data
  if (careful) return <>
    <Title title={title}>Daily targets</Title>
    <Say tone="stop">A doctor or dietitian should set these numbers, because {name}’s details say: {careful}.</Say>
    <p className="dm-sub">Type the numbers {name} got from them.</p>
    <div className="dm-list">{[['calories', 'Calories (kcal)'], ['protein', 'Protein (g)'], ['fat', 'Fat (g)'], ['fibre', 'Fibre (g), if given']].map(([key, label]) =>
      <label className="dm-type" key={key}><span>{label}</span><input inputMode="numeric" autoComplete="off" value={state.set[key] ?? ''} onChange={event => change(typeTarget(state, key, event.target.value))} /></label>)}</div>
    {targets.calories > 0 && targets.protein > 0 && targets.fat > 0 && (targets.carbs > 0 ? <p className="dm-sub" role="status">That leaves {targets.carbs} g of carbs.</p>
      : <Say tone="warn">Protein and fat alone are more than these calories. Check the numbers.</Say>)}
  </>
  const suggested = recommend(answers, state), limits = limitsOf(answers, state)
  const note = (key, unit) => <span className="dm-note">{state.set[key] != null && state.set[key] !== suggested[key]
    ? <>Suggested {fmt(suggested[key])} {unit} <button aria-label={`Reset ${key}`} onClick={() => change(resetTarget(state, key))}>Reset</button></> : 'Suggested'}</span>
  const step = (key, by) => <button aria-label={`${by < 0 ? 'Less' : 'More'} ${key}`} onClick={() => change(changeTarget(answers, state, key, by))}
    disabled={!canChangeTarget(answers, state, key, by)}><Icon name={by < 0 ? 'minus' : 'plus'} /></button>
  return <>
    <Title title={title}>Daily targets</Title>
    {!answers.health && <Say tone="warn">Health is open. Ask {name} before you set targets.</Say>}
    <div className="dm-big">{cut > 0 && <b>Workout days</b>}<div className="dm-calories">{step('calories', -50)}<output><b>{fmt(targets.calories)}</b> kcal</output>{step('calories', 50)}</div>{note('calories', 'kcal')}</div>
    {targets.calories <= limits.calories[0] && <Say tone="warn">This is the lowest. {name}’s body needs about {fmt(r10(suggested.rest))} kcal even at rest.</Say>}
    <RestDays {...{ name, answers, state, restDays, change }} />
    <div className="dm-list">
      {ROWS.map(([key, label]) => <div className="dm-row" key={key}><div><b>{label}</b>{note(key, 'g')}</div><div className="dm-step">{step(key, -5)}<output>{targets[key]} g</output>{step(key, 5)}</div></div>)}
      <div className="dm-row"><div><b>Carbs</b><span className="dm-note">Fills what is left</span></div><output className="dm-fixed">{targets.carbs} g</output></div>
    </div>
    <button className="dm-link" onClick={() => useUI.getState().openSheet(close => <Explain {...{ suggested, state, close }} />)}>How is this worked out?</button>
  </>
}

function Explain({ suggested, state, close }) {
  const goal = DIET_GOALS.find(item => item.id === state.goal), change = Math.round((goal.share - 1) * 100)
  const rows = [
    ['Their body at rest', `${fmt(r10(suggested.rest))} kcal`], ['With their daily activity', `${fmt(r10(suggested.use))} kcal`],
    [`Goal: ${goal.label.toLowerCase()}`, change ? `${Math.abs(change)} % ${change < 0 ? 'less' : 'more'}` : 'no change'], ['Suggested calories', `${fmt(suggested.calories)} kcal`],
    [`Protein, ${goal.proteinPerKg} g for each kg they weigh`, `${suggested.protein} g`], ['Fat, about 28 % of the calories', `${suggested.fat} g`], ['Fibre, 15 g for every 1,000 kcal', `${suggested.fibre} g`]
  ]
  return <div className="dm"><h3>How it is worked out</h3>
    <dl className="dm-calc">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p className="dm-sub">It is an estimate from their age, height, weight and sex. Their weight over the next weeks shows whether it fits.</p>
    <Button variant="secondary" onClick={close}>Close</Button></div>
}

function FoodsPage({ data, state, change, name, title, editDetails }) {
  const { foods, answers } = data, food = id => capital(shortName(foods, id))
  const kinds = DIETS.map(kind => ({ ...kind, disabled: !canChooseDiet(answers, kind.id) }))
  const often = [...new Set([...OFTEN_FOODS, ...state.useOften])].filter(id => allowedFood(foods, state, id))
  const chip = (id, on, tone, label, onClick, more) => <button key={id} className={`dm-chip ${on ? tone : ''}`} aria-pressed={on} onClick={onClick} {...more}>{on && <Icon name={tone === 'no' ? 'xmark' : 'check'} />}{label}</button>
  return <>
    <Title title={title}>Which foods?</Title>
    <Choices label="Kind of food" options={kinds} value={state.diet} onChange={diet => change({ ...state, diet })} />
    {kinds.some(kind => kind.disabled) && <button className="dm-link" onClick={() => editDetails('food')}>{name} eats {DIETS.find(kind => kind.id === answers.diet).label.toLowerCase()}. Change it in their details.</button>}
    {answers.otherAllergy && <Say tone="warn">{name} also wrote this allergy: <b>{answers.otherAllergy}</b>. The app cannot check it, so look at each meal yourself.</Say>}
    {!answers.allergies && <Say tone="warn">Allergies are open. Ask {name} before you choose foods.</Say>}
    <div className="dm-label">Leave out</div>
    <div className="dm-chips">
      {state.allergies.map(id => <span className="dm-chip no" key={id}><Icon name="lock" />{ALLERGIES.find(item => item.id === id)?.label} allergy</span>)}
      {state.leaveOut.map(id => chip(id, true, 'no', food(id), () => change(toggleLeaveOut(state, id)), { 'aria-label': `${food(id)}, left out` }))}
      {FOOD_GROUPS.map(({ id, label }) => chip(id, state.groups.includes(id), 'no', label, () => change(toggleGroup(state, id))))}
    </div>
    <div className="dm-label">Use often</div>
    <div className="dm-chips">{often.map(id => chip(id, state.useOften.includes(id), 'yes', food(id), () => change(toggleUseOften(state, id))))}</div>
    <button className="dm-search" onClick={() => useUI.getState().openSheet(close => <FoodSheet {...{ foods, close }} state={state} onChange={change} />)}><Icon name="magnifier" />Find another food</button>
  </>
}

function MealsPage({ state, change, targets, title }) {
  const share = shareOf(state), count = state.meals.length
  return <>
    <Title title={title}>Which meals?</Title>
    <p className="dm-sub" role="status">{count ? `${count} ${count === 1 ? 'meal' : 'meals'} a day, about ${fmt(targets.calories)} kcal together.` : 'Switch on at least one meal.'}</p>
    <div className="dm-list">{DIET_MEALS.map(({ id, name, time }) => {
      const on = state.meals.includes(id)
      return <button key={id} className="dm-meal" role="switch" aria-checked={on} onClick={() => change(toggleMeal(state, id))}>
        <span className="n"><b>{name}</b><span className="dm-sub">{time}</span></span>{on && <span className="k">{fmt(r10(targets.calories * share[id]))} kcal</span>}<span className={`sw${on ? ' on' : ''}`} aria-hidden="true"><span className="knob" /></span>
      </button>
    })}</div>
  </>
}

const NUTRIENTS = [['calories', 'Calories', ''], ['protein', 'Protein', ' g'], ['carbs', 'Carbs', ' g'], ['fat', 'Fat', ' g'], ['fibre', 'Fibre', ' g']]
// Something on this day is pointed out below.
const doubtful = ({ check }) => check.over.length > 0 || check.caloriesOver > 0 || check.caloriesShort > 0 || check.proteinShort > 0
// usual: the meals of a workout day, beside those of a rest day.
function DayPage({ data, state, name, targets, title, plan, check, openMeal, day: kind, usual, other, onDay }) {
  const { foods, answers } = data, before = slot => usual?.find(entry => entry.slot === slot)?.items
  // What has no food on workout days has none on rest days either, and food is added there.
  const empty = plan.filter(entry => !entry.items.length && (!usual || before(entry.slot)?.length))
  const day = totalOf(plan), { low, over, caloriesOver, caloriesShort, proteinShort } = check
  const smaller = entry => entry.items.flatMap(item => { const full = before(entry.slot)?.find(({ foodId }) => foodId === item.foodId); return full && full.count !== item.count ? [`${capital(shortName(foods, item.foodId))}: ${half(item.count)} instead of ${half(full.count)}`] : [] })
  return <>
    <Title title={title}>{name}’s day</Title>
    {kind && <Choices label="Kind of day" options={[{ id: 'workout', label: 'Workout day' }, { id: 'rest', label: 'Rest day' }]} value={kind} onChange={onDay} />}
    {other && (doubtful(other) || (usual && usual.some(entry => !entry.items.length))) && <Say tone="warn">Look at the {kind === 'rest' ? 'workout' : 'rest'} day too. Something there needs a change.</Say>}
    <div className="dm-sum">{NUTRIENTS.filter(([key]) => targets[key] > 0).map(([key, label, unit]) =>
      <div key={key}><span>{label}</span><span className="dm-track" aria-hidden="true"><i className={low[key] ? 'off' : ''} style={{ width: `${Math.min(100, day[key] / targets[key] * 100)}%` }} /></span><span><b>{fmt(day[key])}</b> of {fmt(targets[key])}{unit}</span></div>)}</div>
    {answers.otherAllergy && <Say tone="warn">{name} also wrote this allergy: <b>{answers.otherAllergy}</b>. The app cannot check it, so look at each meal yourself.</Say>}
    {empty.length > 0 && <Say tone="warn"><b>{listed(empty.map(entry => entry.name))}: no food.</b> {kind === 'rest' ? 'It is left out on rest days.' : 'A meal without food is not sent.'} Tap it to add some.</Say>}
    {caloriesOver > 0 && <Say tone="warn"><b>{fmt(caloriesOver)} kcal over.</b> Tap a meal and make a serving smaller.</Say>}
    {caloriesShort > 0 && <Say tone="warn"><b>{fmt(caloriesShort)} kcal short.</b> Tap a meal and make a serving bigger.</Say>}
    {over.map(({ key, grams }) => <Say tone="warn" key={key}><b>{grams} g of {key} over the doctor’s number.</b> Tap a meal and make a serving smaller.</Say>)}
    {proteinShort > 0 && <Say tone="warn"><b>{proteinShort} g of protein short.</b> Tap a meal and add {proteinHint(foods, state)}.</Say>}
    <div className="dm-list">{plan.map(entry => <button className="dm-meal" key={entry.slot} onClick={() => openMeal(entry.slot)}>
      <span className="n"><b>{entry.name}</b><span className="dm-sub">{entry.items.length ? lineOf(foods, entry.items) : kind === 'rest' ? 'Not on rest days' : 'Nothing fits. Tap to add food'}</span>{smaller(entry).map(line => <span className="dm-less" key={line}>{line}</span>)}</span><span className="k">{fmt(r10(entry.nutrition.calories))} kcal</span><Icon name="chevronRight" />
    </button>)}</div>
    <p className="dm-sub">Calories are estimates. Home cooking differs.</p>
  </>
}

// usual: the meals of a workout day, when this is one of a rest day.
function MealPage({ data, state, change, targets, title, meal, plan, day, usual }) {
  const { foods, answers } = data, now = plan.find(entry => entry.slot === meal.id), share = shareOf(state)[meal.id]
  const closed = usual && !usual.find(entry => entry.slot === meal.id).items.length, others = closed ? [] : offersFor(foods, answers, state, meal.id)
  const head = ({ items, nutrition }) => <><span className="dm-dot" aria-hidden="true" /><span className="n"><b>{titleOf(foods, items)}</b><span className="dm-sub">{fmt(r10(nutrition.calories))} kcal, {Math.round(nutrition.protein)} g protein</span></span></>
  const add = () => useUI.getState().openSheet(close => <FoodSheet {...{ foods, state, close }} onPick={id => change(addFood(foods, answers, state, meal.id, id))} />)
  // With its last piece a food leaves the list, and the button that was used with it.
  const less = i => {
    const near = now.items[i + 1] || now.items[i - 1]
    change(changeCount(foods, answers, state, meal.id, i, -1))
    keepFocus(...(near ? [`[data-food="${near.foodId}"] button`] : []), '.dm-add')
  }
  return <>
    <Title title={title}>{meal.name}{day === 'rest' && ' on rest days'}</Title>
    {day && <p className="dm-sub">{day === 'rest' ? 'What you change here counts on rest days only.' : 'Rest days follow what you change here, with smaller servings.'}</p>}
    <p className="dm-sub">Aim for about {fmt(r10(targets.calories * share))} kcal and {Math.round(targets.protein * share)} g of protein.</p>
    {now.items.length ? <div className="dm-offer on"><div className="dm-offer-head">{head(now)}</div>
      {now.items.map((item, i) => { const label = shortName(foods, item.foodId); return <div className="dm-item" key={item.foodId} data-food={item.foodId}>
        <span className="n">{capital(label)}<small>{unitName(item)}, {Math.round(item.grams)} g</small></span>
        <span className="dm-step"><button aria-label={`Less ${label}`} onClick={() => less(i)}><Icon name="minus" /></button><output>{half(item.count)}</output>
          <button aria-label={`More ${label}`} disabled={item.count >= 9} onClick={() => change(changeCount(foods, answers, state, meal.id, i, 1))}><Icon name="plus" /></button></span>
      </div> })}
      <button className="dm-link dm-add" onClick={add}><Icon name="plus" />Add a food</button></div>
      : closed ? <Say>This meal has no food on workout days. Add it there, then rest days follow.</Say>
        : <><Say>{day === 'rest' ? 'This meal is left out on rest days.' : 'No suggestion fits what is left out.'}</Say><Button className="dm-add" onClick={add}>Add a food</Button></>}
    {others.length > 0 && <><div className="dm-label">Or pick another</div><div className="dm-list">{others.map(offer =>
      <button className="dm-offer dm-offer-head" key={offer.id} onClick={() => change(pickOffer(state, meal.id, offer))}>{head(offer)}</button>)}</div></>}
  </>
}
