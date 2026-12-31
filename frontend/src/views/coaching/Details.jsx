import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { coachingApi, coachingMutation, mutationId, retryableCoachingMutation } from '../../lib/coaching/api.js'
import { ACTIVITIES, ALLERGIES, DIETS, GOALS, HEALTH, MEALS, STEPS, STEP_NAMES, answered, blankAnswers, careOf, listed, missingForDiet, problemOf, startValue, summaryOf, wheel, withAnswer, without } from '../../lib/coaching/details.js'
import { onTop, withOwn } from '../../lib/coaching/details-merge.js'
import { coachingDoor } from '../../lib/coaching/doors.js'
import { loadProblem, niceTime } from '../../lib/coaching/words.js'
import { lastBW } from '../../lib/history.js'
import { KG_PER_LB } from '../../lib/units.js'
import { t } from '../../lib/i18n.js'
import { same } from '../../lib/state.js'
import { useLeaveGuard } from '../../lib/leave-guard.js'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import Icon from '../../components/Icon.jsx'
import Wheel from '../../components/Wheel.jsx'
import { Button, ConflictBanner, Row, Segmented, Skeleton } from '../../components/ui.jsx'

const YEAR = new Date().getFullYear()
const DAY = 24 * 60 * 60 * 1000
const english = (text, ...values) => values.reduce((all, value, i) => all.replaceAll(`{${i}}`, value), text)
const kilos = (weight, unit) => weight ? unit === 'lb' ? weight * KG_PER_LB : weight : null

// The seven short pages, for three people: 'own' answers nobody else sees, a 'client' who shares them with
// the trainer, and a 'trainer' who fills them in for a client. The page is in the address
// (?page= in a row, ?edit= one page alone), so that the browser's Back goes one page back.
export default function Details({ mode }) {
  const { relationshipId } = useParams()
  const nav = useNavigate(), { pathname, state: from } = useLocation(), [params] = useSearchParams()
  const own = mode === 'own', trainer = mode === 'trainer', say = trainer ? english : t
  const store = useCoachingStore()
  const S = useStore(state => state.S), user = useStore(state => state.user)
  const workspace = trainer ? store.trainerWorkspace : store.ownViewedWorkspace
  const theirs = own || workspace?.relationship?.id !== relationshipId ? null : workspace
  const name = own ? '' : (trainer ? theirs?.client?.name : theirs?.trainer?.displayName) || ''

  const [saved, setSaved] = useState(null)       // what the server has, see fetched
  const [mine, setMine] = useState(null)         // { first, answers }: first is what the pages opened with
  const [turned, setTurned] = useState(null)     // the wheels, until Next or Done
  const [error, setError] = useState(''), [failed, setFailed] = useState(null), [busy, setBusy] = useState(false), [conflict, setConflict] = useState(false)
  const alone = useRef(null), sent = useRef(null), title = useRef(null), alive = useRef(true), shown = useRef(null)

  const path = own ? '/details' : '/client-details', query = own ? '' : `?relationshipId=${encodeURIComponent(relationshipId)}`
  const start = (data, answers) => { setSaved(data); setMine({ first: answers, answers }) }
  // { details, askedAt, answers }. What the client has filled in alone is offered to the trainer: `alreadyMine` when the trainer
  // has nothing yet, `added` when it goes into what is open there. Nothing is sent before the client says so.
  const fetched = async () => {
    const [data, ownOnes] = await Promise.all([coachingApi(path + query), mode === 'client' && coachingApi('/details')])
    if (!ownOnes) return { ...data, answers: data.details?.answers }
    const { answers, added } = withOwn(data.details?.answers, ownOnes.details?.answers)
    return { ...data, answers: data.details || ownOnes.details ? answers : null, added, alreadyMine: !data.details && !!ownOnes.details, ownVersion: ownOnes.details?.version || 0 }
  }
  const load = async () => {
    setFailed(null)
    try {
      const [data, coaching] = await Promise.all([fetched(), !own && store[trainer ? 'loadTrainerWorkspace' : 'loadOwnWorkspace'](relationshipId)])
      // The shared answers went with the coaching; a client's own are still there.
      if (mode === 'client' && coaching?.relationship.status === 'ended') return alive.current && nav('/details', { replace: true, state: from })
      const blank = { ...blankAnswers(), units: { height: 'cm', weight: S.unit === 'lb' ? 'lb' : 'kg' } }
      if (alive.current) start(data, data.answers || blank)
    } catch (problem) { if (alive.current && !problem.away) setFailed(problem) }
  }
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false } }, [mode, relationshipId])

  const { details, askedAt, alreadyMine, added, ownVersion } = saved || {}, answers = mine?.answers
  const edit = STEPS.includes(params.get('edit')) ? params.get('edit') : null
  const page = edit || [...STEPS, 'check', 'sent'].find(one => one === params.get('page')) || (trainer ? 'card' : details || alreadyMine ? 'check' : 'start')
  const step = STEPS.includes(page) ? page : null
  const asking = alreadyMine && page === 'check'
  const change = patch => { setError(''); setMine(now => ({ ...now, answers: withAnswer(step, now.answers, patch) })) }
  const dirty = !!mine && (!same(mine.answers, mine.first) || !!turned)
  useLeaveGuard(dirty, { title: say('Leave without saving?'), message: say('What you typed here will be lost.'), confirmText: say('Leave'), cancelText: say('Stay here') },
    // Back from one answer that was changed; "Keep" is Done.
    edit && alone.current && (turned || !same(answers, alone.current)) ? { title: say('Keep this change?'), confirmText: say('Keep'), cancelText: say('Don’t keep'), onKeep: () => next(), anywhere: trainer } : null)

  // The trainer's page shows answers as soon as the client has sent them.
  useEffect(() => {
    if (page !== 'card') return
    store.startRevalidation(async () => { const data = await coachingApi(path + query); if (alive.current && shown.current === 'card') start(data, data.details?.answers || blankAnswers()) })
    return store.stopRevalidation
  }, [page])
  // One page changed alone: leaving it without Done leaves everything as it was.
  useEffect(() => {
    if (!edit || !saved) return
    alone.current = mine.answers
    return () => { const was = alone.current; if (was) setMine(now => ({ ...now, answers: was })) }
  }, [edit, !!saved])
  useEffect(() => {
    setTurned(null); setError('')
    if (shown.current && shown.current !== page) { window.scrollTo(0, 0); title.current?.focus({ preventScroll: true }) }
    if (saved) shown.current = page
  }, [page, !!saved])

  const go = search => nav({ pathname, search }, { state: from })
  const back = (fallback = pathname) => window.history.state?.idx > 0 ? nav(-1) : nav(fallback, { replace: true })
  const home = trainer ? `/studio/clients/${relationshipId}` : from?.back || (own ? '/settings' : `/coaching/${relationshipId}`)

  const onward = () => params.get('back') === 'diet' ? back(`${home}/diet`) : back()

  // Nobody may write the shared answers any more once coaching has ended, and the server then does not know them.
  const why = problem => !own && problem.code === 'NOT_FOUND' ? trainer ? `Coaching with ${name || 'this client'} has ended.` : t('Coaching has ended. Your own answers are still in Settings.')
    // Two typed texts joined can be longer than the server takes.
    : problem.fields?.otherAllergy || problem.fields?.injury ? say('The text under “{0}” is too long. Tap that line and make it shorter.', say(STEP_NAMES[problem.fields.otherAllergy ? 'food' : 'health']))
    : problem.status ? problem.message : say('Could not connect. Check your internet, then try again.')
  const save = async (what, after) => {
    const body = { ...(own ? {} : { relationshipId }), ...(mode === 'client' && { ownVersion }), expectedVersion: details?.version || 0, answers: what }, print = JSON.stringify(body)
    // Trying again after a lost answer sends the same request, so that it is saved once.
    if (sent.current?.print !== print) sent.current = { print, id: mutationId() }
    setBusy(true); setError('')
    try {
      const result = await retryableCoachingMutation(path, { ...body, mutationId: sent.current.id }, { method: 'PUT', owner: user?.id })
      if (!alive.current) return
      alone.current = null
      // At once, so that nothing counts as unsaved when the page is left.
      flushSync(() => { setConflict(false); setTurned(null); start({ details: { ...details, ...result }, askedAt, ownVersion: ownVersion + 1 }, result.answers) })          // sharing saves the own ones too
      if (!own) (trainer ? store.loadTrainerWorkspace(relationshipId) : store.refreshOwnCoaching()).catch(() => {})
      after()
    } catch (problem) {
      if (problem.code !== 'VERSION_CONFLICT') { if (alive.current && !problem.away) setError(why(problem)); return }
      try {
        const data = await fetched(), latest = data.answers || blankAnswers()
        if (!alive.current) return
        alone.current = alone.current && latest
        setSaved(data); setTurned(null); setConflict(true)
        setMine({ first: latest, answers: onTop(latest, mine.first, what) })
        window.scrollTo(0, 0)
      } catch { if (alive.current) setError(say('Could not connect. Check your internet, then try again.')) }
    } finally { if (alive.current) setBusy(false) }
  }

  const lastWeight = trainer ? kilos(theirs?.checkIn?.weightValue, theirs?.checkIn?.weightUnit) : kilos(lastBW(S)?.w, S.unit)
  // What the person turned, what is stored, or a weight from a weigh-in. Where a wheel starts without one of them is no answer.
  const known = answers && { heightCm: answers.heightCm, weightKg: (edit && from?.weightKg) || answers.weightKg || lastWeight || null, ...turned }
  const leaveStep = next => {
    if (!edit) { setMine(now => ({ ...now, answers: next })); setTurned(null); return go(`?page=${STEPS[STEPS.indexOf(step) + 1] || 'check'}`) }
    if (trainer) return save(next, onward)
    alone.current = null
    flushSync(() => { setMine(now => ({ ...now, answers: next })); setTurned(null) }); back()
  }
  const next = () => {
    if (busy) return
    const problem = problemOf(step, answers, YEAR)
    if (problem) { setError(say(problem)); document.getElementById('birth-year')?.focus(); return }
    leaveStep(step === 'body' ? withAnswer('body', answers, known) : answers)
  }
  // In the row of pages a turned wheel is an answer at once, so that Back keeps it like the others.
  const turn = patch => { setTurned(now => ({ ...now, ...patch })); if (!edit) change(patch) }
  const drop = () => { leaveStep(without(step, answers)); setBusy(now => now && 'drop') }          // which button shows that it works
  const send = () => save(answers, () => {
    if (trainer) return nav(pathname)
    if (!own) return go('?page=sent')
    useUI.getState().toast(t('Your details are saved. You find them in Settings.'))
    nav('/settings')
  })
  const ask = async () => {
    setBusy(true); setError('')
    try {
      const result = await coachingMutation('/client-details/ask', { relationshipId })
      if (alive.current) setSaved(now => ({ ...now, askedAt: result.askedAt }))
      useUI.getState().toast(`${name} gets a message on the phone.`)
    } catch (problem) { if (alive.current) setError(why(problem)) }
    if (alive.current) setBusy(false)
  }

  const heading = text => <h1 ref={title} tabIndex={-1}>{text}</h1>
  const problem = error && <p className="details-error" role="alert">{error}</p>
  const rows = action => <div className="sect-b details-list">{STEPS.map(one => {
    const value = summaryOf(one, answers, { t: say, own: !trainer, year: YEAR })
    return <Row key={one} title={say(STEP_NAMES[one])} subtitle={value || <span className="miss">{say('Not answered')}</span>} accessory="chevron" onClick={() => action(one)} />
  })}</div>

  if (page === 'card') {
    const justAsked = !!askedAt && Date.now() - new Date(askedAt) < DAY
    return <CoachingShell mode="trainer" title={name ? `${name}’s details` : 'Details'} eyebrow="Client workspace" action={<Button icon="chevronLeft" onClick={() => nav(home)}>Back</Button>}>
      {failed && <section className="coaching-panel"><p className="coaching-error" role="alert">{loadProblem(failed)}</p><Button onClick={load}>Try again</Button></section>}
      {!saved ? !failed && <section className="coaching-panel" role="status" aria-label="Loading"><Skeleton style={{ height: 20, width: '55%' }} /></section>
        : <section className="coaching-panel">{details
          ? <TrainerCard {...{ details, name, rows }} onEdit={one => go(`?edit=${one}`)} onDiet={() => nav(`${home}/diet`)} />
          : <>
            <h2>Not filled in yet</h2>
            <p>{askedAt ? `You asked ${name} on ${niceTime(askedAt)}.` : `${name} got the questions when joining.`}{justAsked && ' You can ask again after a day.'}</p>
            <div className="coaching-actions" style={{ margin: '14px 0' }}>
              <Button variant="primary" onClick={() => go('?page=goal')}>Fill them in for {name}</Button>
              <Button disabled={busy || justAsked} onClick={ask}>Ask {name} again</Button>
            </div>
            {problem}
            <p>The same short pages. Good for a client who sits next to you or is on the phone.</p>
          </>}</section>}
    </CoachingShell>
  }

  const at = step ? STEPS.indexOf(step) : page === 'check' ? STEPS.length : -1
  const bar = step ? trainer ? `${name}’s details` : t('Your details') : page === 'check' ? trainer ? `${name}’s details` : t('Your answers') : own ? t('Your profile') : t('Coaching with {0}', name)
  const later = () => nav('/home')
  const has = !!step && !!answers && answered(step, answers), ready = has || (step === 'body' && !!known && answered(step, known))
  const first = params.has('joined')          // right after joining: there is no page to go back to

  return <div className="narrow details" onKeyDown={event => event.key === 'Enter' && event.target.tagName === 'INPUT' && next()}>
    <div className="details-bar">
      {page !== 'sent' && !(first && page === 'start') &&
        <button className="iconbtn" aria-label={say('Back')} onClick={() => params.has('page') || edit ? onward() : first ? later() : nav(home)}><Icon name="chevronLeft" /></button>}
      <p>{saved ? bar : say('Your details')}{step && !edit && <small>{say('Step {0} of {1}', at + 1, STEPS.length)}</small>}</p>
    </div>
    {at >= 0 && !edit && !asking && saved && <div className="details-steps" aria-hidden="true">{[...STEPS, 'check'].map((one, i) => <i key={one} className={i <= at ? 'on' : undefined} />)}</div>}
    {conflict && <ConflictBanner message={say('Somebody else changed these answers, or you did on another device. What you changed here is still here. Check it, then save again.')} />}

    {!saved ? failed ? <>
      <p className="details-error" role="alert">{failed.status ? failed.message : say('Could not connect. Check your internet, then try again.')}</p>
      <Button variant="primary" onClick={load}>{say('Try again')}</Button>
      <Button onClick={later}>{say('Later')}</Button>
    </> : <div role="status" aria-label={say('Loading…')}><Skeleton style={{ height: 28, width: '70%' }} /></div>

      : page === 'start' ? <>
        {first && <div className="details-joined"><Icon name="checkCircle" /><span>{t('You joined {0}’s coaching', name)}</span></div>}
        {heading(own ? t('A few questions about you') : t('Help {0} make a plan that fits you', name))}
        <p>{t('Seven short pages. You mostly tap, and you can skip any page.')}</p>
        <div className="sect-b">
          <Row title={t('Who sees it?')} subtitle={own ? t('Only you. If a trainer invites you later, you choose whether to share it.') : t('{0}, and no other client.', name)} />
          <Row title={t('What is it for?')} subtitle={own ? t('The coach in the app, and your trainer if you join one.') : t('Your workouts and your diet.')} />
          <Row title={t('Changed your mind?')} subtitle={t('Change or delete an answer at any time.')} />
        </div>
        <div className="details-foot">
          <Button variant="primary" onClick={() => nav({ pathname, search: '?page=goal' }, { state: from })}>{t('Start now')}</Button>
          <Button onClick={first ? later : () => nav(home)}>{t('Later')}</Button>
        </div>
      </>

      : page === 'sent' ? <>
        <div className="details-joined"><Icon name="checkCircle" /><span>{t('Thank you, {0}', user?.name)}</span></div>
        {heading(t('{0} has your answers and can start on your plan.', name))}
        <div className="details-foot">
          <Button variant="primary" onClick={() => nav(`/coaching/${relationshipId}`)}>{t('Done')}</Button>
          <Button onClick={() => go('?page=check')}>{t('See or change my answers')}</Button>
        </div>
      </>

      : page === 'check' ? <>
        <div>
          {heading(asking ? t('Share these with {0}?', name) : say('Is this right?'))}
          <p className="details-sub">{asking && t('You filled these in before. {0} sees them only if you send them.', name) + ' '}{say('Tap a line to change it.')}</p>
        </div>
        {!own && !trainer && details && details.filledBy !== 'client' && <p className="details-filled">{details.filledBy === 'trainer' ? t('Filled in by {0}', name) : t('Filled in by you and {0}', name)}</p>}
        {added && <p className="details-sub">{t('Some answers come from your own details. {0} sees them only if you send them.', name)}</p>}
        {rows(one => go(`?edit=${one}`))}
        <div className="details-foot">
          {problem}
          <Button variant="primary" loading={busy} disabled={!details && !STEPS.some(one => answered(one, answers))} onClick={send}>{own || trainer ? say('Save') : t('Send to {0}', name)}</Button>
          {asking && <Button onClick={later}>{t('Not now')}</Button>}
        </div>
      </>

      : <>
        <Question {...{ step, answers, change, known, turn, name, own, trainer, say, heading, problem }} coached={!own || coachingDoor(store.ownWorkspace, store.bootstrap).active} />
        <div className="details-foot">
          {step !== 'about' && problem}
          <Button variant={edit || ready ? 'primary' : 'secondary'} loading={busy === true} disabled={busy === 'drop'} onClick={next}>{edit ? say('Done') : ready ? say('Next') : say('Skip')}</Button>
          {edit ? has && <Button loading={busy === 'drop'} disabled={busy === true} onClick={drop}>{say('Remove this answer')}</Button> : step === 'body' && ready && <Button onClick={drop}>{say('Skip')}</Button>}
        </div>
      </>}
  </div>
}

// `say` translates, except on a trainer's pages, which are English like the rest of the studio.
// `coached`: a trainer uses the answers. Without one nobody works out food or meals from them, so nothing says so.
function Question({ step, answers: a, change, known, turn, name, own, trainer, coached, say, heading, problem }) {
  const one = (list, key) => <div className="sect-b details-list">{list.map(item => {
    const sub = trainer && item.theirSub || item.sub, on = a[key] === item.id
    return <button key={item.id} className="lrow tap" aria-pressed={on} onClick={() => change({ [key]: item.id })}>
      <span className="lrow-m"><span className="lrow-t">{say(trainer && item.theirLabel || item.label)}</span>{sub && <span className="lrow-s">{say(sub)}</span>}</span>{on && <Icon name="check" className="lrow-k" />}
    </button>
  })}</div>
  const box = (label, on, patch) => <button key={label} role="checkbox" aria-checked={on} className="lrow tap" onClick={() => change(patch)}>
    <span className={'chk' + (on ? ' on' : '')}><Icon name="check" /></span><span className="lrow-m"><span className="lrow-t">{label}</span></span>
  </button>
  const choice = (label, options, value, onChange) => <div role="group" aria-label={label}><Segmented options={options} value={value} onChange={onChange} /></div>

  if (step === 'goal') return <>{heading(trainer ? `What does ${name} want most?` : t('What do you want most?'))}{one(GOALS, 'goal')}</>
  if (step === 'about') return <>
    <div>{heading(trainer ? `About ${name}` : t('About you'))}{coached && <p className="details-sub">{trainer ? `Used to work out how much food ${name} needs.` : t('Used to work out how much food you need.')}</p>}</div>
    <div><label className="details-label" htmlFor="birth-year">{say('Year of birth')}</label>
      <input id="birth-year" className="input" inputMode="numeric" autoComplete="off" maxLength={4} placeholder={say('For example {0}', 1997)} value={a.birthYear ?? ''} aria-invalid={!!problem || undefined}
        onChange={event => change({ birthYear: Number(event.target.value.replace(/\D/g, '')) || null })} /></div>
    {problem}
    <div><p className="details-label">{say('Sex')}</p>
      {choice(say('Sex'), [{ value: 'f', label: say('Female') }, { value: 'm', label: say('Male') }], a.sex, sex => change({ sex }))}
      <p className="details-sub" style={{ marginTop: 7 }}>{coached && say('The formula only knows these two.') + ' '}{trainer ? `Ask ${name} if you are not sure.` : t('Pick what fits your body best, or leave it open.')}</p></div>
  </>
  if (step === 'body') return <>
    <div>{heading(say('Height and weight'))}<p className="details-sub">{trainer ? `Scroll to ${name}’s. A rough number is fine.` : t('Scroll to yours. A rough number is fine.')}</p></div>
    <div className="wheels">
      <Measure kind="height" label={say('Height')} unitLabel={say('Unit of height')} units={['cm', 'ft']} unit={a.units.height} value={startValue('height', { ...a, ...known })} onTurn={heightCm => turn({ heightCm })} onUnit={height => change({ units: { height } })} />
      <Measure kind="weight" label={say('Weight')} unitLabel={say('Unit of weight')} units={['kg', 'lb']} unit={a.units.weight} value={startValue('weight', { ...a, ...known })} onTurn={weightKg => turn({ weightKg })} onUnit={weight => change({ units: { weight } })} />
    </div>
  </>
  if (step === 'act') return <>{heading(trainer ? `What is a normal day like for ${name}?` : t('What is a normal day like?'))}{one(ACTIVITIES, 'activity')}</>
  if (step === 'food') {
    const chip = (id, label, on) => <button key={id} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => change({ allergies: id })}>{on && <Icon name="check" />}{label}</button>
    return <>
      {heading(trainer ? `What does ${name} eat?` : t('What do you eat?'))}
      {choice(say('Kind of food'), DIETS.map(diet => ({ value: diet.id, label: say(!trainer && diet.ownLabel || diet.label) })), a.diet, diet => change({ diet }))}
      <div><p className="details-label">{say('Food allergies')}</p>
        <div className="chips" role="group" aria-label={say('Food allergies')}>{chip('none', say('No allergy'), a.allergies?.length === 0)}{ALLERGIES.map(({ id, label }) => chip(id, say(label), !!a.allergies?.includes(id)))}</div></div>
      <input className="input" maxLength={60} autoComplete="off" placeholder={say('Another allergy')} aria-label={say('Another allergy')} value={a.otherAllergy} onChange={event => change({ otherAllergy: event.target.value })} />
      {(coached || a.otherAllergy.trim()) && <p className="details-sub">{!a.otherAllergy.trim() ? say('What you tick here never shows up in the suggested meals.')
        : trainer ? 'You have to check the food you typed yourself. The app can’t do that.' : own ? t('The app can’t check the food you typed. Look out for it yourself.') : t('{0} has to check the food you typed. The app can’t do that by itself.', name)}</p>}
    </>
  }
  if (step === 'meals') return <>{heading(trainer ? `When does ${name} usually eat?` : t('When do you usually eat?'))}
    <div className="sect-b details-list">{MEALS.map(meal => box(say(meal.label), !!a.meals?.includes(meal.id), { meals: meal.id }))}</div></>
  return <>
    <div>{heading(trainer ? `Does any of this fit ${name}?` : t('Does any of this fit you?'))}
      <p className="details-sub">{trainer ? `Only write down what ${name} told you.` : own ? coached ? t('It keeps your plan safe. Nobody else sees your answer.') : t('Nobody else sees your answer.') : t('It keeps your plan safe. {0} sees your answer.', name)}</p></div>
    <div className="sect-b details-list">{box(say('None of these'), a.health?.length === 0, { health: 'none' })}
      {HEALTH.filter(({ id }) => id !== 'preg' || a.sex !== 'm').map(({ id, label }) => box(say(label), !!a.health?.includes(id), { health: id }))}</div>
    {a.health?.includes('pain') && <input className="input" maxLength={60} autoComplete="off" placeholder={say('Where? For example left knee')} aria-label={say('Where is the injury or pain?')} value={a.injury} onChange={event => change({ injury: event.target.value })} />}
    <div className="sect-b details-list">{box(trainer ? `${name} would rather not say` : t('I’d rather not say'), a.healthHidden, { healthHidden: !a.healthHidden })}</div>
  </>
}

function Measure({ kind, label, unitLabel, units, unit, value, onTurn, onUnit }) {
  const { values, text, toStored, nearest } = useMemo(() => wheel(kind, unit), [kind, unit])
  return <div>
    <p className="details-label">{label}</p>
    <Wheel label={label} values={values} text={text} at={nearest(value)} onChange={index => onTurn(toStored(values[index]))} />
    <div role="group" aria-label={unitLabel}><Segmented options={units.map(one => ({ value: one, label: one }))} value={unit} onChange={onUnit} /></div>
  </div>
}

function TrainerCard({ details: { answers, filledBy }, name, rows, onEdit, onDiet }) {
  const care = careOf(answers), missing = missingForDiet(answers)
  const note = (tone, children) => <div className={`inline-banner banner-${tone}`}><Icon name="warning" /><span className="inline-banner-m">{children}</span></div>
  return <>
    <p className="details-filled">Filled in by {filledBy === 'trainer' ? 'you' : filledBy === 'both' ? `${name} and you` : name}</p>
    <div className="details-notes">
      {care.length ? note('danger', <><strong>{listed(care)}.</strong> The app won’t suggest targets. Ask for a doctor’s or dietitian’s advice first.</>)
        : !answered('health', answers) || answers.healthHidden ? note('warn', <><strong>Health is open.</strong> Ask {name} before you set targets.</>) : null}
      {missing.length > 0 && note('warn', <><strong>Missing for the diet:</strong> {missing.join(', ')}.</>)}
      {answers.otherAllergy.trim() && note('danger', <><strong>Allergy: {answers.otherAllergy.trim()}.</strong> The app can’t check this one. Check every meal yourself.</>)}
    </div>
    {rows(onEdit)}
    <Button variant="primary" style={{ marginTop: 14 }} onClick={onDiet}>Make a diet for {name}</Button>
  </>
}
