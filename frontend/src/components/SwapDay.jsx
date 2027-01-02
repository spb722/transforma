// One's own plan, without a trainer: two days trade places, and another workout for today while one is open. The rules are in lib/own-swap.js.
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { daysToSwap, mustAsk, routineOn, swapDays } from '../lib/own-swap.js'
import { weekRows } from '../lib/own-week.js'
import { setsDoneActive } from '../lib/history.js'
import { DAYN, fmtDate, todayISO } from '../lib/format.js'
import { keepFocus } from '../lib/focus.js'
import { t } from '../lib/i18n.js'
import { confirmSheet, dayAssignSheet, dayOverrideSheet, leaveWorkout } from '../sheets.jsx'
import { DayOf, Head } from './coaching/SwapDays.jsx'
import Icon from './Icon.jsx'

const S = () => useStore.getState().S
// Never broken over two lines.
const dateOf = iso => fmtDate(iso, true).replaceAll(' ', '\u00a0')
const weekdayOf = iso => new Date(`${iso}T12:00:00`).getDay()

/* `apply` gives the date `iso` the workout `routineId`, or rest without one. When that is today and another workout is open, the
   person says first what happens to the open one: it stays and nothing changes, or it ends and `apply` runs. */
export function changeToday(iso, routineId, apply) {
  const st = S(), open = st.active
  if (!mustAsk(st, iso, routineId)) return apply()
  const done = setsDoneActive(open), name = st.routines.find(routine => routine.id === routineId)?.name
  confirmSheet({
    title: t('{0} is already started', open.name),
    message: done ? t('The sets you did are saved in your history.') : t('You did no sets yet, so nothing gets lost.'),
    confirmText: t('Keep going with {0}', open.name),
    cancelText: name ? t(done ? 'Save and switch to {0}' : 'Switch to {0}', name) : done ? t('Save and rest today') : t('Rest today'),
    onCancel: () => {
      // Another device can have ended it meanwhile. One that was started there since then is asked about as well.
      if (S().active?.id !== open.id) changeToday(iso, routineId, apply)
      else if (leaveWorkout()) apply()
    }
  })
}

// Says what is on these dates now.
function say(dates, action) {
  const now = dates.map(iso => [routineOn(S(), iso), iso]).filter(([routine]) => routine)
  useUI.getState().toast(now.map(([{ name }, iso]) => t('{0} planned for {1}', name, dateOf(iso))).join('\u00a0· '), action)
  keepFocus('[data-swap]', '.now-card button')
}
// `from` and `to` as in daysToSwap: { iso, routine }.
function trade(from, to) {
  const dates = [from.iso, to.iso].sort(), today = todayISO(), { user } = useStore.getState()
  const change = (forToday, apply) => (dates.includes(today) ? changeToday(today, forToday?.id, apply) : apply())
  change(from.iso === today ? to.routine : from.routine, () => {
    const before = S()
    useStore.getState().update(s => {
      // As the person saw them: a workout that was saved just now can have given a later date another one.
      for (const { iso, routine } of [from, to]) s.dayPlan[iso] = routine?.id || 'rest'
      swapDays(s, from.iso, to.iso)
    })
    // Undo is for these dates only. What was changed anywhere else since then stays.
    const undo = () => useStore.getState().update(s => {
      for (const iso of dates) { if (before.dayPlan[iso] === undefined) delete s.dayPlan[iso]; else s.dayPlan[iso] = before.dayPlan[iso] }
      for (const { id, ex } of before.routines) ex?.forEach((e, i) => {
        const now = dates.includes(e.once?.d) && s.routines.find(routine => routine.id === id)?.ex[i]
        if (now?.once && now.id === e.id) now.once = { ...now.once, d: e.once.d }
      })
    })
    say(dates, { label: t('Undo'), run: () => {
      if (useStore.getState().user?.id === user?.id) change(routineOn(before, today), () => { undo(); say(dates) })
    } })
  })
}

function SwapDay({ iso, everyWeek, close }) {
  const st = useStore(s => s.S), routine = routineOn(st, iso), days = daysToSwap(st, iso), date = dateOf(iso)
  const weekday = weekdayOf(iso), pick = open => () => { close(); open() }
  return <>
    <Head title={routine ? t('Swap {0}', routine.name) : date} close={close} />
    {days.length > 0 && <>
      <p className="muted">{routine ? t('It is on {0} now. Which day should it trade places with?', date) : t('Choose the workout you want to do on this day.')}</p>
      <div className="swap-list">{days.map(day => <button type="button" key={day.iso} className="swap-day" onClick={pick(() => trade({ iso, routine }, day))}>
        <DayOf date={day.iso} />
        <span className={'swap-name' + (day.routine ? '' : ' muted')}>{day.routine ? day.routine.name : t('Rest')}
          <small>{routine && day.routine ? t('{0} moves to {1}', routine.name, dateOf(day.iso)) : t('{0} is then a rest day', routine ? date : dateOf(day.iso))}</small></span>
        <Icon name="swap" />
      </button>)}</div>
      <p className="small muted">{t('Only these two days change.')}</p>
    </>}
    <div className="swap-list">
      <button type="button" className="swap-day" onClick={pick(() => dayOverrideSheet(iso))}><span className="swap-name">{t('Choose another workout')}</span><Icon name="chevronRight" /></button>
      {/* The days of a ready-made plan are changed on their own page. */}
      {everyWeek && !weekRows(st).find(row => row.day === weekday).ofPlan && <button type="button" className="swap-day" onClick={pick(() => dayAssignSheet(weekday))}>
        <span className="swap-name">{t('Choose a workout for every week')}<small>{t(DAYN[weekday])}</small></span><Icon name="chevronRight" /></button>}
    </div>
  </>
}
/* The sheet that swaps the date `iso` with another day. `everyWeek`: it also leads to the sheet that puts one's own workout on
   this weekday for every week. With nothing to offer but one's own workouts it is the sheet of the day. */
export function openSwapDay(iso, { everyWeek = false } = {}) {
  useUI.setState({ toastMsg: '', toastAction: null })                  // the message of the last swap would lie over the days
  if (everyWeek || daysToSwap(S(), iso).length) useUI.getState().openSheet(close => <SwapDay iso={iso} everyWeek={everyWeek} close={close} />)
  else dayOverrideSheet(iso)
}
