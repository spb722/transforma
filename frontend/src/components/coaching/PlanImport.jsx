import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, StatusBadge } from '../ui.jsx'
import ExerciseCatalogPicker from '../ExerciseCatalogPicker.jsx'
import { coachingMutation } from '../../lib/coaching/api.js'
import { confirmSheet } from '../../sheets.jsx'
import { buildImportPrompt, fixupMessage, matchName, normalizeName, parsePlanImport, rememberChoice, rememberedChoices, weekContents } from '../../lib/coaching/plan-import.js'

const WEEKDAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const setLabel = (exercise, unit) => exercise.sets.map(set => exercise.mode === 'cardio' ? `${set.minutes} min`
  : exercise.mode === 'time' ? `${set.seconds}s${set.weight ? ` @ ${set.weight} ${unit}` : ''}`
    : `${set.reps}${set.weight ? ` × ${set.weight} ${unit}` : ' reps'}`).join(' · ')
const pick = exercise => ({ exerciseId: exercise.id, name: exercise.n })

// Copy instructions → paste the AI's JSON → confirm exercise matches → save each week as a template.
const savedOn = iso => iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

export default function PlanImport({ unit: initialUnit = 'kg', clientName = 'your client', savedPlans = [], onReplace, onClose, onDone }) {
  const [step, setStep] = useState('copy')
  const [unit, setUnit] = useState(initialUnit)
  const [copied, setCopied] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)
  const [text, setText] = useState('')
  const [choices, setChoices] = useState({})
  const [confirmed, setConfirmed] = useState({})
  const [fromMemory, setFromMemory] = useState({}) // picks reused from an earlier import, shown so a wrong one gets noticed
  const [picking, setPicking] = useState(null)
  const [searching, setSearching] = useState(false)
  const [remember, setRemember] = useState(true)
  const [weekIndex, setWeekIndex] = useState(0)
  const [onlyChecks, setOnlyChecks] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fixCopied, setFixCopied] = useState(false)
  const [reviewKeys, setReviewKeys] = useState([]) // exercises the trainer has to look at, fixed when the review starts
  const [duplicate, setDuplicate] = useState(null) // { group, loadFirst } while asking "replace or keep both?"
  const [dupArmed, setDupArmed] = useState(false) // its buttons ignore taps for a moment, so a double tap on Save can't pick one
  useEffect(() => {
    setDupArmed(false)
    if (!duplicate) return
    const timer = setTimeout(() => setDupArmed(true), 800)
    return () => clearTimeout(timer)
  }, [duplicate])
  const [copyFailed, setCopyFailed] = useState('') // text the phone refused to copy, shown so it can be copied by hand
  const saved = useRef([]) // weeks already saved, so a retry after a failure doesn't duplicate them
  const savedName = useRef('') // name those weeks were saved under, so a retry keeps using it

  const prompt = buildImportPrompt(unit)
  const parsed = useMemo(() => text.trim() ? parsePlanImport(text) : null, [text])
  const plan = parsed?.plan

  // One entry per distinct exercise name, so a fix applies everywhere it appears.
  const names = useMemo(() => {
    const map = {}
    for (const week of plan?.weeks || []) for (const day of week.days) for (const exercise of day.exercises) {
      const key = normalizeName(exercise.name)
      map[key] ||= { name: exercise.name, count: 0, match: matchName(exercise.name) }
      map[key].count += 1
    }
    return map
  }, [plan])

  const startReview = () => {
    const remembered = rememberedChoices()
    const initial = {}, fromMemory = {}
    for (const [key, item] of Object.entries(names)) {
      // An exact library name always wins: an old remembered pick may have been a mistake.
      if (item.match.status === 'ok') initial[key] = pick(item.match.exercise)
      else if (remembered[key]) { initial[key] = remembered[key]; fromMemory[key] = true }
    }
    saved.current = []
    setReviewKeys(Object.keys(names).filter(key => !initial[key] || fromMemory[key]))
    setDuplicate(null)
    setChoices(initial)
    setConfirmed({})
    setFromMemory(fromMemory)
    setWeekIndex(0)
    setStep('review')
  }

  const choose = (key, choice) => {
    setChoices(current => ({ ...current, [key]: choice }))
    setConfirmed(current => ({ ...current, [key]: true }))
    setFromMemory(current => ({ ...current, [key]: false }))
    if (remember) rememberChoice(names[key].name, choice)
    setPicking(null)
    setSearching(false)
  }

  const statusOf = key => choices[key] ? (confirmed[key] ? 'confirmed' : fromMemory[key] ? 'remembered' : 'ok') : names[key].match.status
  const needsChoice = key => !choices[key] || fromMemory[key]
  const left = reviewKeys.filter(needsChoice)
  const unresolved = left.length
  const done = reviewKeys.length - unresolved
  const rememberedLeft = left.filter(key => fromMemory[key])
  const acceptRemembered = () => {
    setConfirmed(current => ({ ...current, ...Object.fromEntries(rememberedLeft.map(key => [key, true])) }))
    setFromMemory(current => ({ ...current, ...Object.fromEntries(rememberedLeft.map(key => [key, false])) }))
  }

  const copy = (value, done) => { setCopyFailed(''); const fail = () => setCopyFailed(value); navigator.clipboard ? navigator.clipboard.writeText(value).then(done, fail) : fail() }
  // Per-week count of exercises still needing a choice, for the week tabs.
  const toCheckIn = item => new Set(item.days.flatMap(day => day.exercises.map(exercise => normalizeName(exercise.name)).filter(needsChoice))).size
  const nextToCheck = () => {
    const index = plan.weeks.findIndex(item => toCheckIn(item) > 0)
    if (index < 0) return
    setWeekIndex(index)
    setOnlyChecks(true)
    setTimeout(() => document.querySelector('.coaching-import-row.needs')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60)
  }
  const cancel = () => text.trim() ? confirmSheet({ title: 'Stop getting this plan?', message: 'The answer you pasted and your exercise choices will be lost.', confirmText: 'Stop and lose it', danger: true, onConfirm: onClose }) : onClose()
  const copyFallback = copyFailed && <div className="coaching-import-fallback" role="alert"><p>Your phone didn't let us copy. Press and hold in the box below, choose <strong>Select all</strong>, then <strong>Copy</strong>.</p><textarea className="coaching-import-text" readOnly rows="8" value={copyFailed} aria-label="Message to copy" onFocus={event => event.target.select()} /></div>

  // Same name already in My saved plans? Ask first, so a second import doesn't quietly make a copy.
  const save = loadFirst => {
    if (saved.current.length) { write(loadFirst, savedName.current); return }
    const group = savedPlans.find(item => sameName(item.title, plan.name))
    if (group) setDuplicate({ group, loadFirst })
    else write(loadFirst, plan.name)
  }
  const copyName = () => { let n = 2; while (savedPlans.some(item => sameName(item.title, `${plan.name} (${n})`))) n += 1; return `${plan.name} (${n})` }
  const replaceAndSave = async () => {
    const { group, loadFirst } = duplicate
    setSaving(true)
    setError('')
    try { await onReplace(group) } catch (failure) { setSaving(false); setError(`Couldn't remove the old copy: ${failure.message}. Nothing new was saved.`); return }
    setDuplicate(null)
    write(loadFirst, plan.name, true)
  }
  const write = async (loadFirst, name, replaced = false) => {
    setSaving(true)
    setError('')
    setDuplicate(null)
    savedName.current = name
    const created = saved.current
    try {
      for (const week of weekContents({ ...plan, name }, choices).slice(created.length)) created.push(await coachingMutation('/templates', { kind: 'workout', ...week }))
      onDone(created, loadFirst, { name, replaced })
    } catch (failure) {
      setError(`${created.length ? `Saved ${created.length} of ${plan.weeks.length} weeks, then stopped. Tap save again to continue from week ${created.length + 1}: ` : 'Nothing was saved: '}${failure.message}`)
    } finally { setSaving(false) }
  }

  const week = plan?.weeks[weekIndex]
  return <section className="coaching-panel coaching-import">
    <div className="coaching-panel-head"><div><span className="coaching-kicker">Get a plan from ChatGPT or Claude</span><h2>{{ copy: 'Ask the AI for the plan', paste: 'Paste the AI\'s answer', review: 'Check the exercises' }[step]}</h2></div><Button onClick={cancel}>Cancel</Button></div>
    <ol className="coaching-import-steps" aria-label="Import steps">
      {[['copy', 'Ask the AI'], ['paste', 'Paste answer'], ['review', 'Check exercises']].map(([id, label], index) => <li key={id} className={step === id ? 'on' : ''} aria-current={step === id ? 'step' : undefined}>{index + 1}. {label}</li>)}
    </ol>

    {step === 'copy' && <div className="coaching-import-body">
      <p>First, make the plan with ChatGPT or Claude like you normally do. Then tap <strong>Copy message</strong> and paste it into <strong>that same chat</strong>. The AI will send back the plan in a form this app can read.</p>
      <label className="coaching-import-inline"><span>Weights in</span><select value={unit} onChange={event => { setUnit(event.target.value); setCopied(false) }}><option value="kg">kg</option><option value="lb">lb</option></select></label>
      <div className="coaching-actions">
        <Button variant="primary" icon="clipboard" onClick={() => copy(prompt, () => setCopied(true))}>Copy message</Button>
        <Button onClick={() => setShowPrompt(value => !value)}>{showPrompt ? 'Hide message' : 'Show message'}</Button>
      </div>
      {copied && <p role="status">Copied. Paste it into your AI chat, wait for its answer, then come back here.</p>}
      {copyFallback}
      {showPrompt && <textarea className="coaching-import-text" readOnly rows="10" value={prompt} aria-label="Import instructions" onFocus={event => event.target.select()} />}
      <div className="coaching-actions"><Button variant="primary" onClick={() => setStep('paste')}>I have the AI's answer</Button></div>
    </div>}

    {step === 'paste' && <div className="coaching-import-body">
      <p>Copy the AI's <strong>whole</strong> answer and paste it in the box below.</p>
      <textarea className="coaching-import-text" rows="10" value={text} onChange={event => { setText(event.target.value); setFixCopied(false) }} aria-label="AI reply" placeholder='{ "format": "transforma-plan-import", … }' />
      {plan && <p className="coaching-import-ok" role="status"><StatusBadge status="import-ok" label="Ready" /> <strong>{plan.name}</strong> · {plan.weeks.length} {plan.weeks.length === 1 ? 'week' : 'weeks'} · {plan.weeks.reduce((sum, item) => sum + item.days.length, 0)} workouts · {Object.values(names).reduce((sum, item) => sum + item.count, 0)} exercises · {plan.unit}</p>}
      {parsed?.errors && <div className="coaching-import-errors" role="alert">
        <p><strong>We couldn't read this answer.</strong> Tap <strong>Copy fix message</strong>, paste it into the same ChatGPT or Claude chat, then delete everything in the box above and paste the AI's complete new answer.</p>
        <Button variant="primary" icon="clipboard" onClick={() => copy(fixupMessage(parsed.errors), () => setFixCopied(true))}>{fixCopied ? 'Copied. Now paste it into your AI chat.' : 'Copy fix message'}</Button>
        {copyFallback}
        <details><summary>Show details</summary><ul>{parsed.errors.map(item => <li key={item}>{item}</li>)}</ul></details>
      </div>}
      <div className="coaching-actions"><Button onClick={() => setStep('copy')}>Previous step</Button><Button variant="primary" disabled={!plan} onClick={startReview}>Next: check exercises</Button></div>
    </div>}

    {step === 'review' && plan && <div className="coaching-import-body">
      <p className="coaching-import-progress" role="status">{reviewKeys.length
        ? <><strong>{done} of {reviewKeys.length} checked.</strong> {unresolved ? `For each yellow exercise, tap the green button if it's right, or Change to pick another one.` : 'All done. Save it below.'}</>
        : <strong>Every exercise matched our list. Nothing to check.</strong>}</p>
      {rememberedLeft.length > 1 && <div className="coaching-import-remembered">
        <p>{rememberedLeft.length} exercises are ones you picked last time. Look over the list below, then:</p>
        <Button onClick={acceptRemembered}>Use all {rememberedLeft.length} picks from last time</Button>
      </div>}
      {reviewKeys.length > 0 && <div className="coaching-import-bar" aria-hidden="true"><span style={{ width: `${Math.round(done / reviewKeys.length * 100)}%` }} /></div>}
      <div className="coaching-import-tabs" role="tablist">{plan.weeks.map((item, index) => <button key={item.week} role="tab" aria-selected={index === weekIndex} className={index === weekIndex ? 'on' : ''} onClick={() => setWeekIndex(index)}>Week {item.week}{toCheckIn(item) ? ` · ${toCheckIn(item)} left` : ' ✓'}</button>)}</div>
      <label className="coaching-import-check"><input type="checkbox" checked={onlyChecks} onChange={event => setOnlyChecks(event.target.checked)} /> Show only what needs checking</label>
      {week.days.map(day => {
        const rows = day.exercises.map((exercise, index) => ({ exercise, index, key: normalizeName(exercise.name) })).filter(row => !onlyChecks || needsChoice(row.key) || reviewKeys.includes(row.key))
        if (!rows.length) return null
        return <div key={day.weekday} className="coaching-import-day">
          <h3>{WEEKDAY[day.weekday]} · {day.name}</h3>
          {rows.map(({ exercise, index, key }) => {
            const item = names[key]
            const status = statusOf(key)
            const choice = choices[key]
            const suggestion = item.match.exercise
            return <div key={index} className={`coaching-import-row${needsChoice(key) ? ' needs' : ' done'}`}>
              <div className="coaching-import-row-main">
                <StatusBadge status={status === 'missing' ? 'import-missing' : status === 'check' || status === 'remembered' ? 'import-check' : 'import-ok'} label={{ ok: 'Matched', confirmed: 'Done ✓', remembered: 'Used last time', check: 'Check', missing: 'Not found' }[status]} />
                <span><strong>"{exercise.name}"</strong>
                  <small>{choice ? (choice.custom ? '→ Kept as the AI wrote it' : `${fromMemory[key] ? 'You picked last time: ' : '→ '}${choice.name}`) : suggestion ? `→ ${suggestion.n}?` : 'Not in the library'}</small>
                  {item.count > 1 && (status === 'check' || status === 'remembered') && <small>Your choice is used in all {item.count} places this exercise appears.</small>}
                  <small>{setLabel(exercise, plan.unit)}{exercise.restSec ? ` · rest ${exercise.restSec}s` : ''}{exercise.notes ? ` · ${exercise.notes}` : ''}</small></span>
              </div>
              <div className="coaching-actions">
                {status === 'check' && <Button variant="primary" onClick={() => choose(key, pick(suggestion))}>Yes, that's right</Button>}
                {status === 'remembered' && <Button variant="primary" onClick={() => choose(key, choice)}>Yes, use it again</Button>}
                <Button aria-expanded={picking === key} onClick={() => { setPicking(picking === key ? null : key); setSearching(false) }}>{status === 'missing' ? 'Pick an exercise' : 'Change'}</Button>
              </div>
              {picking === key && <div className="coaching-import-picker">
                <p>AI wrote <strong>"{item.name}"</strong>{item.count > 1 ? `, used in ${item.count} places. Your choice applies to all of them.` : '.'}</p>
                {item.match.candidates.map(candidate => <button key={candidate.id} className="coaching-import-candidate" onClick={() => choose(key, pick(candidate))}><strong>{candidate.n}</strong><small>{candidate.eq}</small></button>)}
                <div className="coaching-actions">
                  <Button icon="search" onClick={() => setSearching(value => !value)}>{searching ? 'Hide library' : 'Search the library'}</Button>
                  <Button onClick={() => choose(key, { custom: true })}>Keep "{item.name}" as the AI wrote it</Button>
                </div>
                <label className="coaching-import-check"><input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} /> Suggest this choice again next time</label>
                {searching && <div className="coaching-catalog"><ExerciseCatalogPicker onPick={exercise => choose(key, pick(exercise))} onManual={() => choose(key, { custom: true })} /></div>}
              </div>}
            </div>
          })}
        </div>
      })}
      {toCheckIn(week) === 0 && <p className="coaching-import-weekdone">Week {week.week} is done ✓{unresolved ? <> <Button onClick={nextToCheck}>Go to the next one to check</Button></> : null}</p>}

      {plan.unmapped.length > 0 && <div className="coaching-import-unmapped">
        <h3>Notes the AI couldn't fit into exercises</h3>
        <p><strong>These notes are not saved with the plan.</strong> Read them now. If one matters, copy it and keep it somewhere, or add it to an exercise's notes later.</p>
        <ul>{plan.unmapped.map(item => <li key={item}>{item}</li>)}</ul>
        <div className="coaching-actions"><Button icon="clipboard" onClick={() => copy(plan.unmapped.join('\n'), () => setFixCopied(true))}>Copy these notes</Button></div>
      </div>}

      <div className="coaching-actions"><Button onClick={() => setStep('paste')}>Back to the pasted answer</Button></div>
      <div className="plan-send-bar coaching-import-save">
        {error && <p className="coaching-error" role="alert">{error}</p>}
        {duplicate ? <div className="coaching-import-duplicate" role="alert">
          <p><strong>You already saved "{duplicate.group.title}"</strong> on {savedOn(duplicate.group.items[0].created_at)}{duplicate.group.items.length > 1 ? ` (${duplicate.group.items.length} weeks)` : ''}. What should happen to it?</p>
          <Button variant="primary" disabled={saving || !dupArmed} onClick={replaceAndSave}>{saving ? 'Saving…' : 'Replace the old one with this'}</Button>
          <Button disabled={saving || !dupArmed} onClick={() => write(duplicate.loadFirst, copyName())}>Keep both (this one becomes "{copyName()}")</Button>
          <Button disabled={saving || !dupArmed} onClick={() => setDuplicate(null)}>Cancel</Button>
        </div>
        : unresolved ? <>
          <span><strong>{unresolved} exercise{unresolved === 1 ? '' : 's'} left to check.</strong> You can save when all are done.</span>
          <Button onClick={nextToCheck}>Show me the next one</Button>
        </> : <>
          <span>All exercises checked. Saving puts it in <strong>My saved plans</strong>. Nothing is sent to {clientName} yet.</span>
          <Button variant="primary" disabled={saving} onClick={() => save(true)}>{saving ? 'Saving…' : plan.weeks.length > 1 ? `Save all ${plan.weeks.length} weeks, then check Week 1` : `Save, then check it for ${clientName}`}</Button>
          <Button disabled={saving} onClick={() => save(false)}>Only save it to my plans</Button>
        </>}
      </div>
    </div>}
  </section>
}
