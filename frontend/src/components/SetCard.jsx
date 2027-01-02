import { useUI } from '../store/useUI.js'
import { answerText, findsWeight } from '../lib/auto-weight.js'
import { EFFORT, modeOf, stepEffort, capEffort } from '../lib/history.js'
import { shownWeight } from '../lib/units.js'
import { t } from '../lib/i18n.js'
import Icon from './Icon.jsx'
import RepsLeft from './RepsLeft.jsx'
import { Button, Check, NumberField } from './ui.jsx'

// The sets of one exercise, as rows to fill in and tick. Used while training and when
// correcting a finished workout. (reps: weight×reps · time: a held duration · cardio: duration+speed)
// `onAnswer` is there while training: where the app finds the weight, the next set asks how many more were
// possible, and the answer logs it.
// `next`: the set to do now. It has the wide button that logs it, or starts the clock of a timed one.
// `onSwap` and `onRemove` are about the exercise itself.
// `target(set, i)`: what the trainer set, once the row says something else.
// `onStartTimed` adds the button that counts a hold down; without it the seconds are typed.
export default function SetCard({ entry, label, unit, effort, rowKey, locked, timerBusy, onToggle, onField, onAddSet, onRemoveSet, onStartTimed, onAnswer, next, onSwap, onRemove, target }) {
  // The logged set whose answer is being changed. The next set does not ask meanwhile.
  const answering = useUI(s => s.answering), again = answering?.idx === rowKey && entry.sets[answering.i]?.done ? answering.i : null
  const setAgain = i => useUI.setState({ answering: i === null ? null : { idx: rowKey, i } })
  const mode = modeOf({ ...(entry.target || {}), id: entry.id })
  const cardio = mode === 'cardio'
  const timed = mode === 'time'
  const go = timed && onStartTimed
  const col1 = cardio ? { f: 'min', step: 1, dec: false, hd: t('Duration (min)') }
    : timed ? { f: 'sec', step: 5, dec: false, hd: t('Seconds') }
      : { f: 'w', step: 2.5, dec: true, hd: t('Weight ({0})', unit) }
  const col2 = cardio ? { f: 'speed', step: 0.5, dec: true, hd: t('Speed (km/h)') }
    : timed ? { f: 'w', step: 2.5, dec: true, hd: t('Weight ({0})', unit) }
      : { f: 'r', step: 1, dec: false, hd: t('Reps') }
  // Effort (RIR or RPE, whichever the profile logs) only makes sense for weighted rep sets,
  // not cardio/timed holds, and is opt-in since it adds a third stepper to every row. `opt`
  // because an unlogged effort is not the same as 0 — RIR 0 says the set went to failure.
  const auto = findsWeight(entry.target), asks = auto && !!onAnswer
  const eff = asks ? null : EFFORT[effort]
  const now = asks ? entry.sets.findIndex(set => !set.done) : -1
  const col3 = mode === 'reps' && eff ? { ...eff, eff: effort, dec: true, opt: true, hd: t(eff.hd) } : null
  // The button goes on to the next set. The keyboard goes with it.
  const log = i => event => {
    onToggle(i)
    if (!event.detail) setTimeout(() => { if (document.activeElement === document.body) document.querySelector('.logset')?.focus() })
  }
  // The effort column walks its own scale — see stepEffort. Weight and reps step up from 0
  // with no ceiling, as they always did.
  const bump = (s, i, col, dir) => {
    if (col.eff) return onField(i, col.f, stepEffort(col.eff, s[col.f], dir))
    onField(i, col.f, Math.max(0, Math.round(((s[col.f] || 0) + dir * col.step) * 100) / 100))
  }
  // Two steppers with 36px buttons are all a phone-width row holds next to the checkbox, so a
  // third value gets a line of its own. A timed row also carries the start button, which makes
  // its weight the one that moves down.
  const second = timed ? null : col2
  const below = timed ? col2 : col3
  // Weight needs more room than reps ("102.5" against "12"); cardio's two values are alike.
  const firstCls = cardio ? 'r' : 'w'
  // Uses the shared stepper markup so a set row picks up the same control styling
  // as every other +/- field in the app.
  const cell = (s, i, col, cls) => (
    <div className={'stp ' + cls}>
      <button aria-label={t('Set {0}: lower {1}', i + 1, col.hd)} onClick={() => bump(s, i, col, -1)}><Icon name="minus" /></button>
      {/* a typed effort is capped — there is no RPE 12, and 12 reps in reserve is a warm-up */}
      <span className="val"><NumberField aria-label={t('Set {0}: {1}', i + 1, col.hd)} decimal={col.dec} nullable={col.opt} value={(col.f === 'w' ? shownWeight(s.w) : s[col.f]) ?? ''}
        onChange={v => onField(i, col.f, col.eff ? capEffort(col.eff, v) : v)} /></span>
      <button aria-label={t('Set {0}: raise {1}', i + 1, col.hd)} onClick={() => bump(s, i, col, 1)}><Icon name="plus" /></button>
    </div>
  )
  // a superset shows two of these, so the group says which exercise "Set 1" belongs to
  return <div className="card setcard" role="group" aria-label={label} style={{ marginTop: 10, marginBottom: 0 }}>
    <div className="sethead"><span className="n-sp" /><span className={firstCls + '-sp'}>{col1.hd}</span>{second && <span className="r-sp">{second.hd}</span>}{go && <span className="ck-sp" />}<span className="ck-sp" /></div>
    {entry.sets.map((s, i) => <div key={i} data-set={rowKey + '-' + i} className={'setrow' + (s.done ? ' done' : '')}>
      <div className="n">{i + 1}</div>
      {cell(s, i, col1, firstCls)}
      {second && cell(s, i, second, 'r')}
      {/* A timed set is started, not typed: the timer counts the hold down and checks the
          set off itself. The checkbox stays for anyone who timed it on their own watch. */}
      {go && <button className="setgo" aria-label={t('Set {0}: {1}', i + 1, t('Start set'))} disabled={s.done || timerBusy}
        onClick={() => onStartTimed(i)}><Icon name="play" /></button>}
      <Check label={t('Set {0} done', i + 1)} checked={s.done} onChange={() => onToggle(i)} />
      {below && <div className="setsub"><span className="w">{below.hd}</span>{cell(s, i, below, timed ? 'w' : 'r')}</div>}
      {i === next && !asks && !s.done && <Button variant="primary" className="logset" icon={go ? 'play' : 'check'} disabled={!!go && timerBusy}
        aria-label={t('Set {0}: {1}', i + 1, go ? t('Start set') : t('Log set'))} onClick={go ? () => onStartTimed(i) : log(i)}>{go ? t('Start set') : t('Log set')}</Button>}
      {target?.(s, i) && <div className="setnote">{t('Target: {0}', target(s, i))}</div>}
      {asks && i > now && now >= 0 && !s.done && !s.w && <div className="setnote">{t('Weight comes after set {0}', i)}</div>}
      {asks && s.done && s.rir != null && again !== i && <button type="button" className="setnote" aria-label={`${t('Set {0}', i + 1)}: ${t('{0} left', answerText(s.rir))}. ${t('Change “{0}”', answerText(s.rir))}`} onClick={() => setAgain(i)}>{t('{0} left', answerText(s.rir))}<Icon name="pencil" /></button>}
      {asks && (again === null ? i === now : i === again) && <RepsLeft no={i + 1} label={t('Set {0}', i + 1)} value={s.done ? s.rir : undefined} hint={i === 0 && !s.done} onAnswer={left => { setAgain(null); onAnswer(i, left) }} />}
    </div>)}
    {!locked && <div className="setacts">
      <Button size="sm" icon="plus" onClick={onAddSet}>{t('Add set')}</Button>
      <Button size="sm" icon="minus" disabled={entry.sets.length <= 1} onClick={onRemoveSet}>{t('Remove set')}</Button>
      {onSwap && <Button size="sm" icon="shuffle" onClick={onSwap}>{t('Swap exercise')}</Button>}
      {onRemove && <Button size="sm" icon="trash" onClick={onRemove}>{t('Remove exercise')}</Button>}
    </div>}
  </div>
}
