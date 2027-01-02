import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { hasActiveCoachPlan } from '../lib/coaching/schedule.js'
import { exOr } from '../lib/exercises.js'
import { buildSets, effortOf, modeOf, newSet } from '../lib/history.js'
import { exercisesFor } from '../lib/ready-plans.js'
import { fillWeight } from '../lib/set-weight.js'
import { saveWorkout } from '../lib/workout-edit.js'
import { todayISO, uid } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { useLeaveGuard } from '../lib/leave-guard.js'
import { exercisePicker, exConfigSheet } from '../sheets.jsx'
import { Thumb } from '../components/Media.jsx'
import SetCard from '../components/SetCard.jsx'
import Icon from '../components/Icon.jsx'
import { Button, NumberField, Row, Section, BackButton } from '../components/ui.jsx'

const noon = iso => Date.parse(iso + 'T12:00:00')

// Correct a finished workout (/history/edit/:id) or add one that was never logged (/history/new).
export default function WorkoutEdit() {
  const { id } = useParams()
  const S = useStore(s => s.S)
  const coached = hasActiveCoachPlan(useCoachingStore(s => s.ownWorkspace))
  // Another device may delete it while it is being corrected here: that stays open, and Save brings it back.
  const opened = useRef(null)
  const original = id && (S.workouts.find(w => w.id === id) || (opened.current?.id === id ? opened.current : null))
  opened.current = original
  // A trainer's workout stays as it was sent, and only the trainer plans a coached client's days.
  if (id ? !original || original.assignedSessionId : coached) return <Navigate to="/history" replace />
  return <Editor key={id || 'new'} original={original} />
}

function Editor({ original }) {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const asked = params.get('d')
  const [form, setForm] = useState(() => original
    ? { d: original.d, min: Math.round((original.end - original.start) / 60000) || null, routineId: original.routineId, name: original.name, entries: structuredClone(original.entries) }
    : { d: /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= todayISO() ? asked : todayISO(), min: null, routineId: null, name: t('My workout'), entries: [] })
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(false)
  const [problem, setProblem] = useState('')
  useLeaveGuard(dirty && !saved, { title: t('Leave without saving?'), message: t('Your changes to this workout will be lost.'), confirmText: t('Leave'), cancelText: t('Stay here') })
  // Leaving has to wait until the guard above knows there is nothing left to lose.
  useEffect(() => { if (saved) nav('/history', { replace: true }) }, [saved])

  const change = fn => { setForm(old => { const next = structuredClone(old); fn(next); return next }); setDirty(true); setProblem('') }
  const addExercise = () => {
    const picker = exercisePicker(ex => exConfigSheet(ex, null, cfg => {
      change(f => f.entries.push({ id: ex.id, topW: null, target: { ...cfg }, sets: buildSets(S, { ...cfg, id: ex.id }) }))
      picker.close()
    }, null, null, t('Add to workout')))
  }
  const fillFrom = r => change(f => {
    f.routineId = r.id; f.name = r.name
    f.entries = exercisesFor(S, r, f.d || todayISO()).map(cfg => ({ id: cfg.id, topW: null, target: { ...cfg }, sets: buildSets(S, cfg) }))
  })

  const save = () => {
    if (!form.d || form.d > todayISO()) { setProblem(t('Pick today or an earlier day.')); return }
    if (!form.entries.some(entry => entry.sets.some(set => set.done))) { setProblem(t('Tick at least one set you did.')); return }
    // Keeps the time of day, so two workouts on one date stay in order.
    const start = original?.start ? original.start + noon(form.d) - noon(original.d) : noon(form.d)
    update(s => saveWorkout(s, { ...(original || { id: uid(), bw: null }), d: form.d, start, end: start + (form.min || 0) * 60000, routineId: form.routineId, name: form.name, entries: form.entries }))
    useUI.getState().toast(t('Workout saved'))
    setSaved(true)
  }

  return <div className="narrow wedit">
    <BackButton label={t('History')} onClick={() => nav('/history')} />
    <div className="hdr">
      <div><h1>{original ? t('Edit workout') : t('Add past workout')}</h1><div className="sub">{form.name}</div></div></div>

    <Section>
      <Row title={t('Date')}><input type="date" className="timef" aria-label={t('Date')} max={todayISO()} value={form.d} onChange={e => { const d = e.target.value; change(f => { f.d = d }) }} /></Row>
      <Row title={t('Duration (min)')}><NumberField className="timef wedit-min" decimal={false} nullable placeholder="–" aria-label={t('Duration (min)')} value={form.min} onChange={v => change(f => { f.min = v })} /></Row>
    </Section>

    {!form.entries.length && S.routines.length > 0 && <>
      <h4 className="sec">{t('Fill in from a routine')}</h4>
      <div className="chips wedit-routines">{S.routines.filter(r => r.ex.length).map(r => <button key={r.id} className="chip" onClick={() => fillFrom(r)}>{r.name}</button>)}</div>
    </>}
    {form.entries.length > 0 && <p className="muted small">{t('Tick the sets you did. Only ticked sets are saved.')}</p>}

    {form.entries.map((entry, idx) => {
      const ex = exOr(entry.id)
      const onEntry = fn => change(f => fn(f.entries[idx]))
      return <section key={idx} style={{ marginTop: 18 }}>
        <div className="row" style={{ gap: 12 }}>
          <Thumb ex={ex} />
          <div className="tt capitalize" style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>{ex.n}</div>
          <button className="iconbtn" aria-label={t('Remove exercise') + ': ' + ex.n} onClick={() => change(f => f.entries.splice(idx, 1))}><Icon name="trash" /></button>
        </div>
        <SetCard entry={entry} label={ex.n} unit={S.unit} effort={effortOf(S)} rowKey={idx}
          onToggle={i => onEntry(e => {
            e.sets[i].done = !e.sets[i].done
            if (e.sets[i].done) fillWeight(ex, modeOf({ ...(e.target || {}), id: e.id }), e.sets, i)
          })}
          onField={(i, field, v) => onEntry(e => { if (v == null) delete e.sets[i][field]; else e.sets[i][field] = v })}
          onAddSet={() => onEntry(e => e.sets.push(newSet(e)))}
          onRemoveSet={() => onEntry(e => { if (e.sets.length > 1) e.sets.pop() })} />
      </section>
    })}

    <div style={{ height: 14 }} />
    <Button icon="plus" onClick={addExercise}>{t('Add exercise')}</Button>
    <div style={{ height: 10 }} />
    {problem && <p role="alert" className="small" style={{ color: 'var(--red-text)', margin: '0 0 10px' }}>{problem}</p>}
    <Button variant="primary" onClick={save}>{t('Save workout')}</Button>
    <div style={{ height: 40 }} />
  </div>
}
