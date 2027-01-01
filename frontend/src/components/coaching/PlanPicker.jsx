import { useState } from 'react'
import { Button } from '../ui.jsx'
import Icon from '../Icon.jsx'
import { confirmSheet } from '../../sheets.jsx'

const WEEKDAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const weekdaysOf = content => (content?.days || []).flatMap(day => day.weekdays || []).sort()
// "Mon · Wed · Fri" — what a trainer checks first when picking a plan.
export const daysLine = content => weekdaysOf(content).map(day => WEEKDAY[day]).join(' · ')
// Counts training days in the week, not workout definitions: one workout on Mon/Wed/Fri is 3 a week.
export const workoutsLine = content => { const n = weekdaysOf(content).length; return `${n} workout${n === 1 ? '' : 's'} a week` }
const savedOn = iso => iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''

// A quick look inside a plan, so the trainer doesn't have to open the editor to see what it is.
function Preview({ content }) {
  return <details className="plan-preview">
    <summary>See exercises</summary>
    {(content?.days || []).map(day => <div key={day.id || day.name}>
      <strong>{day.name}{day.weekdays?.length ? ` · ${day.weekdays.map(d => WEEKDAY[d]).join(', ')}` : ''}</strong>
      <ul>{day.exercises.map((exercise, index) => <li key={index} className="capitalize">{exercise.name} <small>{exercise.sets.length} set{exercise.sets.length === 1 ? '' : 's'}</small></li>)}</ul>
    </div>)}
  </details>
}

// Step 1 of giving a client a plan: every place a plan can come from, as tappable cards.
// Replaces the old "Plan source" dropdown + "Load source" button.
export default function PlanPicker({ clientName, savedPlans, readyMade, otherClients, liveTemplateId, newKey, onUse, onImport, onDelete, busyKey, cardStatus }) {
  const [search, setSearch] = useState('')
  const shown = search.trim() ? savedPlans.filter(group => group.title.toLowerCase().includes(search.trim().toLowerCase())) : savedPlans
  return <div className="plan-picker">
    <button className="plan-card" onClick={onImport}>
      <span className="plan-card-icon"><Icon name="sparkles" /></span>
      <span className="plan-card-text"><strong>Get a plan from ChatGPT or Claude</strong><small>Paste the plan the AI made for you. We turn it into workouts for {clientName}.</small></span>
      <Icon name="chevronRight" />
    </button>

    <section className="plan-group">
      <h3>My saved plans</h3>
      {savedPlans.length > 5 && <input className="plan-search" type="search" aria-label="Search saved plans" placeholder="Search saved plans" value={search} onChange={event => setSearch(event.target.value)} />}
      {!savedPlans.length && <p className="plan-empty">Plans you save show up here, ready for any client.</p>}
      {savedPlans.length > 0 && !shown.length && <p className="plan-empty">No saved plans match "{search}". <button className="plan-link" onClick={() => setSearch('')}>Clear search</button></p>}
      {shown.map(group => {
        const first = group.items[0]
        const program = group.total > 1
        const busy = busyKey === group.key
        const liveItem = group.items.find(item => item.id === liveTemplateId)
        const nextItem = liveItem && group.items.find(item => item.week === liveItem.week + 1)
        const missing = program ? Array.from({ length: group.total }, (_, i) => i + 1).filter(n => !group.items.some(item => item.week === n)) : []
        const name = group.base || first.name
        return <article key={group.key} className={`plan-card plan-card-saved${group.key === newKey ? ' plan-card-new' : ''}`} aria-busy={busy}>
          {group.key === newKey && <span className="plan-new-tag">Just saved</span>}
          <div className="plan-card-text">
            <strong>{name}</strong>
            <small>{program ? `${group.total}-week program · ` : ''}{program ? 'Week 1: ' : ''}{workoutsLine(first.content)}{daysLine(first.content) ? ` · ${daysLine(first.content)}` : ''}</small>
            <small>Saved {savedOn(first.created_at)}</small>
            {liveItem && <small className="plan-live">{clientName} is on Week {liveItem.week} of this plan now</small>}
          </div>
          <Preview content={first.content} />
          {program
            ? <div className="plan-weeks">
              <span>Pick the week to check. Only that week is sent, and it repeats until you send another week.</span>
              {group.items.map(item => <Button key={item.id} disabled={busy} variant={item === (nextItem || (!liveItem && first)) ? 'primary' : undefined} onClick={() => onUse({ content: item.content, template: item })}>Week {item.week}{item === liveItem ? ' (now)' : ''}</Button>)}
              {missing.length > 0 && <span className="plan-missing">Week {missing.join(', ')} {missing.length === 1 ? 'is' : 'are'} missing.</span>}
            </div>
            : <Button variant="primary" disabled={busy} onClick={() => onUse({ content: first.content, template: first })}>Check plan for {clientName}</Button>}
          <button className="plan-delete" disabled={busy} onClick={() => confirmSheet({
            title: program ? `Delete all ${group.items.length} weeks of "${name}"?` : `Delete "${name}"?`,
            message: `Saved ${savedOn(first.created_at)}. It will be removed from your saved plans. Clients already following it keep their workouts${liveItem ? `, but you won't be able to send ${clientName} the next week from here` : ''}.`,
            confirmText: program ? `Delete all ${group.items.length} weeks` : 'Delete',
            danger: true,
            onConfirm: () => onDelete(group)
          })}><Icon name="trash" /> Delete</button>
          {cardStatus?.key === group.key && <p role="status" className="plan-status">{cardStatus.text}</p>}
        </article>
      })}
    </section>

    <section className="plan-group">
      <h3>Ready-made</h3>
      {readyMade.map(item => <button key={item.key} className="plan-card" onClick={() => onUse({ content: item.content })}>
        <span className="plan-card-text"><strong>{item.title}</strong><small>{item.subtitle}</small></span>
        <Icon name="chevronRight" />
      </button>)}
    </section>

    {otherClients.length > 0 && <section className="plan-group">
      <h3>Copy from another client</h3>
      {otherClients.map(item => <button key={item.id} className="plan-card" onClick={() => onUse({ content: item.content })}>
        <span className="plan-card-text"><strong>{item.planName}</strong><small>Given to {item.clientName}{daysLine(item.content) ? ` · ${daysLine(item.content)}` : ''}</small></span>
        <Icon name="chevronRight" />
      </button>)}
    </section>}
  </div>
}
