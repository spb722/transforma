// What was eaten instead of a meal of the diet: one list, filled by searching our foods or with a note.
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { kcal, MealTrouble, nameOf, number, useMyMeals } from '../../components/coaching/Meals.jsx'
import { addFoodTo, addNoteTo, caloriesOf, changePlate, findFoods, markOf, oftenFoods, PLATE_MOST, plateSum } from '../../lib/coaching/meals.js'
import { half } from '../../lib/coaching/diet-maker.js'
import { loadProblem } from '../../lib/coaching/words.js'
import { useOwnWorkspace } from '../../lib/coaching/use-own-workspace.js'
import { keepFocus } from '../../lib/focus.js'
import { useLeaveGuard } from '../../lib/leave-guard.js'
import { Button } from '../../components/ui.jsx'
import Icon from '../../components/Icon.jsx'
import { t } from '../../lib/i18n.js'

export default function WhatDidYouEat() {
  const { relationshipId, date, mealId } = useParams(), nav = useNavigate()
  const { workspace, loaded, error, load } = useOwnWorkspace(relationshipId), my = useMyMeals(workspace)
  const diet = `/coaching/${relationshipId}/diet`, back = () => (window.history.state?.usr?.inside ? nav(-1) : nav(diet, { replace: true }))
  const day = my && [my.today, my.yesterday].includes(date) ? my.on(date) : null, meal = day?.meals.find(one => one.id === mealId)
  // The trainer can send a diet without this meal at any moment: what was entered until then is saved.
  const unsaved = useRef(null), gone = loaded && !!workspace && !meal
  useEffect(() => { if (gone) unsaved.current?.() }, [gone])
  if (gone) return <Navigate to={diet} replace />
  return <CoachingShell mode="client" title={t('What did you eat?')} eyebrow={meal && `${nameOf(meal)} · ${t(date === my.today ? 'Today' : 'Yesterday')}`} action={<Button icon="chevronLeft" onClick={back}>{t('Back')}</Button>}>
    {meal ? <Plate {...{ my, date, meal, back, unsaved }} mark={markOf(day.marks, date, mealId)} />
      : <section className="coaching-panel">{error ? <div className="coaching-error" role="alert"><p>{t(loadProblem(error))}</p><Button onClick={load}>{t('Try again')}</Button></div> : <p role="status">{t('Loading…')}</p>}</section>}
  </CoachingShell>
}

function Plate({ my, date, meal, mark, back, unsaved }) {
  const { foods, showCalories } = my, [plate, setPlate] = useState(mark?.items || []), [changed, setChanged] = useState(false)
  const [text, setText] = useState(''), [left, setLeft] = useState(false)
  const typed = text.trim(), dirty = !left && (!!typed || changed)
  const { calories, open } = plateSum(plate), planned = mark?.planned?.calories ?? caloriesOf(meal)
  const store = () => my.save(date, meal.id, { kind: 'other', note: mark?.kind === 'other' ? mark.note : '', items: typed ? addNoteTo(plate, text) : plate })
  const done = () => { if (dirty) store(); setLeft(true); setTimeout(back) }
  useEffect(() => { unsaved.current = dirty ? store : null })
  useLeaveGuard(dirty, {}, dirty ? { title: t('Keep this change?'), confirmText: t('Keep'), cancelText: t('Don’t keep'), onKeep: done, anywhere: true } : null)
  const change = (next, ...focus) => { setPlate(next); setChanged(true); keepFocus(...focus, '.meal-find input') }
  const put = (next, at = next.length - 1) => { setText(''); change(next, `[data-item="${at}"] button:last-child`) }
  const add = foodId => { const next = addFoodTo(plate, foods, foodId); put(next, next.findIndex(item => item.foodId === foodId)) }
  const most = i => changePlate(plate, i, 1)[i].count === plate[i].count
  const hits = !foods ? [] : typed ? findFoods(foods, text) : plate.length ? [] : oftenFoods(foods, my.on(date).marks)
  const full = plate.length >= PLATE_MOST
  return <div className="meals">
    <MealTrouble />
    {plate.length > 0 && <div className="meal-plate">{plate.map((item, i) => item.foodId
      ? <div key={item.foodId} data-item={i} className="meal-item">
        <span className="n">{item.name}{showCalories && item.calories != null && <small>{kcal(item.calories)}</small>}<small>{t('One is {0}', foods?.[item.foodId]?.serving.name || item.unit)}</small></span>
        <span className="dm-step"><button type="button" aria-label={t('Less {0}', item.name)} onClick={() => change(changePlate(plate, i, -1), '.meal-item button')}><Icon name="minus" /></button><output aria-live="polite">{half(item.count)}</output>
          <button type="button" aria-label={t('More {0}', item.name)} aria-disabled={most(i)} onClick={() => most(i) || change(changePlate(plate, i, 1))}><Icon name="plus" /></button></span></div>
      : <div key={`note ${i}`} data-item={i} className="meal-item"><span className="n">{item.note}<small>{t(showCalories ? 'A note, without calories' : 'A note')}</small></span>
        <button type="button" className="meal-remove" aria-label={t('Remove {0}', item.note)} onClick={() => change(plate.filter((_, at) => at !== i), '.meal-item button')}><Icon name="xmark" /></button></div>)}</div>}
    {!foods && <p className="dm-sub">{t('The food list needs internet. You can write a note.')}</p>}
    {full ? <p className="dm-sub">{t('That is the most for one meal.')}</p> : <div className="meal-find">
      <input value={text} maxLength={60} autoComplete="off" aria-label={t(foods ? 'Search a food' : 'Write a note')} placeholder={t(!foods ? 'Write a note' : plate.length ? 'Add another food' : 'Search a food')}
        onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.target.blur() }} />
      {!typed && hits.length > 0 && <h2 className="dm-label">{t('Eaten often')}</h2>}
      {hits.map(food => <button key={food.foodId} type="button" onClick={() => add(food.foodId)}>
        <span className="n">{food.name}<small>{[food.serving, showCalories && food.calories != null && kcal(food.calories)].filter(Boolean).join(' · ')}</small></span><Icon name="plus" /></button>)}
      {typed && <button type="button" className="own" onClick={() => put(addNoteTo(plate, text))}>
        <span className="n">{t('Add “{0}” as a note', typed)}{foods && <small>{t(hits.length ? 'If none of these is right' : 'It is not in our food list yet')}</small>}</span><Icon name="pencil" /></button>}
    </div>}
    <div className="dm-foot">
      {plate.length > 0 && showCalories && <div className="meal-line"><span>{calories == null ? t('A note, without calories') : <b>{t(open ? 'About {0} kcal, without your note' : 'About {0} kcal', number(calories))}</b>}</span>{planned != null && <span className="dm-sub">{t('planned {0}', number(planned))}</span>}</div>}
      <Button variant={plate.length || dirty ? 'primary' : 'secondary'} onClick={done}>{plate.length || (dirty && !typed) ? t('Save') : typed ? t('Save as a note') : t('Leave it at “Something else”')}</Button>
    </div>
  </div>
}
