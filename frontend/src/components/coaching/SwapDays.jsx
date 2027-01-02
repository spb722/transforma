// The client swaps today's workout with one of the next days. What is possible is in lib/coaching/swap.js.
import { useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { ownAssignmentSchedule } from '../../lib/coaching/schedule.js'
import { bringToToday, onDate, todaySwaps, undoOf } from '../../lib/coaching/swap.js'
import { assignedTargetLabel } from '../../lib/coaching/logger.js'
import { dateLocale, t } from '../../lib/i18n.js'
import { keepFocus } from '../../lib/focus.js'
import { fmtDate } from '../../lib/format.js'
import Icon from '../Icon.jsx'

const nameOf = row => row.prescription?.dayName || t('Workout')
const dayPart = (date, part) => new Date(`${date}T12:00:00`).toLocaleDateString(dateLocale(), { [part]: part === 'weekday' ? 'short' : 'numeric' })
export const DayOf = ({ date }) => <span className="swap-date">{dayPart(date, 'weekday')}<b>{dayPart(date, 'day')}</b></span>
const problemOf = error => error.away ? error.message : !error.status || error.status >= 500 ? t('Could not connect. Check your internet, then try again.') : t('Your plan was changed somewhere else. The latest is shown now.')

let sending = false
// Sends it, says what is on today now, and offers to undo it. True when it is done; throws when the same can be tried again.
async function send(swap, today, undo = true) {
  if (sending) return false
  sending = true
  const { toast } = useUI.getState()
  try {
    const saved = await useCoachingStore.getState().swapDays(swap), now = saved.occurrences.find(row => row.scheduledDate === today)
    toast(now ? t('{0} is today.', nameOf(now)) : t('Today is a rest day.'), undo ? { label: t('Undo'), run: () => send(undoOf(swap, saved), today, false).catch(error => toast(problemOf(error))) } : null)
    return true
  } catch (error) {
    if (!error.status || error.status >= 500) throw error
    toast(problemOf(error))
    return false
  } finally { sending = false; keepFocus('[data-swap]', '.trainer-block button') }
}

/* For the card of today: { today, row, back, line, movedTo, open, toToday(row), send(swap) }. `line`: where today's workout has gone, `movedTo` its date.
   `open` shows the choices, or is null when there are none. */
export function useSwaps(workspace) {
  const S = useStore(s => s.S), [busy, setBusy] = useState(false)
  const today = ownAssignmentSchedule(workspace).relationshipDate, current = today && onDate(workspace, today)
  const finished = current && S.workouts?.some(w => w.occurrenceId === current.id || (w.assignedSessionId && w.d === today))
  const locked = !!S.active || !!finished, { row, choices, back, moved } = todaySwaps(workspace, today, locked)
  return {
    today, row, back, busy, movedTo: moved?.scheduledDate, line: moved && t('{0} is now on {1}', nameOf(moved), fmtDate(moved.scheduledDate, true)),
    toToday: other => bringToToday(workspace, other, today, locked),
    open: row && choices.length ? () => useUI.getState().openSheet(close => <Choices row={row} choices={choices} today={today} close={close} />) : null,
    send: async (swap, undo) => {
      setBusy(true)
      try { return await send(swap, today, undo) } catch (error) { useUI.getState().toast(problemOf(error)); return false } finally { setBusy(false) }
    }
  }
}

// "Swap day", or "Swap back" after a swap. One button, so whoever is on it stays on it.
export function SwapButton({ swaps, ...rest }) {
  const { row, back, open, busy, today } = swaps
  if (!back && !open) return null
  const word = back ? t('Swap back') : t('Swap day')
  return <button type="button" data-swap="" aria-label={[word, row && nameOf(row), fmtDate(today, true)].filter(Boolean).join(', ')} aria-busy={busy} onClick={() => { if (!busy) { if (back) swaps.send(back, false); else open() } }} {...rest}>
    {!back && <Icon name="swap" />}<span>{word}</span>
  </button>
}

export function Head({ title, close }) {
  return <div className="swap-head"><h3>{title}</h3><button type="button" onClick={close}>{t('Close')}</button></div>
}

function Choices({ row, choices, today, close }) {
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('')
  const name = nameOf(row), work = choices.filter(choice => choice.other), free = choices.filter(choice => !choice.other)
  const goes = date => t('{0} moves to {1}', name, fmtDate(date, true))
  const pick = async swap => {
    if (busy) return
    setBusy(true); setProblem('')
    try { await send(swap, today); close() } catch (error) { setProblem(problemOf(error)); setBusy(false) }
  }
  return <>
    <Head title={t('Swap {0}', name)} close={close} />
    {problem && <p className="swap-problem" role="alert">{problem}</p>}
    {work.length > 0 && <>
      <h4 className="small muted" id="swap-work">{t('Do this today instead')}</h4>
      <div className="swap-list" role="group" aria-labelledby="swap-work" aria-busy={busy}>{work.map(swap => <button type="button" key={swap.date} className="swap-day" onClick={() => pick(swap)}>
        <DayOf date={swap.date} /><span className="swap-name">{nameOf(swap.other)}<small>{goes(swap.date)}</small></span><Icon name="swap" />
      </button>)}</div>
    </>}
    {free.length > 0 && <>
      <h4 className="small muted" id="swap-free">{t(work.length ? 'Or rest today and do {0} on' : 'Rest today and do {0} on', name)}</h4>
      <div className="swap-free" role="group" aria-labelledby="swap-free" aria-busy={busy}>{free.map(swap => {
        const day = `${dayPart(swap.date, 'weekday')} ${dayPart(swap.date, 'day')}`
        return <button type="button" key={swap.date} aria-label={`${day}: ${goes(swap.date)}`} onClick={() => pick(swap)}>{day}</button>
      })}</div>
    </>}
    <p className="small muted">{t('Your trainer gets a message.')}</p>
  </>
}

export const exercisesSheet = (row, note) => useUI.getState().openSheet(close => <>
  <Head title={nameOf(row)} close={close} />
  <p className="small muted">{[fmtDate(row.scheduledDate, true), note].filter(Boolean).join(' · ')}</p>
  <div className="swap-list">{(row.prescription?.exercises || []).map((exercise, i) => <div key={exercise.entryId || i} className="swap-exercise">
    <strong className="capitalize">{exercise.name}</strong>
    <div className="small muted">{(exercise.sets || []).map((set, n) => <div key={n}>{t('Set')} {n + 1}: {assignedTargetLabel(exercise, set, row.prescription.unit)}</div>)}{exercise.restSec > 0 && <div>{exercise.restSec} s {t('rest')}</div>}</div>
    {exercise.notes && <div className="small muted">{exercise.notes}</div>}
  </div>)}</div>
</>)
