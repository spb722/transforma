import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import ContactTrainer from '../../components/coaching/ContactTrainer.jsx'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { loadProblem } from '../../lib/coaching/words.js'
import { Button } from '../../components/ui.jsx'
import { useSeen } from '../../lib/coaching/use-seen.js'
import { dateLocale, t } from '../../lib/i18n.js'

const NUTRIENTS = [['calories', 'Calories', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Carbs', 'g'], ['fat', 'Fat', 'g'], ['fibre', 'Fibre', 'g']]
const caloriesOf = meal => Math.round(meal.items.reduce((sum, item) => sum + (item.nutrition?.calories || 0), 0) / 10) * 10
const number = value => value.toLocaleString(dateLocale())
// English writes 1:30 pm, the other languages what is usual there.
const hours = () => ({ hour: 'numeric', minute: '2-digit', hour12: dateLocale().startsWith('en') || undefined })
const when = instant => new Date(instant).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', ...hours() })
// '8:00 AM' as this language writes it.
const clock = time => { const date = new Date(`2000/01/01 ${time}`); return Number.isNaN(date.getTime()) ? time : date.toLocaleTimeString(dateLocale(), hours()) }

export default function MyDiet() {
  const { relationshipId } = useParams(), nav = useNavigate()
  const { ownViewedWorkspace, ownWorkspace: savedWorkspace, loadOwnWorkspace } = useCoachingStore()
  const [error, setError] = useState(null)
  const load = useCallback(() => {
    setError(null)
    return loadOwnWorkspace(relationshipId).catch(setError)
  }, [relationshipId, loadOwnWorkspace])
  useEffect(() => { load() }, [load])
  // Without a connection, the copy saved on this device still says what to eat.
  const ownWorkspace = [ownViewedWorkspace, error && savedWorkspace].find(item => item?.relationship?.id === relationshipId) || null
  const diet = ownWorkspace?.diet, targets = diet?.content.targets
  useSeen(ownWorkspace, 'diet')

  return <CoachingShell mode="client" title={t('My diet')} eyebrow={t('Coaching')} action={<Button icon="chevronLeft" onClick={() => nav(`/coaching/${relationshipId}`)}>{t('Back')}</Button>}>
    {error && <div className="coaching-error" role="alert"><p>{t(loadProblem(error))}</p>{ownWorkspace && <p>{t('Showing the diet saved on this device. It may be out of date.')}</p>}<div className="coaching-actions"><Button onClick={load}>{t('Try again')}</Button></div></div>}
    {!ownWorkspace ? !error && <section className="coaching-panel"><p role="status">{t('Loading…')}</p></section>
      : !diet ? <section className="coaching-panel coaching-empty"><h2>{t('No diet yet')}</h2><p>{t('Contact your trainer if you expected one.')}</p><ContactTrainer number={ownWorkspace?.trainer?.whatsAppNumber} /></section>
        : <>
          <section className="coaching-panel"><h2>{targets ? t('Daily targets') : diet.content.name}</h2><p>{t('Updated {0}', when(diet.publishedAt))}</p>{diet.content.notes && <p>{diet.content.notes}</p>}
            {targets && <><dl className="diet-targets">{NUTRIENTS.filter(([key]) => targets[key] > 0).map(([key, label, unit]) =>
              <div key={key}><dt>{t(label)}</dt><dd>{number(targets[key])} {unit}</dd></div>)}</dl><p>{t('These numbers are estimates. Home cooking differs.')}</p></>}</section>
          {diet.content.meals.map(meal => <section className="coaching-panel" key={meal.id}>
            <h2>{meal.slot ? t(meal.name) : meal.name}</h2>{(meal.time || caloriesOf(meal) > 0) && <p>{[meal.time && clock(meal.time), caloriesOf(meal) > 0 && t('about {0} kcal', number(caloriesOf(meal)))].filter(Boolean).join(' · ')}</p>}{meal.notes && <p>{meal.notes}</p>}
            {meal.items.map((item, i) => <div className="coaching-food" key={i}><div><strong>{item.name}</strong>{item.notes && <p className="coaching-muted">{item.notes}</p>}</div><span>{item.portion.replace(/(\d) g\b/g, '$1\u00a0g')}</span></div>)}
          </section>)}
          <p className="coaching-muted">{t('Reading this page does not tell your trainer what you ate. Use your weekly check-in to say how it went.')}</p>
        </>}
  </CoachingShell>
}
