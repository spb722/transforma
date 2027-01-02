import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { keepFocus } from '../lib/focus.js'
import { exOr } from '../lib/exercises.js'
import { edited, placeOf } from '../lib/exercise-edit.js'
import { DAYN, isoOf } from '../lib/format.js'
import { cleanupSg, doneOn, exLine } from '../lib/history.js'
import { dateLocale, t } from '../lib/i18n.js'
import { backTo } from '../lib/nav.js'
import { daysToSwap, routineOn, standIn } from '../lib/own-swap.js'
import { weekRows } from '../lib/own-week.js'
import { exercisesFor, programState } from '../lib/ready-plans.js'
import { useToday } from '../lib/use-today.js'
import { dayAssignSheet, exConfigSheet, exercisePicker, workoutDetailSheet } from '../sheets.jsx'
import { aboutWorkout } from '../components/HomeProgram.jsx'
import { Thumb } from '../components/Media.jsx'
import { openSwapDay } from '../components/SwapDay.jsx'
import { changedElsewhere, onlyOn, standInSheet, swapSheet } from '../components/SwapExercise.jsx'
import { BackButton, Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { PlanRow } from './ReadyPlans.jsx'

// The workout of one date: /plan/day/2027-01-04.
export default function PlanDay() {
  const nav = useNavigate(), { iso } = useParams(), S = useStore(s => s.S), update = useStore(s => s.update), today = useToday()
  const date = new Date(`${iso}T12:00:00`), routine = isoOf(date) === iso ? routineOn(S, iso) : null
  // A rest day by now, or the workout was deleted. `backTo` takes a second call within a moment for a second tap, so it is asked again.
  useEffect(() => {
    if (routine) return
    const leave = () => backTo('/plan', { replace: true }), again = setTimeout(leave, 450)
    leave()
    return () => { clearTimeout(again); keepFocus(`[data-date="${iso}"]`, '.swap-day') }
  }, [!routine])
  if (!routine) return null

  // An open workout is changed on its own page: here it would count from the next time on, and look as if it counted now.
  const open = iso === today && S.active?.routineId === routine.id, done = !open && doneOn(S, iso, routine), fixed = open || done
  const weekday = date.getDay(), free = programState(S, today) && !weekRows(S).find(row => row.day === weekday).ofPlan
  const list = exercisesFor(S, routine, iso), { id } = routine
  const edit = fn => update(s => { const ex = s.routines.find(one => one.id === id)?.ex; if (ex) { fn(ex); cleanupSg(ex) } })
  const change = (at, fn) => {
    let now = -1
    edit(ex => { now = placeOf(ex, routine.ex[at], at); if (now >= 0) fn(ex, now) })
    if (now < 0) useUI.getState().toast(changedElsewhere())
  }
  // The page is about one date, and these numbers are for every week. In a lighter week, or a phase, the date has other ones than the sheet.
  const ofPlan = programState(S, today) && Object.values(S.program.routines).includes(id)
  const note = at => cfg => {
    const ex = [...routine.ex]; ex[at] = { ...ex[at], ...cfg }
    const { sets } = exercisesFor(S, { ...routine, ex }, iso)[at]
    return [t(ofPlan ? 'This changes every week of the plan.' : 'This changes every week.'), cfg.sets > 0 && sets !== cfg.sets && t('Sets this week: {0}', sets)].filter(Boolean).join(' ')
  }
  const tap = at => {
    const was = routine.ex[at]
    if (standIn(was, iso)) return standInSheet({ routine, at, iso })
    exConfigSheet(exOr(was.id), was, cfg => change(at, (ex, now) => { ex[now] = edited(ex[now], cfg) }), () => change(at, (ex, now) => { ex.splice(now, 1) }), routine, undefined,
      cfg => swapSheet({ routine, at, iso, cfg, day: today }), note(at))
  }
  const add = () => {
    const picker = exercisePicker(ex => exConfigSheet(ex, null, cfg => { edit(all => { all.push({ id: ex.id, ...cfg }) }); picker.close() }, null, routine, undefined, undefined, cfg => note(routine.ex.length)({ id: ex.id, ...cfg })))
  }
  const Tag = fixed ? 'div' : 'button'
  return <div className="narrow">
    <BackButton label={t('Back')} onClick={() => window.history.state?.idx > 0 ? nav(-1) : nav('/plan', { replace: true })} />
    <div className="hdr"><div>
      <div className="sub">{date.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}{iso === today && ' · ' + t('Today')}</div>
      <h1>{routine.name}</h1>
      <div className="sub">{done ? t('Done') : aboutWorkout(S, routine, iso)}</div>
    </div></div>

    {done ? <Button variant="secondary" onClick={() => workoutDetailSheet(done)}>{t('See what you did')}</Button> : <>
      {open && <Button variant="primary" onClick={() => nav('/workout')}>{t('Continue workout')}</Button>}
      {open && <div style={{ height: 8 }} />}
      {daysToSwap(S, iso).length > 0 && <Button variant="secondary" icon="swap" data-swap="" onClick={() => openSwapDay(iso)}>{t('Swap day')}</Button>}
      {list.length > 0 && <>
        <h2 className="sect-t" style={{ marginTop: 26 }}>{t('Exercises in this workout')}</h2>
        <div className="list">{list.map((e, at) => {
          const ex = exOr(e.id), paired = e.sg && list[at + 1]?.sg === e.sg
          return <Tag key={at} className="item" {...(!fixed && { onClick: () => tap(at) })}>
            <Thumb ex={ex} />
            <div className="grow">
              <div className="tt capitalize">{ex.n}</div>
              <div className="ss">{exLine({ ...e, ...(e.repsMin < e.reps && { reps: `${e.repsMin}–${e.reps}` }) }, S.unit)}</div>
              {paired && <div className="ss">{t('Then the next one without a rest')}</div>}
              {standIn(routine.ex[at], iso) && <span className="tag" style={{ marginTop: 6 }}>{onlyOn(iso)}</span>}
            </div>
            {!fixed && <Icon name="chevronRight" className="chev" />}
          </Tag>
        })}</div>
        {!fixed && <p className="muted" style={{ margin: '12px 2px 16px', fontSize: 15 }}>{t('Tap an exercise to swap it, or to change its sets and reps.')}</p>}
      </>}
      {!fixed && <Button variant="secondary" icon="plus" onClick={add}>{t('Add exercise')}</Button>}
    </>}
    <div className="plans-list" style={{ marginTop: 16 }}>
      <PlanRow title={t('Edit workout')} onClick={() => nav('/plan/r/' + id, { state: { from: '/plan/day/' + iso } })} />
      {/* The days of a ready-made plan have a page of their own. */}
      {free && <PlanRow title={t('Choose a workout for every week')} sub={t(DAYN[weekday])} onClick={() => dayAssignSheet(weekday)} />}
    </div>
  </div>
}
