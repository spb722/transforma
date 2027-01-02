// Another exercise in the place of one of a workout of one's own: for one day or for good. The rules are in lib/own-swap.js.
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { EXIDX, exOr } from '../lib/exercises.js'
import { edited } from '../lib/exercise-edit.js'
import { capital, fmtDate, todayISO } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { asOption, bringBack, standIn, swapAlways, swapOnce } from '../lib/own-swap.js'
import { usePlans } from '../lib/plans-file.js'
import { LEVELS, swapsFor } from '../lib/ready-plans.js'
import { same } from '../lib/state.js'
import { exercisePicker } from '../sheets.jsx'
import { Head } from './coaching/SwapDays.jsx'
import Icon from './Icon.jsx'
import Media, { Thumb } from './Media.jsx'
import { Button } from './ui.jsx'

export const onlyOn = iso => iso === todayISO() ? t('Only today') : t('Only {0}', fmtDate(iso, true))

// What fits in the place of the exercise `id`. `children` is what else can be done.
export function Options({ id, options, note, onPick, close, children }) {
  return <>
    <Head title={t('Swap {0}', exOr(id).n)} close={close} />
    {options.length > 0 && <>
      <p className="muted">{t('These train the same muscle. Your sets and reps stay.')}{note && ' ' + note}</p>
      <div className="list" style={{ margin: '12px 0' }}>{options.map(option => {
        const ex = exOr(option.id), level = LEVELS.find(one => one.id === option.level)
        return <button type="button" key={option.id} className="item" onClick={() => onPick(option)}>
          <Thumb ex={ex} /><span className="grow tt capitalize">{ex.n}</span>{level && <span className="tag">{t(level.name)}</span>}<Icon name="chevronRight" className="chev" />
        </button>
      })}</div>
    </>}
    {children}
  </>
}

/* Opens the choice for the exercise at `at` of `routine`. With a date `iso` from today on it asks for how long, otherwise it is for
   good. `cfg`: numbers that were changed in the sheet of the exercise and count as well. `day`: the date on which all this began. When
   `iso` was not over then and is now, everything closes: nobody may change every week by a tap that was meant for one day. */
export function swapSheet({ routine, at, iso, cfg, day = todayISO() }) {
  const over = () => iso >= day && iso < todayISO()
  if (over()) return closeAll()
  const was = routine.ex[at], other = iso && standIn(was, iso), ui = useUI.getState()
  const choose = option => {
    if (over()) return closeAll()
    if (option.id === was.id) return other ? put(routine, at, t('Swapped'), s => bringBack(s, routine.id, at, was.id, iso)) : closeAll()
    const always = () => put(routine, at, `${t('Every week')} · ${capital(exOr(option.id).n)}`, s => swapAlways(s, routine.id, at, was.id, option), cfg)
    if (!iso || iso < todayISO()) return always()
    ui.openSheet(close => <HowLong was={was.id} id={option.id} iso={iso} close={close} always={always}
      once={() => over() ? closeAll() : put(routine, at, `${onlyOn(iso)} · ${capital(exOr(option.id).n)}`, s => swapOnce(s, routine.id, at, was.id, option, iso), cfg)} />)
  }
  return ui.openSheet(close => <Choices routine={routine} was={was} id={(other || was).id} iso={iso} choose={choose} close={close} />)
}
const closeAll = () => { const { sheets, closeSheet } = useUI.getState(); sheets.forEach(({ id }) => closeSheet(id)) }

function Choices({ routine, was, id, iso, choose, close }) {
  const S = useStore(s => s.S), { plans, failed } = usePlans()
  const ofPlan = !!S.program && Object.values(S.program.routines || {}).includes(routine.id)
  const here = routine.ex.flatMap(ex => [ex.id, iso && standIn(ex, iso)?.id])
  // The app finds weights in a ready-made plan. In a workout of one's own they are typed in.
  const search = () => exercisePicker(ex => choose(ofPlan ? asOption(plans || [], ex.id) : { id: ex.id }), t('Swap exercise'))
  return <Options id={id} options={ofPlan && plans ? swapsFor(plans, S.program.id, was, here, EXIDX) : []} onPick={choose} close={close}>
    <Button variant="secondary" icon="magnifier" disabled={ofPlan && !plans && !failed} onClick={search}>{t('Search all exercises')}</Button>
  </Options>
}

function HowLong({ was, id, iso, once, always, close }) {
  const old = exOr(was).n
  return <>
    <Head title={t('How long do you want {0}?', exOr(id).n)} close={close} />
    <div className="swap-list">{[[onlyOn(iso), 'After that it is {0} again', once], [t('Every week'), 'It replaces {0} in your plan', always]].map(([words, then, run]) =>
      <button type="button" key={then} className="swap-day" onClick={run}><span className="swap-name">{words}<small>{t(then, old)}</small></span><Icon name="chevronRight" className="chev" /></button>)}</div>
  </>
}

// One that stands in on the date `iso`: back to the plan's own, or yet another one.
export const standInSheet = ({ routine, at, iso }) => useUI.getState().openSheet(close => {
  const was = routine.ex[at], day = todayISO(), ex = exOr(standIn(was, iso).id), old = exOr(was.id).n
  return <>
    <Head title={capital(ex.n)} close={close} />
    <Media ex={ex} />
    <p style={{ margin: '14px 0' }}><b>{onlyOn(iso)}</b><br /><span className="muted">{t('After that it is {0} again', old)}</span></p>
    <Button variant="secondary" icon="swap" onClick={() => swapSheet({ routine, at, iso, day })}>{t('Swap exercise')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="secondary" icon="reset" onClick={() => put(routine, at, t('Swapped'), s => bringBack(s, routine.id, at, was.id, iso))}>{t('Bring back {0}', old)}</Button>
  </>
})

/* Changes the exercise at `at` with `change`, says so, and offers to undo it. Undo is for this exercise only, and only while it is
   still the way it was left. */
function put(routine, at, words, change, cfg) {
  const { update } = useStore.getState(), { toast } = useUI.getState(), listIn = s => s.routines.find(one => one.id === routine.id)?.ex || []
  let before, after
  update(s => {
    const list = listIn(s)
    if (list[at]?.id !== routine.ex[at].id) return
    before = structuredClone(list[at])
    if (cfg) list[at] = edited(list[at], cfg)
    change(s)
    after = structuredClone(list[at])
  })
  closeAll()
  if (!after) return toast(t('Your plan was changed somewhere else. The latest is shown now.'))
  toast(words, { label: t('Undo'), run: () => update(s => {
    const list = listIn(s), now = same(list[at], after) ? at : list.findIndex(ex => same(ex, after))
    if (now >= 0) list[now] = before
  }) })
}
