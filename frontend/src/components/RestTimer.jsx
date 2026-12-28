import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { answerText, fillNext, findsWeight } from '../lib/auto-weight.js'
import { fmtNum } from '../lib/format.js'
import { supersetUnits, unitOf } from '../lib/history.js'
import { t } from '../lib/i18n.js'
import RepsLeft from './RepsLeft.jsx'
import { Button } from './ui.jsx'

const clock = sec => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')

// The set after this rest, once the app has found its weight. Null for every other exercise.
function nextFound(active) {
  if (!active?.entries.length) return null
  const unit = unitOf(supersetUnits(active.entries), Math.min(active.cur, active.entries.length - 1))
  const open = unit.flatMap(idx => active.entries[idx].sets.map((set, i) => ({ idx, i, set }))).filter(({ set }) => !set.done).sort((a, b) => a.i - b.i)[0]
  const entry = open && active.entries[open.idx], last = open && entry.sets[open.i - 1]
  if (!open || !findsWeight(entry.target) || !open.set.w || !last?.done) return null
  // Between two exercises "Change" could mean either; there the logged set itself has it.
  return { ...open, name: unit.length > 1 ? entry.name : '', left: unit.length > 1 ? null : last.rir }
}
function NextSet({ next: { idx, i, set, name, left }, unit }) {
  const [changing, setChanging] = useState(false)
  const answer = value => {
    setChanging(false)
    useStore.getState().update(s => {
      const sets = s.active?.entries[idx]?.sets
      if (sets?.[i - 1]?.done) { sets[i - 1].rir = value; fillNext(sets, i - 1, s.active.unit || s.unit) }
    }, true)
  }
  if (changing) return <RepsLeft no={i} label={t('Set {0}', i)} value={left} onAnswer={answer} />
  return <div className="nextset">
    <div aria-live="polite"><span>{t('Next set')}</span><strong>{name && `${name}: `}{fmtNum(set.w)} {unit} × {set.r}</strong></div>
    {left != null && <Button size="sm" onClick={() => setChanging(true)}>{t('Change “{0}”', answerText(left))}</Button>}
  </div>
}

// One bar, two meanings: the rest countdown between sets, and the work countdown during a
// timed set (issue #16). They are mutually exclusive by construction — startWork() stops any
// running rest — so the bar can never have to show both, and a work set gets its own colour
// plus a "Done" that logs the time actually held.
export default function RestTimer() {
  const timer = useUI(s => s.timer)
  const work = useUI(s => s.work)
  const { addRest, stopRest, finishWorkEarly, stopWork } = useUI()
  const on = work || timer
  const active = useStore(s => s.S.active), unit = useStore(s => s.S.unit)
  const next = timer && !work ? nextFound(active) : null
  // The bar is fixed above the tab bar and floats over whatever is beneath it — during a
  // rest that was the next set's row. Extra bottom padding lets the page scroll clear.
  useEffect(() => {
    document.body.classList.toggle('resting', !!on)
    return () => document.body.classList.remove('resting')
  }, [!!on])
  if (!on) return null
  const pct = (on.left / on.total) * 100

  if (work) return (
    <div id="timer" className="working">
      <div className="t">{clock(work.left)}</div>
      <div className="grow">
        {work.label && <div className="lbl">{work.label}</div>}
        <div className="bar"><i style={{ width: pct + '%' }} /></div>
      </div>
      <Button size="sm" onClick={stopWork}>{t('Cancel')}</Button>
      <Button size="sm" variant="primary" icon="check" onClick={finishWorkEarly}>{t('Done')}</Button>
    </div>
  )
  // Three controls plus the clock don't fit one line on a phone — at 360px the bar is left
  // with about 30px and stops saying anything. So the rest variant stacks: clock and bar
  // read at a glance, controls get their own row. −15 and +15 sit together in number-line
  // order; Skip is pushed to the far edge, away from the button you tap to buy more time.
  return (
    <div id="timer" className={next ? 'rest with-next' : 'rest'}>
      {next && <NextSet key={`${next.idx}-${next.i}`} next={next} unit={active.unit || unit} />}
      <div className="head">
        <div className="t">{clock(timer.left)}</div>
        <div className="bar"><i style={{ width: pct + '%' }} /></div>
      </div>
      <div className="acts">
        <Button size="sm" icon="minus" onClick={() => addRest(-15)}>15s</Button>
        <Button size="sm" icon="plus" onClick={() => addRest(15)}>15s</Button>
        <Button size="sm" variant="primary" className="skip" onClick={stopRest}>{t('Skip')}</Button>
      </div>
    </div>
  )
}
