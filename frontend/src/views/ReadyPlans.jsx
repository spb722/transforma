import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { useUI } from '../store/useUI.js'
import { hasActiveCoachPlan } from '../lib/coaching/schedule.js'
import { coachingApi } from '../lib/coaching/api.js'
import { EXIDX, exOr } from '../lib/exercises.js'
import { LIFTS } from '../lib/lifts3d.js'
import { exCount, isoOf, todayISO, unitWord } from '../lib/format.js'
import { effectiveRoutineId } from '../lib/history.js'
import { dateLocale, t } from '../lib/i18n.js'
import { usePlans } from '../lib/plans-file.js'
import { beginPlan, endPlan, otherDays } from '../lib/own-week.js'
import { FILTERS, GOALS, LEVELS, PLACES, differences, programState, rank, swapExercise, swapsFor } from '../lib/ready-plans.js'
import { confirmSheet } from '../sheets.jsx'
import { Options } from '../components/SwapExercise.jsx'
import Icon from '../components/Icon.jsx'
import { Button, Skeleton, Segmented, BackButton } from '../components/ui.jsx'
import Plate, { Ring, plateWord } from '../components/Plate.jsx'
import { vibrate } from '../lib/sound.js'
import { askToKeep } from './Login.jsx'
import { FirstDays, findsWeights } from '../components/HomeProgram.jsx'
import './ready-plans.css'

const DAY_COUNTS = [[2, 'Enough to get stronger'], [3, 'Fits most people'], [4, 'If you already train every week'], [5, 'For people who love it'], [6, 'Only with a lot of experience']]
// The answers inside the sentence "It fits you: ...".
const MINE = { gym: 'in a gym', dumbbells: 'at home with dumbbells', none: 'at home without weights',
  new: 'new to training', beginner: 'less than 6 months of training', intermediate: '6 months to 2 years of training', advanced: 'more than 2 years of training' }
const MADE_FOR = { beginner: 'people who know the main exercises', intermediate: 'people who have trained for at least 6 months', advanced: 'people who have trained for more than 2 years' }
const WEEK = [1, 2, 3, 4, 5, 6, 7]
const find = (list, id) => list.find(item => item.id === id)
const change = fn => useStore.getState().update(fn)
const toast = words => useUI.getState().toast(words)

export const listed = parts => new Intl.ListFormat(dateLocale(), { type: 'conjunction' }).format(parts)
// 1 is Monday, 7 is Sunday; the first of January 2024 was a Monday.
const dayName = day => new Date(2024, 0, day, 12).toLocaleDateString(dateLocale(), { weekday: 'short' })
// In a circle there is no room for a whole word, which is what Portuguese gives.
const roundDay = day => dayName(day).replace(/^(\p{Script=Latin}{3})\p{Script=Latin}{2,}$/u, '$1')
const many = (n, one, more) => t(n === 1 ? one : more, n)
const dayCount = n => many(n, '{0} day', '{0} days')

// The answers so far. Whatever else is in the data counts as no answer.
export function answersOf(S) {
  const { level, place, days } = S.planAnswers || {}
  return { level: find(LEVELS, level) ? level : null, place: find(PLACES, place) ? place : null, days: DAY_COUNTS.some(([n]) => n === days) ? days : null }
}
// The days of the plan that runs. The data says 0 for Sunday, the screens say 7.
export const daysOf = S => Object.keys(S.week).filter(day => Object.values(S.program.routines).includes(S.week[day])).map(day => +day || 7).sort((a, b) => a - b)
const usualDays = plan => Object.keys(plan.week).map(Number).sort((a, b) => a - b)
const later = (iso, days) => { const date = new Date(`${iso}T12:00:00`); date.setDate(date.getDate() + days); return isoOf(date) }
const weekdayOf = iso => new Date(`${iso}T12:00:00`).getDay()
const mondayOf = iso => later(iso, -((weekdayOf(iso) + 6) % 7))
// The letter that stands for a workout in the days and in the list.
export const letterOf = (ids, id) => ids.length < 2 ? '•' : String.fromCharCode(65 + ids.indexOf(id))

/* ---- parts ---- */
// `title` is the heading of the page unless the page has a bigger one, which it then gives as `heading`.
function Page({ title, sub, heading, note, side, above, atEnd, foot, className = '', children }) {
  const nav = useNavigate(), top = useRef(null)
  useEffect(() => { top.current?.focus({ preventScroll: true }) }, [heading])
  const Title = heading ? 'p' : 'h1'
  return <div className={'narrow details plans ' + className}>
    <BackButton label={t('Back')} onClick={() => window.history.state?.idx > 0 ? nav(-1) : nav('/home', { replace: true })} />
    <header className="details-bar">
      {title && <Title {...(!heading && { ref: top, tabIndex: -1 })}>{title}{sub && <small>{sub}</small>}</Title>}
      {side}
    </header>
    {above}
    {heading && <div><h1 ref={top} tabIndex={-1}>{heading}</h1>{note && <p className="details-sub">{note}</p>}</div>}
    {children}
    {foot && <footer className={'details-foot' + (atEnd ? ' at-end' : '')}>{foot}</footer>}
  </div>
}
export const PlanRow = ({ title, sub, icon = 'chevronRight', tag, value, children, ...rest }) => <button className="plans-row" {...rest}>
  <span><b>{title}</b>{sub && <small>{sub}</small>}{children}</span>{tag && <span className="tag">{tag}</span>}{value && <b>{value}</b>}{icon && <Icon name={icon} />}
</button>
const Part = ({ title, children }) => <section className="plans-part"><h2>{title}</h2>{children}</section>
const Warn = ({ id, children }) => <p id={id} className="plans-warn"><Icon name="warning" /><span>{children}</span></p>
const Facts = ({ plan }) => <div className="plans-facts">
  <div><b>{plan.weeks}</b>{unitWord(plan.weeks, 'week')}</div><div><b>{plan.days}</b>{t('days a week')}</div><div><b>{plan.minutes}</b>{unitWord(plan.minutes, 'minute')}</div>
</div>
const needsOf = plan => plan.place !== 'gym' && plan.needs?.length ? t('You need: {0}.', listed(plan.needs)) : null
const differs = (plan, answers) => differences(plan, answers).map(part => t(...part))

// `level`: the one that is chosen, so a plan of that level does not say it again.
export function PlanCard({ plan, note, level }) {
  const nav = useNavigate()
  return <PlanRow title={plan.name} tag={plan.level !== level && t(find(LEVELS, plan.level).name)} icon={null} onClick={() => nav(`/plans/${plan.id}`)}
    sub={`${dayCount(plan.days)} · ${t('{0} min', plan.minutes)} · ${t('{0} weeks', plan.weeks)} · ${t(find(PLACES, plan.place).name)}`}>{note && <small>{note}</small>}</PlanRow>
}

/* ---- three questions ---- */
export function Questions() {
  const nav = useNavigate(), [params] = useSearchParams(), S = useStore(s => s.S), someone = useStore(s => !!s.user || s.isGuest()), answers = answersOf(S), late = useRef(0)
  const pages = [
    ['level', 'How long have you trained?', LEVELS.map(({ id, label, sub }) => [id, t(label), t(sub)])],
    ['place', 'Where do you train?', PLACES.map(({ id, label, sub }) => [id, t(label), t(sub)])],
    ['days', 'How many days a week?', DAY_COUNTS.map(([n, sub]) => [n, unitWord(n, 'day'), t(sub)])]
  ]
  const open = pages.findIndex(([key]) => answers[key] === null) + 1 || 3                    // no question before the ones ahead of it have an answer
  const step = Math.min(Math.max(1, Math.trunc(params.get('q')) || 1), open), [key, question, choices] = pages[step - 1]
  // The answer is kept at once and seen for a moment before the next question comes. Leaving the page in that moment is stronger.
  useEffect(() => () => clearTimeout(late.current), [step])
  const choose = value => {
    vibrate(10)
    change(s => { s.planAnswers = { ...Object.fromEntries(Object.entries(answers).filter(([, given]) => given !== null)), [key]: value } })
    clearTimeout(late.current)
    late.current = setTimeout(() => nav(step < 3 ? `/plans?q=${step + 1}` : '/plans/match'), 350)
  }
  const skip = () => { useStore.getState().setGuest(true); nav('/home', { replace: true }) }
  return <Page key={step} className="quiz rise" heading={t(question)} note={step === 1 && t('Not sure? Take the lower one.')}
    side={<div className="quiz-steps">{t('{0} of 3', step)}<Ring parts={3} lit={step - (answers[key] === null ? 1 : 0)} /></div>}>
    <div className="answers">{choices.map(([value, title, sub]) => {
      const now = answers[key] === value, number = key === 'days'
      return <button key={value} className={'answer' + (now ? ' on' : '')} aria-pressed={now} aria-label={number ? `${dayCount(value)}. ${sub}` : undefined} onClick={() => choose(value)}>
        {number && <span className="headline">{value}</span>}<span><b>{title}</b><small>{sub}</small></span>{now && <Icon name="check" />}
      </button>
    })}</div>
    {step === 1 && !someone && <Button variant="ghost" className="dim" onClick={skip}>{t('Skip the questions')}</Button>}
  </Page>
}

/* ---- the plan that fits ---- */
// The goal somebody gave in "Your details", asked for as soon as the questions open. Without an answer in two seconds it goes on without.
let asked = { of: null, goal: null }
function askGoal(user) {
  if (!user) return Promise.resolve(null)
  if (asked.of !== user.id) {
    const of = user.id
    asked = { of, goal: Promise.race([coachingApi('/details').then(data => data.details?.answers?.goal), new Promise(done => setTimeout(done, 2000))])
      .then(goal => find(GOALS, goal) ? goal : null, () => null).then(goal => { if (!goal && asked.of === of) asked = { of: null }; return goal }) }
  }
  return asked.goal
}

// Goes on to the days of a plan. Another one that runs is only replaced after a question.
function useChoose(plan) {
  const nav = useNavigate(), S = useStore(s => s.S)
  return () => {
    const now = programState(S, todayISO()), start = () => nav(`/plans/start?id=${plan.id}`)
    if (!now || now.state === 'done') return start()
    if (S.program.id === plan.id) return nav('/plans/days')
    confirmSheet({ title: t('Change to {0}?', plan.name), message: t('It takes the place of {0}. Your workouts and weights are kept.', S.program.name),
      confirmText: t('Change my plan'), cancelText: t('Keep the old one'), onConfirm: start })
  }
}

// `own` is the goal from "Your details", if there is one.
export function Match({ plans, goal, own }) {
  const nav = useNavigate(), S = useStore(s => s.S), answers = { ...answersOf(S), goal }
  const best = answers.level && answers.place && answers.days && rank(plans, answers)[0], choose = useChoose(best)
  if (!best) return <Navigate to="/plans" replace />
  const missing = differs(best, answers)
  return <Page className="match rise" heading={best.name} foot={<Button variant="primary" onClick={choose}>{t('Choose my days')}</Button>}
    above={<><Plate size={272} parts={best.weeks} lit={1} light land word={plateWord(best.weeks, unitWord(best.weeks, 'week'))} /><p className="match-over">{missing.length ? t('The closest plan we have') : t('Your plan')}</p></>}>
    <p className="details-sub">{missing.length ? t('Different from your answers: {0}.', listed(missing))
      : t('It fits you: {0}.', listed([t(MINE[answers.place]), t('{0} days a week', answers.days), t(MINE[answers.level])]))}{needsOf(best) && ' ' + needsOf(best)}</p>
    <Facts plan={best} />
    <div className="plans-list">
      <PlanRow title={t('See every exercise')} onClick={() => nav(`/plans/${best.id}`)} />
      <PlanRow title={t('Other plans and goals')} onClick={() => nav(`/plans/other?goal=${goal}`)} />
    </div>
  </Page>
}

export function Other({ plans, goal, own }) {
  const nav = useNavigate(), S = useStore(s => s.S), answers = { ...answersOf(S), goal }
  if (!answers.level || !answers.place || !answers.days) return <Navigate to="/plans" replace />
  const goals = () => useUI.getState().openSheet(close => <>
    <h3>{t('What is your goal?')}</h3>
    <div className="plans-list">{GOALS.map(({ id, label }) => <PlanRow key={id} title={t(label)} icon={goal === id ? 'check' : null} aria-current={goal === id || undefined}
      onClick={() => { close(); nav(`/plans/match?goal=${id}`) }} />)}</div>
    <div style={{ height: 12 }} /><Button onClick={close}>{t('Close')}</Button>
  </>)
  return <Page title={t('Other plans and goals')}>
    <p className="details-sub">{[t(find(LEVELS, answers.level).name), t(find(PLACES, answers.place).name), dayCount(answers.days), t(find(GOALS, goal).label)].join(' · ')}</p>
    <Part title={t('These could fit too')}><div className="plans-list">{rank(plans, answers).slice(1, 3).map(plan => {
      const not = differs(plan, answers)
      return <PlanCard key={plan.id} plan={plan} level={answers.level} note={not.length > 0 && t('Different: {0}', listed(not))} />
    })}</div></Part>
    <div className="plans-list">
      <PlanRow title={t('Goal: {0}', t(find(GOALS, goal).label))} sub={goal === own ? t('From your details. Tap to change') : t('Tap to change')} onClick={goals} />
      <PlanRow title={t('Change my answers')} onClick={() => nav('/plans')} />
      <PlanRow title={t('See all {0} plans', plans.length)} onClick={() => nav('/plans/all')} />
    </div>
  </Page>
}
function MatchPage({ plans, Shown = Match }) {
  const user = useStore(s => s.user), [params] = useSearchParams(), [own, setOwn] = useState()
  useEffect(() => { let here = true; askGoal(user).then(goal => here && setOwn(goal)); return () => { here = false } }, [user?.id])
  const chosen = find(GOALS, params.get('goal'))?.id
  if (!chosen && own === undefined) return <Loading />
  return <Shown plans={plans} goal={chosen || own || 'fit'} own={own} />
}

/* ---- all plans ---- */
export function AllPlans({ plans }) {
  const [params, setParams] = useSearchParams(), S = useStore(s => s.S)
  const level = params.get('level') || answersOf(S).level || 'all', kind = params.get('kind') || 'all'
  const show = next => setParams({ level, kind, ...next }, { replace: true })
  const order = plan => LEVELS.findIndex(item => item.id === plan.level) * 10 + plan.days
  const left = plans.filter(plan => (level === 'all' || plan.level === level) && (find(FILTERS, kind)?.fits(plan) ?? true)).sort((a, b) => order(a) - order(b))
  const top = useRef(null)
  useEffect(() => { for (const chip of top.current.querySelectorAll('.chip.on')) chip.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [])
  const chips = (words, now, key, choices) => <div className="chips" role="group" aria-label={words}>
    {choices.map(({ id, name, label }) => <button key={id} className={'chip' + (now === id ? ' on' : '')} aria-pressed={now === id} onClick={() => show({ [key]: id })}>{t(name || label)}</button>)}
  </div>
  return <Page title={t('All plans')}>
    <div ref={top} className="plans-filters">
      {chips(t('Level'), level, 'level', [{ id: 'all', name: 'All levels' }, ...LEVELS])}
      {chips(t('Kind of plan'), kind, 'kind', FILTERS)}
    </div>
    <p className="details-sub" role="status">{many(left.length, '{0} plan', '{0} plans')}</p>
    {left.length ? <div className="plans-list">{left.map(plan => <PlanCard key={plan.id} plan={plan} level={level} note={plan.short} />)}</div>
      : <div className="card plans-part"><h2>{t('No plan like this yet')}</h2><p className="details-sub">{t('Take away one filter to see more.')}</p><Button onClick={() => show({ level: 'all', kind: 'all' })}>{t('Show all plans')}</Button></div>}
  </Page>
}

/* ---- one plan ---- */
const setsText = ex => ex.mode === 'time' ? `${ex.sets} × ${t('{0} s', ex.sec)}` : ex.mode === 'cardio' ? t('{0} min', ex.min) : `${ex.sets} × ${ex.repsMin ? `${ex.repsMin}–${ex.reps}` : ex.reps}`

// `swap` gives what a tap on an exercise does, or nothing for one without a similar one.
function Exercises({ list, swap }) {
  return <div className="plans-list">{list.map((ex, i) => {
    const { n: name } = exOr(ex.id), onSwap = swap?.(i), pair = ex.sg != null && list[i + 1]?.sg === ex.sg, Tag = onSwap ? 'button' : 'div'
    return <Tag key={i} className="plans-ex" {...(onSwap && { onClick: onSwap, 'aria-label': `${t('Swap {0}', name)}, ${setsText(ex)}` })}>
      <span>{name}{!swap && LIFTS[ex.id] && <small>{t('3D lesson')}</small>}{pair && <small>{t('Then the next one without a rest')}</small>}</span>
      <b>{setsText(ex)}</b>{onSwap && <Icon name="swap" />}
    </Tag>
  })}</div>
}
function Fold({ title, sub, open, children }) {
  const [shown, setShown] = useState(!!open)
  return <><PlanRow title={title} sub={sub} icon={shown ? 'chevronUp' : 'chevronDown'} aria-expanded={shown} onClick={() => setShown(!shown)} />{shown && children}</>
}
const Days = ({ of }) => <div className="plans-days">{WEEK.map(day => <span key={day} className={of(day) ? 'on' : ''}>{roundDay(day)}<span>{of(day) || '–'}</span></span>)}</div>

/* `mine` is there for the plan that runs: { keys, day, swap, below }. `keys` are its workouts, also a deleted one, so that the letters stay; `day` gives the workout of a day of this week, `swap` gives what opens the
   exercises to swap for, if there are any, `below` are the ways to change it. Some parts are missing when the plan is not in the file any more. */
export function OnePlan({ plan, mine }) {
  const nav = useNavigate(), S = useStore(s => s.S), user = answersOf(S).level
  const rank = level => LEVELS.findIndex(item => item.id === level), hard = user && rank(plan.level) > rank(user)
  const keys = mine?.keys || plan.routines.map(routine => routine.id), letter = key => key ? letterOf(keys, key) : null
  const choose = useChoose(plan)
  return <Page title={mine ? t('My plan') : t('Workout plan')} heading={plan.name}
    note={plan.level && [t(find(LEVELS, plan.level).name), t(find(PLACES, plan.place).name), plan.goals.map(goal => t(find(GOALS, goal).label)).join(', ')].join(' · ')}
    foot={!mine && <Button variant="primary" onClick={choose}>{t('Choose this plan')}</Button>}>
    {plan.short && <p className="plans-text">{plan.short}</p>}
    {mine?.above}
    <Facts plan={plan} />
    {hard && !mine && <Warn>{t('This plan is made for {0}. An easier one often brings you further.', t(MADE_FOR[plan.level]))}</Warn>}
    {needsOf(plan) && <p className="plans-warn">{needsOf(plan)}</p>}
    <Part title={t('Your week')}><Days of={day => letter(mine ? mine.day(day) : plan.week[day])} />
      {plan.alternate && <p className="details-sub">{t('The workouts take turns, so next week starts with the other one.')}</p>}</Part>
    <Part title={t('The workouts')}>
      <div className="plans-list">{plan.routines.map((routine, i) => <Fold key={routine.id} open={!i} title={`${keys.length > 1 ? `${letter(routine.id)}. ` : ''}${routine.name}`} sub={exCount(routine.ex.length)}>
        <Exercises list={routine.ex} swap={mine && (at => mine.swap(routine, at))} />
        {mine && <PlanRow title={t('Edit workout')} onClick={() => nav('/plan/r/' + routine.real, { state: { from: '/plans/mine' } })} />}</Fold>)}</div>
      {mine && plan.routines.some(routine => routine.ex.some((_, at) => mine.swap(routine, at))) && <p className="details-sub">{t('Tap an exercise to swap it for a similar one.')}</p>}
    </Part>
    {plan.expect && <Part title={t('What you can expect')}><div className="plans-list plans-when">{plan.expect.map(({ when, say }) => <div key={when}><b>{when}</b>{say}</div>)}</div></Part>}
    <Part title={t('How it goes on')}>
      <div className="plans-list plans-when">{plan.phases.map(({ weeks: [from, to], name, say }) => <div key={from}><b>{from === to ? t('Week {0}', from) : t('Weeks {0} to {1}', from, to)}: {name}</b>{say}</div>)}</div>
      {plan.lighter.length > 0 && <p className="details-sub">{t(plan.lighter.length === 1 ? 'Lighter week: {0}. About half the sets, so that your body can rest.' : 'Lighter weeks: {0}. About half the sets, so that your body can rest.', listed(plan.lighter.map(String)))}</p>}
    </Part>
    {plan.notFor?.length > 0 && <Part title={t('Choose another plan if you have')}><ul className="plans-dots">{plan.notFor.map(line => <li key={line}>{line}</li>)}</ul></Part>}
    {plan.basedOn && <div className="plans-list"><Fold title={t('Where this comes from')} sub={many(plan.basedOn.length, '{0} source', '{0} sources')}>
      <div className="plans-list plans-when plans-src">{plan.basedOn.map(({ title, what, url }) => <div key={url}><b>{title}</b>{what}<br /><a href={url} target="_blank" rel="noopener noreferrer">{url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}</a></div>)}</div>
    </Fold></div>}
    {mine?.below}
  </Page>
}
function PlanById({ plans }) {
  const { id } = useParams(), S = useStore(s => s.S), plan = find(plans, id), now = programState(S, todayISO())
  if (!plan) return <Navigate to="/plans/all" replace />
  return now && now.state !== 'done' && S.program.id === id ? <Navigate to="/plans/mine" replace /> : <OnePlan plan={plan} />
}

/* ---- days and start ---- */
export function StartPlan({ plans, edit }) {
  const nav = useNavigate(), [params] = useSearchParams(), S = useStore(s => s.S), today = todayISO(), running = programState(S, today)
  const plan = edit ? running && S.program : find(plans, params.get('id')), monday = mondayOf(today) === today
  const [days, setDays] = useState(() => !plan ? [] : running && S.program.id === plan.id ? daysOf(S) : usualDays(plan)), [week, setWeek] = useState(monday)
  if (!plan) return <Navigate to="/plans/all" replace />
  const ready = days.length === plan.days, late = ready && !days.some(day => day >= (weekdayOf(today) || 7)), now = week && !late, tight = plan.days < 4 && days.some(day => days.includes(day % 7 + 1))
  const start = () => {
    change(s => beginPlan(s, plan, { days, start: now ? today : later(mondayOf(today), 7) }))
    useStore.getState().setGuest(true)                       // nothing for somebody with a profile
    nav(askToKeep() ? '/plans/safe' : '/home', { replace: true })
  }
  // The same days again change nothing, also not a day that was swapped.
  const same = edit && String(days) === String(daysOf(S)), swapped = edit && Object.keys(S.dayPlan).some(day => day >= today)
  const keep = () => { if (!same) change(s => otherDays(s, days)); toast(t('Saved')); nav(-1) }
  return <Page title={edit ? t('Change my days') : t('Start the plan')} sub={plan.name} atEnd={!edit}
    heading={t('Which days suit you?')} note={t('Choose {0} days. A free day between two hard ones helps you.', plan.days)}
    foot={<Button variant="primary" disabled={!ready} aria-describedby={edit ? undefined : 'doctor'} onClick={edit ? keep : start}>{edit ? t('Save my days') : t('Start plan')}</Button>}>
    <div className="plans-days tap" role="group" aria-label={t('Training days')}>{WEEK.map(day => {
      const on = days.includes(day)
      return <button key={day} className={on ? 'on' : ''} aria-pressed={on} aria-label={dayName(day)} onClick={() => setDays(on ? days.filter(one => one !== day) : [...days, day].sort((a, b) => a - b))}>{roundDay(day)}</button>
    })}</div>
    <p className="details-sub" role="status">{ready ? listed(days.map(dayName)) : t('{0} of {1} days chosen', days.length, plan.days)}</p>
    {ready && tight && <Warn>{t('Two of these days follow each other. That works too, but a free day between them is better.')}</Warn>}
    {swapped && ready && !same && <p className="details-sub">{t('Swapped days go back to the plan.')}</p>}
    {!edit && <>
      <Part title={t('When do you start?')}><div role="group" aria-label={t('When do you start?')}>
        <Segmented value={now} onChange={setWeek} options={[!late && [true, 'This week'], [false, 'Next Monday']].filter(Boolean).map(([value, label]) => ({ value, label: t(label) }))} />
      </div></Part>
      <Warn id="doctor">{t('Ask your doctor first if you have a heart problem, high blood pressure, diabetes or another long illness, if you have pain, if you are pregnant or if you had an operation not long ago.')}</Warn>
    </>}
  </Page>
}

/* ---- my plan ---- */
export function MyPlan({ plans }) {
  const nav = useNavigate(), S = useStore(s => s.S), today = todayISO(), now = programState(S, today), { program } = S
  if (!now) return <Navigate to="/home" replace />                                // also right after stopping it
  // The copy the person runs counts; only what it leaves out comes from the file.
  const { name, days, weeks, minutes, alternate, lighter, phases } = program, keys = Object.keys(program.routines)
  const routines = keys.map(key => ({ key, real: S.routines.find(one => one.id === program.routines[key]) })).filter(one => one.real)
    .map(({ key, real }) => ({ ...real, id: key, real: real.id }))
  const plan = { ...plans && find(plans, program.id), name, days, weeks, minutes, alternate, lighter, phases, routines }
  // This week while it runs; before the start and after the end the days as they are planned.
  const day = n => { const id = now.state === 'on' ? effectiveRoutineId(S, later(mondayOf(today), n - 1), today) : S.week[n % 7]; return routines.find(one => one.real === id)?.id }
  const stop = () => confirmSheet({ title: t('Stop this plan?'), message: t('Every workout you did is kept. The plan disappears from Home.'), confirmText: t('Keep the plan'), cancelText: t('Stop the plan'),
    onCancel: () => { change(s => endPlan(s)); toast(t('The plan is stopped')); nav('/home', { replace: true }) } })
  const swap = (routine, at) => {
    const options = swapsFor(plans || [], program.id, routine.ex[at], routine.ex.map(one => one.id), EXIDX)
    return options.length > 0 && (() => useUI.getState().openSheet(close => <Options id={routine.ex[at].id} options={options} note={t('This changes every week of the plan.')} close={close}
      onPick={option => { change(s => swapExercise(s, routine.real, at, option)); close(); toast(t('Swapped')) }} />))
  }
  return <OnePlan plan={plan} mine={{
    keys, day, swap,
    above: (now.state === 'soon' || now.week === 1) && findsWeights(S) && <FirstDays />,
    below: <div className="plans-list">
      <PlanRow title={t('Change my days')} sub={listed(daysOf(S).map(dayName))} onClick={() => nav('/plans/days')} />
      <PlanRow title={t('Choose another plan')} sub={t('Your workouts and weights are kept')} onClick={() => nav('/plans/all')} />
      <PlanRow title={t('Stop this plan')} sub={t('Your workouts are kept')} onClick={stop} />
    </div>
  }} />
}

/* ---- the way in ---- */
const Loading = () => <div className="narrow" role="status" aria-label={t('Loading…')} style={{ display: 'grid', gap: 12, paddingTop: 60 }}><Skeleton style={{ height: 28, width: '60%' }} /><Skeleton style={{ height: 160 }} /><Skeleton style={{ height: 60 }} /></div>
const PAGES = { match: MatchPage, other: props => <MatchPage {...props} Shown={Other} />, all: AllPlans, start: StartPlan, days: StartPlan, mine: MyPlan }

export default function ReadyPlans() {
  const { id } = useParams(), user = useStore(s => s.user), trained = useCoachingStore(s => hasActiveCoachPlan(s.ownWorkspace)), { plans, failed } = usePlans()
  const { pathname } = useLocation()
  useEffect(() => { if (pathname === '/plans') asked = { of: null }; askGoal(user) }, [user?.id])
  if (trained) return <Navigate to="/plan" replace />                            // the trainer's plan counts
  if (pathname === '/plans') return <Questions />
  if (id === 'mine' || id === 'days') return failed || plans ? id === 'mine' ? <MyPlan plans={plans} /> : <StartPlan plans={[]} edit /> : <Loading />
  if (failed) return <Page title={t('All plans')}><p className="plans-text" role="alert">{t('Could not load the plans. Check your internet, then try again.')}</p><Button onClick={() => location.reload()}>{t('Try again')}</Button></Page>
  if (!plans) return <Loading />
  const Shown = PAGES[id] || PlanById
  return <Shown plans={plans} />
}
