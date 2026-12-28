import { useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { NumberField, Switch } from '../ui.jsx'
import { autoSets, resizeSets, sameSets, targetFields } from '../../lib/coaching/plan-edit.js'
import { confirmSheet } from '../../sheets.jsx'

const Quick = ({ of, numbers, value, onPick }) => <div className="plan-quick" role="group" aria-label={`Quick choice: ${of}`}>
  {numbers.map(number => <button type="button" key={number} aria-pressed={number === value} className={number === value ? 'on' : ''} onClick={() => onPick(number)}>{number}</button>)}
</div>

// A number to tap: one less, one more, a usual one, or typed.
export function Amount({ label, value, step = 1, decimal = false, quick, onChange }) {
  const by = change => onChange(Math.max(0, Math.round((value + change) * 100) / 100))
  return <div className="plan-amount">
    <span>{label}</span>
    <div className="stp">
      <button type="button" aria-label={`Less: ${label}`} disabled={value <= 0} onClick={() => by(-step)}><Icon name="minus" /></button>
      <NumberField aria-label={label} value={value} decimal={decimal} onChange={onChange} />
      <button type="button" aria-label={`More: ${label}`} onClick={() => by(step)}><Icon name="plus" /></button>
    </div>
    {quick && <Quick of={label} numbers={quick} value={value} onPick={onChange} />}
  </div>
}

// Most exercises ask for the same in every set, so one line of numbers is enough until the trainer wants more.
// `auto`: whether the app finds the weight, undefined where it cannot. onAuto gets the answer and the sets that go with it.
export default function SetTargets({ name, mode, unit, sets, fallback, auto, onAuto, onChange }) {
  const typed = useRef(sets)
  const fields = targetFields(mode, unit).filter(({ field }) => !auto || field !== 'weight')
  const find = on => { if (on) typed.current = sets; onAuto(on, autoSets(sets, on, typed.current)) }
  const same = sameSets(sets, fields)
  const [single, setSingle] = useState(!same)      // a line for every set
  const lines = single || !same
  const resize = count => onChange(resizeSets(sets, count, fallback))
  const every = (field, value) => onChange(sets.map(set => ({ ...set, [field]: value })))
  const level = () => { onChange(sets.map(() => ({ ...sets[0] }))); setSingle(false) }
  const toggle = on => {
    if (on || same) { setSingle(on); return }
    confirmSheet({ title: 'Use the same numbers for every set?', message: `All ${sets.length} sets become like set 1. The other numbers are lost.`, confirmText: 'Make them the same', cancelText: 'Keep them different', onConfirm: level })
  }
  return <div className="plan-sets wide">
    <div className="plan-sets-count" role="group" aria-label={`Sets of ${name}`}>
      <span>Sets</span>
      <button type="button" aria-label={`Fewer sets of ${name}`} disabled={sets.length <= 1} onClick={() => resize(sets.length - 1)}><Icon name="minus" /></button>
      <strong aria-live="polite">{sets.length}</strong>
      <button type="button" aria-label={`More sets of ${name}`} disabled={sets.length >= 20} onClick={() => resize(sets.length + 1)}><Icon name="plus" /></button>
    </div>
    {/* Not beside different numbers: one tap could drop several sets that were typed. */}
    {!lines && <Quick of="sets" numbers={[1, 2, 3, 4, 5]} value={sets.length} onPick={resize} />}
    {!lines && <div className="plan-amounts">{fields.map(({ field, title, ...rest }) => <Amount key={field} label={title} value={Number(sets[0][field]) || 0} onChange={value => every(field, value)} {...rest} />)}</div>}
    {auto !== undefined && <div className="plan-sets-differ"><span>App finds the weight<small>{auto ? 'After each set your client taps how many more reps they could do.' : 'You choose the weight yourself.'}</small></span><Switch label="App finds the weight" checked={auto} onChange={find} /></div>}
    <div className="plan-sets-differ"><span>Different numbers for each set</span><Switch label="Different numbers for each set" checked={lines} onChange={toggle} /></div>
    {lines && <>
      <div className="plan-set plan-set-titles" aria-hidden="true"><span />{fields.map(({ field, title }) => <span key={field}>{title}</span>)}</div>
      {sets.map((set, index) => <div className="plan-set" key={index}>
        <strong>Set {index + 1}</strong>
        {fields.map(({ field, decimal = false }) => <NumberField key={field} decimal={decimal} aria-label={`Set ${index + 1} ${field}`} value={Number(set[field]) || 0} onChange={value => onChange(sets.map((item, at) => at === index ? { ...item, [field]: value } : item))} />)}
      </div>)}
    </>}
  </div>
}
