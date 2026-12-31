import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr } from '../lib/exercises.js'
import { effectiveRoutine, lastEntryFor, bestWeightFor, buildSets, setsDoneActive, nextOpenUnit, supersetUnits, unitOf, setLabel, modeOf, effortOf, newSet, doneOn } from '../lib/history.js'
import { fmtNum, fmtDate, todayISO, exCount, DAYN } from '../lib/format.js'
import { beep, vibrate } from '../lib/sound.js'
import { t } from '../lib/i18n.js'
import { api } from '../lib/api.js'
import Media from '../components/Media.jsx'
import SetCard from '../components/SetCard.jsx'
import { startFlow, beginAssignedWorkout, exercisePicker, exConfigSheet, exerciseDetailSheet, topWeightSheet, finishWorkout, workoutCompleteSheet, confirmSheet } from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import { Button, EmptyState } from '../components/ui.jsx'
import { nextPrescription, applyPrescription } from '../lib/progression.js'
import { fillNext, findsWeight } from '../lib/auto-weight.js'
import { missingWeight, fillWeight } from '../lib/set-weight.js'
import { glyphOf } from '../lib/glyphs.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { hasActiveCoachPlan, ownAssignmentSchedule } from '../lib/coaching/schedule.js'
import { zoneNote } from '../lib/coaching/words.js'
import { assignedTargetLabel } from '../lib/coaching/logger.js'
import { SwapButton, useSwaps } from '../components/coaching/SwapDays.jsx'

/* ---------- start chooser (no active workout) ---------- */
function StartChooser() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const ownWorkspace = useCoachingStore(s => s.ownWorkspace)
  const assignedSchedule = ownAssignmentSchedule(ownWorkspace)
  const assignedToday = assignedSchedule.today
  const todayStatus = assignedSchedule.todayStatus
  // Finished on this phone but not sent yet: the server still lists it as missed.
  const catchUp = assignedSchedule.catchUp.filter(item => !S.workouts.some(w => w.assignedSessionId && w.d === item.scheduledDate))
  const [assignedError, setAssignedError] = useState('')
  const coachPlanActive = hasActiveCoachPlan(ownWorkspace)
  const swaps = useSwaps(coachPlanActive ? ownWorkspace : null)
  const todayR = effectiveRoutine(S, todayISO())
  const todayOvr = S.dayPlan[todayISO()] !== undefined
  const others = S.routines.filter(r => r !== todayR)
  const todayDone = todayR && doneOn(S, todayISO(), todayR)
  const starting = useUI(s => s.starting), wait = item => ({ loading: starting === item.id, disabled: !!starting && starting !== item.id })
  const begin = async occurrence => { setAssignedError(''); try { await beginAssignedWorkout(occurrence) } catch (error) { setAssignedError(error.message || 'Reconnect and try again') } }
  if (coachPlanActive) return <div className="narrow">
    <div className="hdr"><div><h1>{t('Start workout')}</h1><div className="sub">{t('Follow your coach-assigned schedule')}</div></div></div>
    {ownWorkspace.cachedAt && <p className="small dim" style={{ marginBottom: 10 }}>{t('Last refreshed')}: {new Date(ownWorkspace.cachedAt).toLocaleString()}</p>}
    {assignedToday ? <div className="card" style={{ borderColor: 'var(--trainer-text)' }}>
      <h2 className="accent">{assignedToday.state === 'started' ? t('Coach workout in progress') : t("Today's coach assignment")}</h2>
      <div className="row between" style={{ marginBottom: 12 }}><div><div className="big">{assignedToday.prescription.dayName}</div><div className="muted small">{assignedToday.prescription.planName} · {assignedToday.prescription.exercises.length} {t('exercises')} · {fmtDate(assignedToday.scheduledDate, true)}{zoneNote(ownWorkspace.relationship.timeZone) && ' · ' + ownWorkspace.relationship.timeZone}</div></div><span className="lrow-i"><Icon name="dumbbell" /></span></div>
      {swaps.line && <p className="muted small" style={{ marginBottom: 12 }}>{swaps.line}</p>}
      <Button variant="primary" icon="play" {...wait(assignedToday)} onClick={() => begin(assignedToday)}>{assignedToday.state === 'started' ? t('Resume coach workout') : t('Start coach assignment')}</Button>
      <SwapButton swaps={swaps} className="btn plain" style={{ marginTop: 8 }} />
    </div> : <div className="card">
      <EmptyState icon={todayStatus?.state === 'completed' ? 'checkCircle' : 'moon'} description={todayStatus?.state === 'completed' ? t('Workout complete!') : todayStatus?.state === 'canceled' ? t('Your trainer has given you a day off today.') : t('No coach workout is scheduled for today.')} />
      {swaps.line && <p className="muted small" style={{ marginBottom: 12, textAlign: 'center' }}>{swaps.line}</p>}
      <SwapButton swaps={swaps} className="btn plain" style={{ marginBottom: 8 }} />
      <Button onClick={() => nav('/plan')}>{t('View coach schedule')}</Button>
    </div>}
    {assignedError && <div className="small" role="alert" style={{ color: 'var(--red-text)', marginTop: 8 }}>{assignedError}</div>}
    {catchUp.length > 0 && <>
      <h4 className="sec">{t('Missed workouts')}</h4>
      <div className="list">{catchUp.map(item => <div key={item.id} className="item" style={{ cursor: 'default' }}>
        <div className="grow"><div className="tt">{item.prescription.dayName}</div><div className="ss">{fmtDate(item.scheduledDate, true)}</div></div>
        <Button size="sm" variant="tinted" {...wait(item)} onClick={() => begin(item)}>{item.state === 'started' ? t('Continue workout') : t('Do it today')}</Button>
      </div>)}</div>
      <p className="small dim" style={{ marginTop: 8 }}>{t('A missed workout counts for its own day.')}</p>
    </>}
  </div>
  return <div className="narrow">
    <div className="hdr"><div><h1>{t('Start workout')}</h1><div className="sub">{t(DAYN[new Date().getDay()])} — {todayR ? t('today is {0}', todayR.name) : t('rest day, but no one’s stopping you')}</div></div></div>
    {assignedToday && <div className="card" style={{ borderColor: 'var(--trainer-text)' }}>
      <h2 className="accent">{t("Today's coach assignment")}</h2>
      <div className="row between" style={{ marginBottom: 12 }}><div><div className="big">{assignedToday.prescription.dayName}</div><div className="muted small">{assignedToday.prescription.planName} · {assignedToday.prescription.exercises.length} {t('exercises')} · {fmtDate(assignedToday.scheduledDate, true)}{zoneNote(ownWorkspace.relationship.timeZone) && ' · ' + ownWorkspace.relationship.timeZone}</div></div><span className="lrow-i"><Icon name="dumbbell" /></span></div>
      <Button variant="primary" icon="play" {...wait(assignedToday)} onClick={() => begin(assignedToday)}>{t('Start coach assignment')}</Button>
      {assignedError && <div className="small" role="alert" style={{ color: 'var(--red-text)', marginTop: 8 }}>{assignedError}</div>}
    </div>}
    {todayR && <div className="card" style={{ borderColor: assignedToday ? undefined : 'var(--acc)' }}>
      <h2 className="accent">{todayDone ? t('Done today') : t("Today's plan")}{todayOvr ? ' · ' + t('rescheduled') : ''}</h2>
      <div className="row between" style={{ marginBottom: 12 }}>
        <div><div className="big">{todayR.name}</div><div className="muted small">{exCount(todayR.ex.length)}</div></div>
        <span className="lrow-i" style={{ width: 38, height: 38, borderRadius: 9, fontSize: 22 }}><Icon name={glyphOf(todayR.emoji)} /></span>
      </div>
      <Button variant={todayDone ? 'plain' : 'primary'} icon={todayDone ? 'reset' : 'play'} onClick={() => startFlow(todayR.id)}>{todayDone ? t('Do it again') : t('Start {0}', todayR.name)}</Button>
    </div>}
    {others.length > 0 && <><h4 className="sec">{t('Other routines')}</h4>
      <div className="list">{others.map(r => <div key={r.id} className="item" onClick={() => startFlow(r.id)}>
        <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
        <div className="grow"><div className="tt">{r.name}</div><div className="ss">{exCount(r.ex.length)}</div></div>
        <span className="tag acc">{t('Start')}</span></div>)}</div></>}
    <div style={{ height: 14 }} />
    {S.routines.length
      ? <Button icon="play" onClick={() => startFlow(null)}>{t('Start without a plan')}</Button>
      : <>
        <Button variant={assignedToday ? 'plain' : 'primary'} icon="play" onClick={() => startFlow(null)}>
          {t('Start without a plan')}
          <span style={{ display: 'block', fontSize: 13, fontWeight: 400 }}>{t('Pick exercises as you go')}</span>
        </Button>
        <div style={{ height: 10 }} />
        <Button variant="secondary" icon="calendar" onClick={() => nav('/plan')}>{t('Make a weekly plan')}</Button>
      </>}
  </div>
}

/* ---------- elapsed clock (isolated so the workout tree doesn't re-render every second) ---------- */
function Elapsed({ start }) {
  const [t, setT] = useState('0:00')
  useEffect(() => {
    const tick = () => { const s = Math.floor((Date.now() - start) / 1000); setT(Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')) }
    tick(); const iv = setInterval(tick, 1000); return () => clearInterval(iv)
  }, [start])
  return <span>{t}</span>
}

/* ---------- one exercise block (reps: weight×reps · time: a held duration · cardio: duration+speed) ---------- */
function ExerciseBlock({ entryIdx, compact, locked, onToggle, onAnswer, onField, onAddSet, onRemoveSet, onStartTimed }) {
  const S = useStore(s => s.S)
  const working = useUI(s => s.work)
  const entry = S.active.entries[entryIdx]
  const ex = exOr(entry.id)
  const displayUnit = S.active.unit || S.unit
  const mode = modeOf({ ...(entry.target || {}), id: entry.id })
  const cardio = mode === 'cardio'
  const last = lastEntryFor(S, entry.id)
  // The same number the "confirm your working weight" sheet calls your best, so the two
  // never disagree inside one session: heaviest logged set, or the working weight you kept.
  const best = cardio ? 0 : Math.max(bestWeightFor(S, entry.id), (S.exWeights[entry.id] || {}).w || 0)
  // What the progression policy decided for this session, and why (issue #17). Computed when
  // the session was built so the reason matches the numbers already in the rows.
  const plan = entry.plan, auto = findsWeight(entry.target)
  return <>
    <Media ex={ex} key={entry.id} compact={compact} minimizable />
    <div className="row between" style={{ marginBottom: 6 }}>
      <div style={{ fontSize: compact ? 17 : 20, fontWeight: 600, letterSpacing: '-.02em', textTransform: 'capitalize', lineHeight: 1.2 }}>{locked ? entry.name || ex.n : ex.n}</div>
      <button className="iconbtn" aria-label={t('Details')} onClick={() => exerciseDetailSheet(ex)}><Icon name="info" /></button>
    </div>
    <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
      {cardio && <span className="tag acc"><Icon name="figureRun" />{t('Cardio')}</span>}
      {(ex.tg || ex.bp) && <span className="tag">{t(ex.tg || ex.bp)}</span>}
      {ex.eq && <span className="tag">{t(ex.eq)}</span>}
      {!locked && best > 0 && <span className="tag nocap">{t('Best:')} {fmtNum(best)} {displayUnit}</span>}
    </div>
    {!locked && last && <div className="small dim" style={{ marginBottom: 4 }}>{t('Last time')} ({fmtDate(last.d)}): {last.sets.map(s => setLabel(entry.id, s, last.target)).join(', ')}</div>}
    {plan && plan.why && plan.kind !== 'off' && !(auto && entry.sets.some(set => set.done)) && <div className={'progline' + (plan.kind === 'deload' ? ' warn' : '')}>
      <Icon name={plan.kind === 'up' ? 'arrowUp' : plan.kind === 'deload' ? 'arrowDown' : 'lightbulb'} />
      <span>{t(...plan.why)}</span>
    </div>}
    {entry.target?.left != null && <div className="small" style={{ marginBottom: 4 }}><b>{t('Stop when you could do {0} more', entry.target.left)}</b></div>}
    {entry.target?.why && <div className="small muted" style={{ marginBottom: 4 }}>{entry.target.why}</div>}
    {entry.target?.notes && <div className="card small" style={{ margin: '8px 0' }}><strong>{t('Coach note')}</strong><div className="muted">{entry.target.notes}</div></div>}
    {/* Where the app finds the weight, the rows below say all there is: the reps. */}
    {locked && auto && entry.target.restSec > 0 && <div className="small dim">{entry.target.restSec}s {t('rest')}</div>}
    {locked && !auto && <div className="card small" style={{ margin: '8px 0' }}>
      <strong>{t('Prescribed targets')}</strong>
      {(entry.target?.sets || []).map((set, index) => <div key={index}>{t('Set')} {index + 1}: {assignedTargetLabel(entry.target, set, displayUnit)}</div>)}
      <div className="muted">{entry.target?.restSec || 0}s {t('rest')} · {t('Record your actual performance below.')}</div>
    </div>}
    <SetCard entry={entry} label={locked ? entry.name || ex.n : ex.n} unit={displayUnit} effort={effortOf(S)} rowKey={entryIdx}
      locked={locked} timerBusy={!!working} onToggle={onToggle} onAnswer={onAnswer} onField={onField} onAddSet={onAddSet} onRemoveSet={onRemoveSet} onStartTimed={onStartTimed} />
  </>
}

/* ---------- active workout ---------- */
function ActiveWorkout() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const { startRest, stopRest, timer } = useUI()
  const A = S.active
  const assignedSession = Boolean(A.assignedSessionId)
  const units = supersetUnits(A.entries)
  const cur = Math.min(A.cur, Math.max(0, A.entries.length - 1))
  const unit = A.entries.length ? unitOf(units, cur) : []
  const unitIdx = units.findIndex(u => u === unit)
  const isSuperset = unit.length > 1

  const total = A.entries.reduce((n, e) => n + e.sets.length, 0)
  const done = setsDoneActive(A)

  const mutEntry = (idx, fn) => update(s => { const e = s.active?.entries[idx]; if (e) fn(e, s.active.entries) }, true)
  // Clearing an optional field drops the key rather than storing null, so a set only carries
  // what was actually logged — in the session, in history and in a backup.
  const setField = (idx, i, field, v) => mutEntry(idx, e => {
    if (v == null) delete e.sets[i][field]; else e.sets[i][field] = v
    // The weight that was confirmed belongs to the sets as they were.
    if (e.sets[i].done && field === 'w') delete e.topW
    // Correcting a set changes the weight that came from it.
    if (e.sets[i].done && findsWeight(e.target)) fillNext(e, i, A.unit || S.unit)
  })
  // How many more reps were possible: it logs the set, or corrects one that is logged.
  const answer = (idx, i, left) => { if (A.entries[idx].sets[i].done) setField(idx, i, 'rir', left); else toggle(idx, i, { left }) }
  const modeAt = idx => modeOf({ ...(A.entries[idx].target || {}), id: A.entries[idx].id })
  const addSet = idx => mutEntry(idx, e => { e.sets.push(newSet(e)) })
  const removeSet = idx => {
    const e = A.entries[idx], n = e.sets.length, last = e.sets[n - 1]
    // Only the set that was asked about: something may have changed meanwhile.
    const remove = () => mutEntry(idx, e => { if (n > 1 && e.sets.length === n) { if (e.sets.pop().done) delete e.topW } })
    if (!last.done) return remove()
    confirmSheet({
      title: t('Remove set?'), message: `${t('Set {0}', n)}: ${setLabel(e.id, last, e.target)}. ${t('It is already logged and will be lost.')}`,
      confirmText: t('Remove set'), cancelText: t('Keep set'), danger: true, onConfirm: remove
    })
  }

  // A timed set is held, not typed. The work timer records what was actually held — an early
  // finish logs 0:38 of a 0:45 target rather than crediting the full prescription — and then
  // checks the set off through the normal path, so rest, supersets and the finish prompt all
  // behave exactly as they do for a reps set.
  const startTimed = (idx, i) => {
    const e = A.entries[idx]
    useUI.getState().startWork(e.sets[i].sec || 45, exOr(e.id).n, elapsed => {
      mutEntry(idx, en => { en.sets[i].sec = elapsed })
      if (!useStore.getState().S.active.entries[idx].sets[i].done) toggle(idx, i)
    })
  }

  useEffect(() => () => useUI.setState({ answering: null }), [])
  const toggle = (idx, i, { zeroIsRight, left } = {}) => {
    useUI.setState({ answering: null })
    const m = modeAt(idx), auto = findsWeight(A.entries[idx].target)
    const ex = exOr(A.entries[idx].id)
    if (!zeroIsRight && missingWeight(ex, m, A.entries[idx].sets, i, auto)) {
      confirmSheet({
        title: t('How much did you lift?'), message: t('The weight is still 0. Add it to see your progress later.'),
        // after the dialog has closed and handed focus back
        confirmText: t('Add the weight'), onConfirm: () => setTimeout(() => document.querySelector(`[data-set="${idx}-${i}"] input`)?.focus(), 50),
        cancelText: t('Log it as 0 {0}', A.unit || S.unit), onCancel: () => toggle(idx, i, { zeroIsRight: true, left })
      })
      return
    }
    const cardioEntry = m === 'cardio'
    let askTop = false, exJustDone = false, workoutDone = false
    mutEntry(idx, (e, entries) => {
      e.sets[i].done = !e.sets[i].done
      if (e.sets[i].done) {
        beep(S.sound, 1040, 0.12); vibrate(30)
        if (left != null) { e.sets[i].rir = left; delete e.sets[i].rpe }
        if (auto) fillNext(e, i, A.unit || S.unit)
        else fillWeight(ex, m, e.sets, i)
        const isLastExInUnit = idx === unit[unit.length - 1]
        const unitDone = unit.every(ui => entries[ui].sets.every(x => x.done))
        if (isLastExInUnit && !unitDone) startRest(e.target?.restSec ?? S.restSec)
        else if (unitDone) stopRest()
        workoutDone = !nextOpenUnit(entries, idx)
        // Only reps training has a "working weight" worth confirming — a bodyweight plank
        // has nothing to put in that slider. In a ready-made plan the sets say it all.
        if (e.sets.every(x => x.done)) { exJustDone = true; if (!A.assignedSessionId && m === 'reps' && e.target?.left == null && !e.asked) { e.asked = true; askTop = true } }
      } else {
        delete e.topW
        if (auto) delete e.sets[i].rir      // the question comes back with the set
      }
    })
    // reps: topWeight first (it chains into the finish/continue prompt when all is done).
    // cardio/timed or already-confirmed: go straight to the prompt.
    if (askTop) topWeightSheet(idx)
    else if (workoutDone) workoutCompleteSheet()
    else if (exJustDone && cardioEntry) useUI.getState().toast(t('Cardio logged'))
    else if (exJustDone && m === 'time') useUI.getState().toast(t('Hold logged'))
  }

  // The rest timer floats over the list, so bring the set that comes next out from under it.
  const resting = !!timer
  useEffect(() => {
    if (!resting) return
    const open = unit.flatMap(idx => A.entries[idx].sets.map((set, i) => ({ idx, i, done: set.done }))).filter(set => !set.done)
    const next = open.sort((a, b) => a.i - b.i)[0]
    if (!next) return
    const frame = requestAnimationFrame(() => document.querySelector(`[data-set="${next.idx}-${next.i}"]`)?.scrollIntoView({
      block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    }))
    return () => cancelAnimationFrame(frame)
  }, [resting, done])

  // Live-presence heartbeat so the admin dashboard can show who's training now. Signed-in only —
  // guests have no server session. Reads fresh state each tick so progress stays current.
  useEffect(() => {
    if (!useStore.getState().user) return
    let stopped = false
    const ping = active => {
      const A2 = useStore.getState().S.active
      if (!A2) return
      const u = supersetUnits(A2.entries)
      const c = Math.min(A2.cur, Math.max(0, A2.entries.length - 1))
      const ui = u.findIndex(x => x.includes(c))
      const tot = A2.entries.reduce((n, e) => n + e.sets.length, 0)
      api('/api/activity', { method: 'POST', body: JSON.stringify({
        active, name: A2.name, exIdx: ui + 1, exTotal: u.length,
        setsDone: setsDoneActive(A2), setsTotal: tot, startedAt: A2.start
      }) }).catch(() => {})
    }
    ping(true)
    const iv = setInterval(() => { if (!stopped) ping(true) }, 20000)
    return () => {
      stopped = true; clearInterval(iv)
      // best-effort "left" signal: keepalive lets it survive a tab close
      api('/api/activity', { method: 'POST', body: JSON.stringify({ active: false }), keepalive: true }).catch(() => {})
    }
  }, [])

  // Per the approved design export's own stated rule: the in-session screen stays on
  // the dark/ink ground in both appearance modes, for legibility at arm's length in
  // gym lighting (spec.md Edge Cases). Restores whatever theme was active on unmount —
  // this only overrides the DOM attribute App.jsx's Shell already manages, never the
  // client's stored preference.
  useEffect(() => {
    const root = document.documentElement
    const prev = root.dataset.theme
    root.dataset.theme = 'dark'
    return () => { root.dataset.theme = prev }
  }, [])

  return <div className="narrow">
    <div className="row between" style={{ alignItems: 'center' }}>
      <button className="iconbtn" aria-label={assignedSession ? t('Back') : t('Discard')} onClick={assignedSession ? () => nav('/home') : () => confirmSheet({ title: t('Discard workout?'), message: t('The sets you logged in this session will be lost.'), confirmText: t('Discard'), danger: true, onConfirm: () => { update(s => { s.active = null }); stopRest(); nav('/home') } })}><Icon name={assignedSession ? 'chevronLeft' : 'xmark'} /></button>
      <div className="eyebrow eyebrow-trainer"><Icon name="dot" />{A.name}{assignedSession ? ' · ' + t('Coach assigned') : ''}</div>
      <button className="iconbtn" style={{ color: 'var(--acc-text)' }} aria-label={t('Finish')} onClick={finishWorkout}><Icon name="check" /></button>
    </div>
    <hr className="rule2" style={{ margin: '10px 0 8px' }} />
    <div className="row between" style={{ marginBottom: 6 }}>
      <div className="eyebrow"><Elapsed start={A.start} /></div>
      <div className="eyebrow">{t('{0} sets', done + '/' + total)}</div>
    </div>
    <div className="wprog"><i style={{ width: (total ? done / total * 100 : 0) + '%' }} /></div>

    {A.entries.length ? <>
      <div className="muted small" style={{ marginBottom: 6 }}>{isSuperset ? t('Superset {0} / {1}', unitIdx + 1, units.length) : t('Exercise {0} / {1}', unitIdx + 1, units.length)}</div>
      {isSuperset ? (
        <div className="ss-card">
          <div className="ss-hd"><Icon name="link" />{t('Superset · do these back-to-back, rest after both')}</div>
          {unit.map((idx, k) => <div key={idx} className="ss-ex">
            {k > 0 && <div className="ss-amp">+</div>}
            <ExerciseBlock entryIdx={idx} compact locked={assignedSession}
              onToggle={i => toggle(idx, i)} onAnswer={(i, left) => answer(idx, i, left)} onField={(i, f, v) => setField(idx, i, f, v)} onAddSet={() => addSet(idx)} onRemoveSet={() => removeSet(idx)} onStartTimed={i => startTimed(idx, i)} />
          </div>)}
        </div>
      ) : (
        <ExerciseBlock entryIdx={cur} locked={assignedSession} onToggle={i => toggle(cur, i)} onAnswer={(i, left) => answer(cur, i, left)} onField={(i, f, v) => setField(cur, i, f, v)} onAddSet={() => addSet(cur)} onRemoveSet={() => removeSet(cur)} onStartTimed={i => startTimed(cur, i)} />
      )}
    </> : <EmptyState icon="dumbbell" description={t('Add your first exercise to begin.')} />}

    <div style={{ height: 12 }} />
    <div className="row">
      <Button icon="chevronLeft" disabled={unitIdx <= 0} onClick={() => update(s => { s.active.cur = units[unitIdx - 1][0] })}>{t('Prev')}</Button>
      <Button trailingIcon="chevronRight" disabled={unitIdx < 0 || unitIdx >= units.length - 1} onClick={() => update(s => { s.active.cur = units[unitIdx + 1][0] })}>{t('Next')}</Button>
    </div>
    <div style={{ height: 10 }} />
    {!assignedSession && <Button onClick={() => {
      const routine = S.routines.find(r => r.id === A.routineId)
      const picker = exercisePicker(ex => exConfigSheet(ex, null, cfg => {
        update(s => {
          const full = { ...cfg, id: ex.id }
          const plan = nextPrescription(s, full, s.routines.find(r => r.id === s.active.routineId))
          s.active.entries.push({ id: ex.id, target: { ...cfg }, plan, sets: applyPrescription(buildSets(s, full), plan) })
          s.active.cur = s.active.entries.length - 1
        })
        picker.close()
      }, null, routine, t('Add to workout')))
    }} icon="plus">{t('Add exercise')}</Button>}
    <div style={{ height: 10 }} />
    {(() => {
      const exDone = A.entries.filter(e => e.sets.length && e.sets.every(s => s.done)).length
      const allDone = A.entries.length > 0 && exDone === A.entries.length
      return <button className={allDone ? 'btn primary' : 'btn ghost dim'} onClick={finishWorkout}>
        {allDone ? t('Finish workout') : t('Finish workout early · {0} exercises', exDone + '/' + A.entries.length)}
      </button>
    })()}
    <div style={{ height: 40 }} />
  </div>
}

export default function Workout() {
  const active = useStore(s => s.S.active)
  return active ? <ActiveWorkout /> : <StartChooser />
}
