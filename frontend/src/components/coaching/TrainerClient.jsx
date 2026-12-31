import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useUI } from '../../store/useUI.js'
import { coachingApi } from '../../lib/coaching/api.js'
import { attentionRows, pageRows } from '../../lib/coaching/client-page.js'
import { loadProblem } from '../../lib/coaching/words.js'
import { Button, Row, Section } from '../ui.jsx'
import ContactClient from './ContactClient.jsx'
import { useDietDoubt } from './DietMisfit.jsx'
import OneTimeWorkout from './OneTimeWorkout.jsx'
import TodayWorkoutCard from './TodayWorkoutCard.jsx'
import './trainer-client.css'

const GREEN = 'var(--trainer-fill)', ORANGE = 'var(--orange)'

// One client, for the trainer: why they need you, then today, then the way to every page.
export default function TrainerClient({ workspace, refresh, ending, problem, onEnd }) {
  const { id, status } = workspace.relationship, active = status === 'active', name = workspace.client?.name || 'this client', first = name.split(' ')[0]
  const nav = useNavigate(), open = page => nav(`/studio/clients/${id}/${page}`)
  const [assignDate, setAssignDate] = useState(null)
  const attention = attentionRows(workspace, useDietDoubt(workspace))
  // Whether there is a number to write to: null until that is known.
  const [contact, setContact] = useState(null)
  const loadContact = () => { setContact(null); return coachingApi(`/contact?relationshipId=${encodeURIComponent(id)}`).then(setContact).catch(error => setContact({ problem: loadProblem(error) })) }
  useEffect(() => { if (active) loadContact() }, [id, active])
  const write = about => useUI.getState().openSheet(close => <ContactClient workspace={workspace} mode="trainer" about={about} onClose={close} />)
  // Only a client who surely shares no number leads to the workout itself: the message loads the number too, and says so when it cannot.
  const openReason = ({ opens, about }) => opens !== 'contact' ? open(opens) : contact?.enabled === false ? open(about.occurrenceId ? `workout?occurrence=${encodeURIComponent(about.occurrenceId)}` : 'progress') : write(about)
  const canWrite = contact?.enabled || contact?.contacts?.length > 0
  return <div className="client-page">
    <div>
      {attention.length > 0 && <Section title="Needs attention">
        {attention.map(row => <Row key={row.title} icon={row.icon} iconTint={ORANGE} title={row.title} subtitle={row.text} accessory="chevron" onClick={() => openReason(row)} />)}
      </Section>}
      {active && <TodayWorkoutCard workspace={workspace} mode="trainer" onAssign={setAssignDate} onManage={(occurrence, edit) => open(`workout?occurrence=${encodeURIComponent(occurrence.id)}${edit ? '&edit=1' : ''}`)} onProgress={() => open('progress')} />}
      {active && <Section>
        <Row icon="person" iconTint={GREEN} title="Message on WhatsApp" accessory={canWrite || contact?.problem ? 'chevron' : 'none'} disabled={!canWrite && !contact?.problem} disabledReason={contact ? `${first} has not shared a number` : 'Loading…'}
          subtitle={contact?.problem || (contact?.enabled ? 'You see the message before you send it' : `${first} no longer shares a number`)} onClick={() => contact.problem ? loadContact() : write()} />
        <Row icon="plus" iconTint={GREEN} title="Add a workout for one date" accessory="chevron" onClick={() => setAssignDate('')} />
      </Section>}
      {active && assignDate != null && <OneTimeWorkout key={assignDate} workspace={workspace} initialDate={assignDate} onPublished={refresh} onClose={() => setAssignDate(null)} />}
    </div>
    <div>
      <Section title="Plans and records">
        {pageRows(workspace).map(({ page, icon, title, text }) => <Row key={page} icon={icon} iconTint={GREEN} title={title} subtitle={text} accessory="chevron" onClick={() => open(page)} />)}
      </Section>
      {/* Matches the consent the client gave when joining. */}
      <Section title="What you can see"><p className="client-seen">{active ? `While coaching is active, you can see ${name}’s workout and weight history, the plans you gave them, the meals they mark, check-ins and fees. Their history has ${workspace.personalSummary?.workouts || 0} workouts and ${workspace.personalSummary?.weighIns || 0} weigh-ins.` : 'Coaching has ended.'}</p></Section>
      {problem && <p className="coaching-error" role="alert">{problem}</p>}
      <div className="coaching-danger"><Button disabled={ending || !active} onClick={onEnd}>{ending ? 'Ending…' : 'End coaching'}</Button></div>
    </div>
  </div>
}
