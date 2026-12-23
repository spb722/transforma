import { useImperativeHandle, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button } from '../ui.jsx'
import Icon from '../Icon.jsx'
import ExerciseCatalogPicker from '../ExerciseCatalogPicker.jsx'
import { isCardio } from '../../lib/exercises.js'
import { exerciseSummary, freeWeekday, resizeSets } from '../../lib/coaching/plan-edit.js'
import { confirmSheet } from '../../sheets.jsx'

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const targetFor = mode => mode === 'time' ? { seconds: 45, weight: 0 } : mode === 'cardio' ? { minutes: 20, speed: 0 } : { reps: 8, weight: 0 }
const columnsFor = (mode, unit) => mode === 'cardio' ? [{ field: 'minutes', title: 'Minutes', step: '0.5' }, { field: 'speed', title: 'Speed (km/h)', step: '0.5' }]
  : [mode === 'time' ? { field: 'seconds', title: 'Seconds' } : { field: 'reps', title: 'Reps' }, { field: 'weight', title: `Weight (${unit})`, step: '0.5' }]
const newExercise = () => ({ entryId: crypto.randomUUID(), exerciseId: crypto.randomUUID(), name: 'New exercise', mode: 'reps', sets: [targetFor('reps')], restSec: 90, notes: '', custom: { muscle: '', equipment: '' } })
const catalogExercise = exercise => ({ entryId: crypto.randomUUID(), exerciseId: exercise.id, name: exercise.n, mode: isCardio(exercise) ? 'cardio' : 'reps', sets: [targetFor(isCardio(exercise) ? 'cardio' : 'reps')], restSec: 90, notes: '' })
const newDay = days => ({ id: crypto.randomUUID(), name: `Day ${days.length + 1}`, weekdays: freeWeekday(days), exercises: [] })

export const emptyWorkout = () => ({ name: 'Weekly strength plan', unit: 'kg', days: [newDay([])] })

// Exercise ids are only unique within a day.
const keyOf = (dayId, entryId) => `${dayId}:${entryId}`

export default function WorkoutPlanEditor({ value, onChange, onNotice = () => {}, singleDay = false, ref }) {
  const [addingDay, setAddingDay] = useState(null)
  const [opened, setOpened] = useState(() => new Set())
  const root = useRef(null)
  const toggle = (key, open) => setOpened(current => { const next = new Set(current); if (open) next.add(key); else next.delete(key); return next })
  // Opens the exercise, or finds the day, that needs attention and puts the cursor there.
  const reveal = ({ dayId, entryId }) => {
    const key = keyOf(dayId, entryId)
    if (entryId) flushSync(() => toggle(key, true))
    const place = entryId ? root.current.querySelector(`[data-exercise="${CSS.escape(key)}"]`) : dayId ? root.current.querySelector(`[data-day="${CSS.escape(dayId)}"]`) : root.current
    const target = place?.querySelector('input[data-name]') || place?.querySelector('button, input')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center' })
  }
  useImperativeHandle(ref, () => ({ reveal }))
  const update = (path, next) => {
    const copy = structuredClone(value)
    let at = copy
    for (let index = 0; index < path.length - 1; index += 1) at = at[path[index]]
    at[path.at(-1)] = next
    onChange(copy)
  }
  const updateExercise = (dayIndex, exerciseIndex, changes) => {
    const copy = structuredClone(value)
    Object.assign(copy.days[dayIndex].exercises[exerciseIndex], changes)
    onChange(copy)
  }
  const addExercise = (dayIndex, exercise) => {
    const day = value.days[dayIndex]
    flushSync(() => { update(['days', dayIndex, 'exercises'], [...day.exercises, exercise]); setAddingDay(null) })
    reveal({ dayId: day.id, entryId: exercise.entryId })
  }
  const moveExercise = (dayIndex, exerciseIndex, offset) => {
    const copy = structuredClone(value)
    const exercises = copy.days[dayIndex].exercises
    const next = exerciseIndex + offset
    if (next < 0 || next >= exercises.length) return
    ;[exercises[exerciseIndex], exercises[next]] = [exercises[next], exercises[exerciseIndex]]
    onChange(copy)
  }
  const changeMode = (dayIndex, exerciseIndex, mode) => {
    const exercise = value.days[dayIndex].exercises[exerciseIndex]
    const apply = () => updateExercise(dayIndex, exerciseIndex, { mode, sets: exercise.sets.map(() => targetFor(mode)) })
    confirmSheet({ title: 'Measure this exercise differently?', message: `The targets for all ${exercise.sets.length} set${exercise.sets.length === 1 ? '' : 's'} of ${exercise.name} will be reset, and you'll need to type them in again.`, confirmText: 'Change and reset', cancelText: 'Keep current targets', onConfirm: apply })
  }
  // Switching kg/lb converts the numbers too, so 20 kg doesn't silently become 20 lb.
  const changeUnit = unit => {
    if (unit === value.unit) return
    const factor = unit === 'lb' ? 2.20462 : 1 / 2.20462
    const convert = () => onChange({ ...structuredClone(value), unit, days: value.days.map(day => ({ ...day, exercises: day.exercises.map(exercise => ({ ...exercise, sets: exercise.sets.map(set => set.weight ? { ...set, weight: Math.round(set.weight * factor * 2) / 2 } : set) })) })) })
    const hasWeights = value.days.some(day => day.exercises.some(exercise => exercise.sets.some(set => set.weight)))
    if (!hasWeights) onChange({ ...structuredClone(value), unit })
    else confirmSheet({ title: `Change all weights to ${unit}?`, message: `Every weight in this plan is converted, for example 20 ${value.unit} becomes ${Math.round(20 * factor * 2) / 2} ${unit}.`, confirmText: `Convert to ${unit}`, cancelText: `Keep ${value.unit}`, onConfirm: convert })
  }
  const removeDay = day => confirmSheet({ title: `Remove "${day.name}"?`, message: `This workout and its ${day.exercises.length} exercise${day.exercises.length === 1 ? '' : 's'} are removed from the plan.`, confirmText: 'Remove', danger: true, onConfirm: () => { update(['days'], value.days.filter(item => item.id !== day.id)); onNotice('Training day removed from draft') } })
  const setTarget = (dayIndex, exerciseIndex, setIndex, field, raw) => {
    const exercise = value.days[dayIndex].exercises[exerciseIndex]
    updateExercise(dayIndex, exerciseIndex, { sets: exercise.sets.map((set, index) => index === setIndex ? { ...set, [field]: Math.max(0, Number(raw) || 0) } : set) })
  }

  return <div className="coaching-editor workout-editor" ref={root}>
    {!singleDay && <label><span>Plan name</span><input data-name value={value.name} onChange={event => update(['name'], event.target.value)} /></label>}
    <label><span>Weights in</span><select value={value.unit} onChange={event => changeUnit(event.target.value)}><option value="kg">kg</option><option value="lb">lb</option></select></label>
    {value.days.map((day, dayIndex) => {
      const claimedElsewhere = new Set(value.days.filter((_, index) => index !== dayIndex).flatMap(item => item.weekdays))
      return <section key={day.id} className="coaching-editor-day" data-day={day.id}>
        <div className="coaching-editor-heading">
          <label><span>Workout name</span><input data-name aria-label="Workout name" value={day.name} onChange={event => update(['days', dayIndex, 'name'], event.target.value)} /></label>
          {!singleDay && value.days.length > 1 && <Button type="button" icon="trash" onClick={() => removeDay(day)}>Remove</Button>}
        </div>
        {!singleDay && <span className="coaching-weekdays-hint">Repeat this workout every week on:{claimedElsewhere.size ? ' (faded days already have another workout)' : ''}</span>}
        {!singleDay && <div className="coaching-weekdays">{weekdays.map((label, index) => {
          const weekday = index + 1
          const disabled = claimedElsewhere.has(weekday) && !day.weekdays.includes(weekday)
          return <button type="button" disabled={disabled} aria-pressed={day.weekdays.includes(weekday)} title={disabled ? 'Already used by another training day' : ''} className={day.weekdays.includes(weekday) ? 'on' : ''} key={label} onClick={() => update(['days', dayIndex, 'weekdays'], day.weekdays.includes(weekday) ? day.weekdays.filter(item => item !== weekday) : [...day.weekdays, weekday].sort())}>{label}</button>
        })}</div>}
        {day.exercises.map((exercise, exerciseIndex) => {
          const key = keyOf(day.id, exercise.entryId)
          const open = opened.has(key)
          const name = exercise.name.trim() || 'Unnamed exercise'
          const unnamed = !exercise.name.trim()
          const change = changes => updateExercise(dayIndex, exerciseIndex, changes)
          const resize = count => change({ sets: resizeSets(exercise.sets, count, targetFor(exercise.mode)) })
          const columns = columnsFor(exercise.mode, value.unit)
          return <div className="plan-exercise" key={exercise.entryId} data-exercise={key}>
            <button type="button" className="plan-exercise-row" aria-expanded={open} onClick={() => toggle(key, !open)}>
              <span><strong>{name}</strong><small>{exerciseSummary(exercise, value.unit)}</small>{unnamed && <small className="plan-exercise-problem">Needs a name</small>}</span>
              <Icon name={open ? 'chevronUp' : 'chevronDown'} />
            </button>
            {open && <div className="plan-exercise-fields">
              {exercise.custom && <>
                <label className="wide"><span>Exercise name</span><input data-name aria-invalid={unnamed} value={exercise.name} onChange={event => change({ name: event.target.value })} /></label>
                <label><span>Muscle / type</span><input value={exercise.custom.muscle || ''} onChange={event => change({ custom: { ...exercise.custom, muscle: event.target.value } })} /></label>
                <label><span>Equipment</span><input value={exercise.custom.equipment || ''} onChange={event => change({ custom: { ...exercise.custom, equipment: event.target.value } })} /></label>
              </>}
              <div className="plan-sets wide">
                <div className="plan-sets-count" role="group" aria-label={`Sets of ${name}`}>
                  <span>Sets</span>
                  <button type="button" aria-label={`Fewer sets of ${name}`} disabled={exercise.sets.length <= 1} onClick={() => resize(exercise.sets.length - 1)}><Icon name="minus" /></button>
                  <strong aria-live="polite">{exercise.sets.length}</strong>
                  <button type="button" aria-label={`More sets of ${name}`} disabled={exercise.sets.length >= 20} onClick={() => resize(exercise.sets.length + 1)}><Icon name="plus" /></button>
                </div>
                <div className="plan-set plan-set-titles" aria-hidden="true"><span />{columns.map(column => <span key={column.field}>{column.title}</span>)}</div>
                {exercise.sets.map((set, setIndex) => <div className="plan-set" key={setIndex}>
                  <strong>Set {setIndex + 1}</strong>
                  {columns.map(({ field, step }) => <input key={field} type="number" min="0" step={step} aria-label={`Set ${setIndex + 1} ${field}`} value={set[field] || 0} onChange={event => setTarget(dayIndex, exerciseIndex, setIndex, field, event.target.value)} />)}
                </div>)}
              </div>
              <label><span>Rest between sets (sec)</span><input type="number" min="0" value={exercise.restSec || 0} onChange={event => change({ restSec: Math.max(0, Number(event.target.value) || 0) })} /></label>
              <label><span>Measure by</span><select value={exercise.mode} onChange={event => changeMode(dayIndex, exerciseIndex, event.target.value)}><option value="reps">Reps</option><option value="time">Time (seconds)</option><option value="cardio">Cardio (minutes)</option></select></label>
              <label className="wide"><span>Notes the client will see</span><textarea rows="2" value={exercise.notes || ''} onChange={event => change({ notes: event.target.value })} /></label>
              <div className="plan-exercise-tools wide">
                <button type="button" aria-label="Move exercise up" disabled={exerciseIndex === 0} onClick={() => moveExercise(dayIndex, exerciseIndex, -1)}><Icon name="arrowUp" /></button>
                <button type="button" aria-label="Move exercise down" disabled={exerciseIndex === day.exercises.length - 1} onClick={() => moveExercise(dayIndex, exerciseIndex, 1)}><Icon name="arrowDown" /></button>
                <button type="button" onClick={() => { update(['days', dayIndex, 'exercises'], day.exercises.filter((_, index) => index !== exerciseIndex)); onNotice('Exercise removed from draft') }}>Remove exercise</button>
              </div>
            </div>}
          </div>
        })}
        {addingDay === dayIndex ? <div className="coaching-catalog"><div className="row between"><h3>Choose an exercise</h3><Button type="button" onClick={() => setAddingDay(null)}>Close</Button></div><ExerciseCatalogPicker onPick={exercise => addExercise(dayIndex, catalogExercise(exercise))} onManual={() => addExercise(dayIndex, newExercise())} /></div> : <Button type="button" icon="plus" onClick={() => setAddingDay(dayIndex)}>Add exercise</Button>}
      </section>
    })}
    {!singleDay && <Button type="button" icon="plus" onClick={() => update(['days'], [...value.days, newDay(value.days)])}>Add training day</Button>}
  </div>
}
