import { useState } from 'react'
import { searchFoods, toggleLeaveOut, toggleUseOften } from '../../lib/coaching/diet-maker.js'
import { Button } from '../ui.jsx'
import Icon from '../Icon.jsx'

// Finds a food in the list: to add it to a meal (`onPick`), or to leave it out or use it often (`onChange`).
export default function FoodSheet({ foods, state, onPick, onChange, close }) {
  const [text, setText] = useState(''), [now, setNow] = useState(state)
  const change = next => { setNow(next); onChange(next) }
  const found = searchFoods(foods, now, text, { onlyAllowed: !!onPick })
  const kcal = food => `${food.serving.name}, ${Math.round(food.per100.calories * food.serving.grams / 100)} kcal, ${Math.round(food.per100.protein * food.serving.grams / 100)} g protein`
  return <div className="dm dm-food">
    <h3>{onPick ? 'Add a food' : 'Find a food'}</h3>
    <input value={text} onChange={event => setText(event.target.value)} placeholder="English or Malayalam" aria-label="Food name" autoComplete="off" />
    <div className="dm-found">{found.map(food => {
      const { id } = food
      if (onPick) return <button key={id} onClick={() => { onPick(id); close() }}><span className="n">{food.name}<small>{kcal(food)}</small></span><Icon name="plus" /></button>
      const out = now.leaveOut.includes(id), often = now.useOften.includes(id)
      return <div key={id}><span className="n">{food.name}<small lang="ml">{food.malayalam}</small></span>{food.allergy ? <span className="dm-chip no"><Icon name="lock" />Allergy</span> : <span className="dm-chips">
        <button className={`dm-chip ${out ? 'no' : ''}`} aria-pressed={out} aria-label={`Leave out ${food.name}`} onClick={() => change(toggleLeaveOut(now, id))}>{out && <Icon name="xmark" />}Leave out</button>
        <button className={`dm-chip ${often ? 'yes' : ''}`} aria-pressed={often} aria-label={`Use ${food.name} often`} onClick={() => change(toggleUseOften(now, id))}>{often && <Icon name="check" />}Often</button></span>}</div>
    })}{!found.length && <p className="dm-sub">Not in our list yet.</p>}</div>
    <Button variant="secondary" onClick={close}>{onPick ? 'Cancel' : 'Done'}</Button>
  </div>
}
