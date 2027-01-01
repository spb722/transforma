import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useCoachingStore } from '../store/useCoachingStore.js'
import { EXIDX } from '../lib/exercises.js'
import { endOf } from '../lib/finish.js'
import { fmtDate, fmtNum, unitWord } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { loadOfWorkouts } from '../lib/muscles.js'
import { toHome } from '../lib/plate-flight.js'
import { vibrate } from '../lib/sound.js'
import BodyMap from './BodyMap.jsx'
import Plate, { plateWord } from './Plate.jsx'
import SessionFeedback from './coaching/SessionFeedback.jsx'
import { Button, Segmented, TextArea } from './ui.jsx'
import './finish.css'

// How the session felt, in one tap (F9). Optional forever — the Coach reads it when it is
// there and never asks twice. Stored on the finished workout itself, so a rating stays tied
// to the session it describes rather than living in a log nothing else can see.
function SessionRating({ w }) {
  const update = useStore(s => s.update)
  const [rating, setRating] = useState(w.rating || null)
  const [note, setNote] = useState('')
  const onWorkout = (s, fn) => { const rec = (s.workouts || []).find(x => x.id === w.id); if (rec) fn(rec) }
  const pick = v => {
    const next = v === rating ? null : v
    setRating(next)
    update(s => onWorkout(s, rec => { if (next) rec.rating = next; else delete rec.rating }))
  }
  const saveNote = () => update(s => onWorkout(s, rec => {
    const v = note.trim()
    if (v) rec.note = v.slice(0, 300); else delete rec.note
  }))
  return <section className="card">
    <h2 className="sect-t">{t('How did that feel?')}</h2>
    <Segmented
      options={[{ value: 'easy', label: t('Too easy') }, { value: 'right', label: t('About right') }, { value: 'hard', label: t('Brutal') }]}
      value={rating} onChange={pick} />
    {!!rating && <>
      <div style={{ height: 8 }} />
      <TextArea rows={2} maxLength={300} value={note} onChange={e => setNote(e.target.value)} onBlur={saveNote}
        placeholder={t('Anything worth remembering? (optional)')} />
    </>}
  </section>
}

// After "Finish": what was done, and what was better than ever. It is saved already, so "Nice!" works from the first moment,
// and Back does the same.
export default function FinishPage({ w, total, records, close, ref }) {
  const st = useStore(s => s.S), coach = useStore(s => s.config)?.coach?.enabled && st.coach?.consent?.agreedAt
  const relationship = useCoachingStore(s => s.ownWorkspace)?.relationship
  const [unit] = useState(w.assignedPrescription?.unit || st.unit), [{ done, big, more, complete, volume, minutes }] = useState(() => endOf(w, total, records))
  const plate = useRef(null), left = useRef(false), load = loadOfWorkouts([w])
  const kg = n => `${fmtNum(n)} ${unit}`, name = r => EXIDX[r.id]?.n || r.id
  // Coaching can have ended while the workout was open. Then the trainer does not see it.
  const read = !!w.assignedSessionId && relationship?.status === 'active' && relationship.id === w.relationshipId
  const says = read ? t('{0} of {1} sets done. Your trainer will see this.', done, total)
    : done > 0 && !complete && t(done === 1 ? '{0} of {1} sets is done and counts for next time.' : '{0} of {1} sets are done and count for next time.', done, total)
  useEffect(() => { if (done) vibrate(30) }, [])
  // A note that is still being typed is saved when its field is left.
  const nice = () => { if (left.current) return; left.current = true; document.activeElement?.blur(); toHome({ plate: done ? plate.current?.firstChild : null, day: w.d, close }) }
  useImperativeHandle(ref, () => ({ nice }))
  return <>
    <div ref={plate} className="finish-plate"><Plate size={236} parts={total} lit={done} light={complete} land
      word={big?.w ? plateWord(fmtNum(big.w), unit) : done ? plateWord(done, t(done === 1 ? 'Set' : 'sets')) : ''} /></div>
    <div className="finish-in rise">
      <h1 className={big ? 'finish-line' : 'headline'}>{complete ? t('Workout complete!') : done ? t('Workout saved') : t('Finished with no sets')}</h1>
      {big && <div><p className="headline finish-big"><span>{fmtNum(big.w || big.est)}</span> {unit}</p>
        <p><b>{big.w ? t('Your best {0}.', name(big)) : `${t('Estimated 1RM')} · ${name(big)}.`}</b> <span className="muted">{t('Before: {0}', kg(big.prev))}</span></p></div>}
      <p className="muted">{says && <>{says}<br /></>}{w.name} · {fmtDate(w.d, true)}</p>
      <div className="finish-facts">
        <div><b className="headline">{fmtNum(minutes)}</b>{unitWord(minutes, 'minute')}</div><div><b className="headline">{t('{0} of {1}', done, total)}</b>{t('sets')}</div>
        {volume > 0 && <div><b className="headline">{fmtNum(volume)}</b>{t('{0} in total', unit)}</div>}
      </div>
      {more.length > 0 && <div className="blocklist">{more.map(r => <div key={r.id} className="row between">
        <span><b className="capitalize">{name(r)}</b><small>{!r.w && t('Estimated 1RM') + ' · '}{t('Before: {0}', kg(r.prev))}</small></span><b>{kg(r.w || r.est)}</b>
      </div>)}</div>}
      {Object.keys(load).length > 0 && <div className="card finish-body"><h2>{t('What you just trained')}</h2><BodyMap className="low" load={load} body={st.body} /></div>}
      {w.assignedSessionId ? <div className="card"><SessionFeedback sessionId={w.assignedSessionId} /></div> : coach && <SessionRating w={w} />}
    </div>
    <div className="page-foot"><Button variant={w.assignedSessionId ? 'secondary' : 'primary'} onClick={nice}>{t('Nice!')}</Button></div>
  </>
}
