import { Button } from '../ui.jsx'
import { confirmSheet } from '../../sheets.jsx'

const NEW_MEAL = 'New meal'
const foodHasText = item => [item.name, item.portion, item.notes].some(text => text?.trim())
const mealHasText = meal => !!(meal.notes?.trim() || meal.items.some(foodHasText) || ![NEW_MEAL, ''].includes(meal.name.trim()))

export default function DietPlanEditor({ value, onChange }) {
  const change = edit => { const copy = structuredClone(value); edit(copy); onChange(copy) }
  const remove = (hasText, name, message, edit) => {
    if (!hasText) change(edit)
    else confirmSheet({ title: `Remove ${name}?`, message, confirmText: 'Remove', cancelText: 'Keep it', danger: true, onConfirm: () => change(edit) })
  }

  return <div className="coaching-editor">
    <label><span>Diet name</span><input value={value.name} onChange={event => change(diet => { diet.name = event.target.value })} /></label>
    <label><span>General notes</span><textarea value={value.notes} onChange={event => change(diet => { diet.notes = event.target.value })} /></label>
    {value.meals.map((meal, mi) => <section className="coaching-meal" key={meal.id} aria-label={meal.name || `Meal ${mi + 1}`}>
      <div className="coaching-meal-head">
        <label><span>Meal</span><input value={meal.name} onChange={event => change(diet => { diet.meals[mi].name = event.target.value })} /></label>
        <Button type="button" icon="trash" aria-label={`Remove meal: ${meal.name.trim() || mi + 1}`} onClick={() => remove(mealHasText(meal), meal.name.trim() || 'this meal', 'The meal and every food in it will be taken out.', diet => { diet.meals.splice(mi, 1) })} />
      </div>
      {meal.items.map((item, ii) => <div className="coaching-diet-item" key={ii}>
        <label><span>Food</span><input value={item.name} onChange={event => change(diet => { diet.meals[mi].items[ii].name = event.target.value })} /></label>
        <label><span>Portion</span><input placeholder="e.g. 60 g" value={item.portion} onChange={event => change(diet => { diet.meals[mi].items[ii].portion = event.target.value })} /></label>
        <Button type="button" icon="trash" aria-label={`Remove ${item.name.trim() || `food ${ii + 1}`}`} onClick={() => remove(foodHasText(item), item.name.trim() || 'this food', `It will be taken out of ${meal.name.trim() || 'this meal'}.`, diet => { diet.meals[mi].items.splice(ii, 1) })} />
      </div>)}
      <Button type="button" icon="plus" onClick={() => change(diet => { diet.meals[mi].items.push({ name: '', portion: '', notes: '' }) })}>Add food</Button>
    </section>)}
    <Button type="button" icon="plus" onClick={() => change(diet => { diet.meals.push({ id: crypto.randomUUID(), name: NEW_MEAL, notes: '', items: [] }) })}>Add meal</Button>
  </div>
}
