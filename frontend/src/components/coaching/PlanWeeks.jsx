// The coming days of a client, week by week, and swapping two of them with two taps.
import { useEffect, useRef, useState } from 'react'
import { clientSwapsOf, inThisWeek, movable, swapTo, undoOf, weeksOf } from '../../lib/coaching/swap.js'
import { shiftDay } from '../../lib/coaching/schedule.js'
import { keepFocus } from '../../lib/focus.js'
import { loadProblem, niceDay } from '../../lib/coaching/words.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { workoutStatus } from './WorkoutDetails.jsx'
import Icon from '../Icon.jsx'
import { Button } from '../ui.jsx'

const nameOf = row => row.prescription?.dayName || 'Workout'
const count = row => { const n = row.prescription?.exercises?.length || 0; return `${n} ${n === 1 ? 'exercise' : 'exercises'}` }

let sending = false
// Swaps, says where the workouts are now, and offers to undo it. True when it is done.
export async function sendSwap(swap, today, undo = true) {
  if (sending) return false
  sending = true
  const { toast } = useUI.getState()
  const dayOf = date => (inThisWeek(date, today) ? niceDay(date).slice(0, 3) : niceDay(date))
  try {
    const saved = await useCoachingStore.getState().swapDays(swap)
    toast(`${saved.occurrences.map(row => `${nameOf(row)} is on ${dayOf(row.scheduledDate)}`).join(', ')}.`, undo ? { label: 'Undo', run: () => sendSwap(undoOf(swap, saved), today, false) } : null)
    return true
  } catch (error) {
    toast(error.away ? error.message : !error.status || error.status >= 500 ? loadProblem(error) : 'This schedule was changed somewhere else. The latest is shown now.')
    return false
  } finally { sending = false; keepFocus('.workout-changes input', '.day-act') }
}

export default function PlanWeeks({ workspace, today, clientName, onView }) {
  const [from, setFrom] = useState(null), [saving, setSaving] = useState(null), [all, setAll] = useState(false)
  const list = useRef(null)
  const active = workspace.relationship.status === 'active', weeks = weeksOf(workspace, today)
  const source = from && weeks.flatMap(week => week.days).find(day => day.row?.id === from && movable(day.row, today))?.row
  const thisWeek = shiftDay(weeks[0].start, 7)
  const go = async (date, swap, undo) => {
    if (saving) return
    setSaving(date)
    if (await sendSwap(swap, today, undo)) setFrom(null)
    setSaving(null)
  }
  // Escape closes it, like a sheet.
  useEffect(() => {
    if (!source) return
    const stop = event => { if (event.key === 'Escape') setFrom(null) }
    document.addEventListener('keydown', stop)
    return () => document.removeEventListener('keydown', stop)
  }, [!!source])

  const subOf = ({ date, row, dayOff }) => {
    if (!row) return !dayOff && workspace.occurrences?.some(item => item.swap?.from === date && !item.swap.with && item.state === 'scheduled') ? 'Now a rest day' : ''
    if (row.state !== 'scheduled') return workoutStatus(row, today).label
    if (row.swap?.by === 'client') return `Swapped by ${clientName}`
    return row.overrideDate ? `From ${niceDay(row.originalDate)}` : date === today ? 'Today' : count(row)
  }
  const button = ({ date, row }) => {
    if (!active) return null
    const swap = source && swapTo(workspace, source, date, today), day = niceDay(date)
    const [word, label, act] = !source ? (movable(row, today) ? ['Swap', `Swap ${nameOf(row)}, ${day}`, () => setFrom(row.id)] : [])
      : row === source ? ['Cancel', `Cancel, ${nameOf(row)} stays on ${day}`, () => setFrom(null)]
        : !swap ? [] : [row ? 'Swap here' : 'Move here', `${row ? `Swap here: ${nameOf(row)}` : 'Move here'}, ${day}`, () => go(date, swap)]
    // The same button for every word, so whoever is on it stays on it.
    return word && <button key="act" type="button" className={`day-act${source && row !== source ? ' go' : ''}`} aria-label={label} aria-busy={saving === date} onClick={() => { if (!saving) act() }}>
      {!source && <Icon name="swap" />}{saving === date ? 'Saving…' : word}
    </button>
  }

  return <div className={`day-weeks${source ? ' choosing' : ''}`} ref={list}>
    <p className="day-hint" aria-live="polite">{source ? `Tap the day to swap ${nameOf(source)} with` : ''}</p>
    {weeks.slice(0, all ? undefined : 2).map((week, i) => <section key={week.start} aria-label={i === 0 ? 'This week' : i === 1 ? 'Next week' : `Week of ${niceDay(week.start)}`}>
      <h3>{i === 0 ? 'This week' : week.start === thisWeek ? 'Next week' : `Week of ${niceDay(week.start)}`}</h3>
      <ul className="day-list">{week.days.map(day => {
        const { date, row, dayOff } = day, sub = subOf(day), name = row ? nameOf(row) : dayOff ? 'Day off' : 'Rest'
        return <li key={date} data-date={date} className={`day-row${row ? '' : ' rest'}${row && row === source ? ' from' : ''}${row?.swap && (row.overrideDate || row.swap.by === 'client') ? ' hit' : ''}`}>
          <span className="swap-date" aria-hidden="true">{niceDay(date).slice(0, 3)}<b>{Number(date.slice(8))}</b></span>
          <span className="day-name">{row && !source
            ? <button type="button" aria-label={`${name}, ${niceDay(date)}${sub ? `, ${sub}` : ''}`} onClick={() => onView(row)}><strong>{name}</strong>{sub && <small>{sub}</small>}</button>
            : <><span className="sr-only">{niceDay(date)}: </span><strong>{name}</strong>{sub && <small>{sub}</small>}</>}</span>
          {button(day)}
        </li>
      })}</ul>
      {i === 0 && active && clientSwapsOf(workspace, today).map(swap => <div className="day-back" key={swap.row.id}>
        <span>{!swap.other ? `${clientName} moved ${nameOf(swap.row)} to ${niceDay(swap.row.scheduledDate)}.` : `${clientName} swapped ${nameOf(swap.row)} and ${nameOf(swap.other)}.`}</span>
        <button type="button" aria-label={`Put back: ${nameOf(swap.row)} on ${niceDay(swap.date)}${swap.other ? `, ${nameOf(swap.other)} on ${niceDay(swap.row.scheduledDate)}` : ''}`} aria-busy={!!saving} onClick={() => {
          go('back', swap, false).then(() => list.current?.querySelector(`[data-date="${swap.date}"] .day-act`)?.focus())
        }}>Put back</button>
      </div>)}
    </section>)}
    {weeks.length > 2 && <Button aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all'}</Button>}
  </div>
}
