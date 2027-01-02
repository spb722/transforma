import { useCallback, useEffect, useState } from 'react'
import ContactTrainer from '../../components/coaching/ContactTrainer.jsx'
import { useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { coachingMutation } from '../../lib/coaching/api.js'
import { canPay, money, openCheckout } from '../../lib/coaching/fees.js'
import { feeEvent, loadProblem, niceDay, niceTime, zoneNote } from '../../lib/coaching/words.js'
import { Button, StatusBadge, EmptyState } from '../../components/ui.jsx'

const iso = () => new Date().toISOString().slice(0, 10)
const statusNames = { overdue: 'Overdue', unpaid: 'Unpaid', paid: 'Paid', void: 'Cancelled' }

export default function Fees({ mode }) {
  const { relationshipId } = useParams()
  const userId = useCoachingStore(s => s.userId)
  return <FeeView key={`${userId}:${relationshipId}:${mode}`} mode={mode} />
}

function FeeView({ mode }) {
  const { relationshipId } = useParams()
  const nav = useNavigate()
  const store = useCoachingStore()
  const loaded = mode === 'trainer' ? store.trainerWorkspace : store.ownViewedWorkspace
  const workspace = loaded?.relationship?.id === relationshipId ? loaded : null
  const load = mode === 'trainer' ? store.loadTrainerWorkspace : store.loadOwnWorkspace
  const [status, setStatus] = useState('')
  // What the server says about one field, under that field: `amountMinor` or `paymentUrl`.
  const [fields, setFields] = useState({})
  const [form, setForm] = useState({ amount: '', currency: 'INR', periodStart: iso(), periodEnd: iso(), dueDate: iso(), paymentUrl: '' })
  const [loadError, setLoadError] = useState(null)
  const refresh = useCallback(() => {
    setLoadError(null)
    return Promise.all([load(relationshipId), store.loadBootstrap()]).catch(setLoadError)
  }, [relationshipId, load, store.loadBootstrap])
  useEffect(() => { refresh() }, [refresh])
  useEffect(() => {
    const code = store.bootstrap?.currencies?.[0]?.code
    if (code) setForm(x => ({ ...x, currency: code }))
  }, [store.bootstrap?.currencies])
  const actorName = id =>
    id === workspace?.trainer?.userId
      ? workspace.trainer.displayName
      : id === workspace?.client?.id
        ? workspace.client.name
        : 'Trainer'
  const create = async () => {
    if (!workspace || workspace.relationship.status !== 'active') return
    setStatus('Saving…')
    setFields({})
    const exponent = store.bootstrap?.currencies?.find(x => x.code === form.currency)?.exponent ?? 2
    try {
      await coachingMutation('/fees', {
        relationshipId,
        amountMinor: Math.round(Number(form.amount) * 10 ** exponent),
        currency: form.currency,
        periodStart: form.periodStart,
        periodEnd: form.periodEnd,
        dueDate: form.dueDate,
        paymentUrl: form.paymentUrl
      })
      await load(relationshipId)
      setStatus('Fee added')
    } catch (e) {
      setFields(e.fields || {})
      setStatus(e.fields ? '' : e.message)
      // On a phone the field can be far above the button.
      if (e.fields) requestAnimationFrame(() => document.querySelector('.coaching-form [aria-invalid=true]')?.focus())
    }
  }
  const action = async (kind, fee) => {
    const body = { feeId: fee.id, expectedVersion: fee.version }
    if (kind === 'confirm') Object.assign(body, { paidDate: iso(), receiptVerified: true })
    else {
      body.reason = prompt(kind === 'correct' ? 'Why are you undoing this payment?' : 'Why are you cancelling this fee?')
      if (!body.reason?.trim()) return // closed, or no reason given: the fee stays as it is
    }
    try {
      await coachingMutation(`/fees/${kind}`, body)
      await load(relationshipId)
    } catch (e) {
      setStatus(e.message)
    }
  }
  const timeZone = workspace?.relationship.timeZone
  const when = instant => niceTime(instant, timeZone)
  return (
    <CoachingShell
      mode={mode}
      title="Fees"
      eyebrow={(mode === 'trainer' && workspace?.client?.name) || 'Coaching'}
      back={() => nav(mode === 'trainer' ? `/studio/clients/${relationshipId}` : `/coaching/${relationshipId}`)}
    >
      {loadError && (
        <div className="coaching-error" role="alert">
          <p>{loadProblem(loadError)}</p>
          <div className="coaching-actions">
            <Button onClick={refresh}>Try again</Button>
          </div>
        </div>
      )}
      {!workspace && !loadError && (
        <section className="coaching-panel">
          <p role="status">Loading fees…</p>
        </section>
      )}
      {workspace && mode === 'trainer' && (
        <section className="coaching-panel coaching-form">
          <h2>Add a fee</h2>
          {store.bootstrap && !store.bootstrap.feeSetupReady ? (
            <div className="coaching-error">Fees are not set up on this server yet, so you cannot add one.</div>
          ) : (
            <>
              <label>
                <span>Amount</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.amount}
                  aria-invalid={!!fields.amountMinor}
                  aria-describedby={fields.amountMinor && 'fee-amount-error'}
                  onChange={e => setForm({ ...form, amount: e.target.value })}
                />
                {fields.amountMinor && <small id="fee-amount-error" className="coaching-error" role="alert">{fields.amountMinor}</small>}
              </label>
              <label>
                <span>Currency</span>
                <select value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })}>
                  {(store.bootstrap?.currencies || []).map(x => (
                    <option key={x.code}>{x.code}</option>
                  ))}
                </select>
              </label>
              <div className="coaching-fee-dates">
                {['periodStart', 'periodEnd', 'dueDate'].map(k => (
                  <label key={k}>
                    <span>{k === 'periodStart' ? 'Period start' : k === 'periodEnd' ? 'Period end' : 'Due date'}</span>
                    <input type="date" value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} />
                  </label>
                ))}
              </div>
              <label>
                <span>Payment link</span>
                <input
                  type="url"
                  placeholder="https://approved-provider.example/order"
                  value={form.paymentUrl}
                  aria-invalid={!!fields.paymentUrl}
                  aria-describedby={fields.paymentUrl && 'fee-link-error'}
                  onChange={e => setForm({ ...form, paymentUrl: e.target.value })}
                />
                {fields.paymentUrl && <small id="fee-link-error" className="coaching-error" role="alert">{fields.paymentUrl}</small>}
              </label>
              <div className="coaching-actions">
                <Button variant="primary" onClick={create}>
                  Add fee
                </Button>
                <span role="status">{status}</span>
              </div>
            </>
          )}
        </section>
      )}
      {workspace && (
        <section className="coaching-panel">
          <h2>Fee history</h2>
          {mode === 'trainer' && workspace.fees?.some(fee => fee.status === 'unpaid') && <p>Mark a fee as paid only after the money has reached you.</p>}
          {!workspace?.fees?.length ? (
            <EmptyState icon="clock" description="No fee records yet." />
          ) : (
            <div className="coaching-fees">
              {workspace.fees.map(fee => (
                <article key={fee.id}>
                  <div>
                    <StatusBadge status={fee.overdue ? 'overdue' : fee.status} label={statusNames[fee.overdue ? 'overdue' : fee.status] || fee.status} />
                    <h3>{money(fee)}</h3>
                    <p>
                      {fee.currency}
                      {zoneNote(timeZone)}
                    </p>
                    {fee.paidDate && <p>Paid {niceDay(fee.paidDate)}</p>}
                    {fee.status === 'paid' &&
                      fee.events
                        ?.filter(event => event.type === 'confirmed')
                        .slice(-1)
                        .map(event => (
                          <p key={event.createdAt}>
                            Confirmed by {actorName(event.actorId)} · {when(event.createdAt)}
                          </p>
                        ))}
                    <p>
                      {niceDay(fee.periodStart)} to {niceDay(fee.periodEnd)} · due {niceDay(fee.dueDate)}
                    </p>
                    {fee.paymentHost && <small>Payment page: {fee.paymentHost}</small>}
                  </div>
                  <div className="coaching-actions">
                    {mode === 'client' && canPay(fee) && (
                      <>
                        <Button variant="primary" onClick={() => openCheckout(fee)}>
                          Pay now
                        </Button>
                        <span className="coaching-fee-note">Already paid? Your trainer will mark it paid once they see it.</span>
                      </>
                    )}
                    {mode === 'trainer' && fee.status === 'unpaid' && (
                      <>
                        <Button onClick={() => action('confirm', fee)}>
                          Mark as paid
                        </Button>
                        <Button onClick={() => action('void', fee)}>Cancel fee</Button>
                      </>
                    )}
                    {mode === 'trainer' && fee.status === 'paid' && <Button onClick={() => action('correct', fee)}>Undo payment</Button>}
                  </div>
                  {fee.events?.length > 0 && (
                    <details>
                      <summary>Payment history</summary>
                      {fee.events.map((e, i) => (
                        <p key={i}>
                          {feeEvent(e.type)} · {actorName(e.actorId)} · {when(e.createdAt)}
                          {e.paidDate ? ` · paid ${niceDay(e.paidDate)}` : ''}
                          {e.reason ? ` · ${e.reason}` : ''}
                        </p>
                      ))}
                    </details>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      {workspace && mode === 'client' && (
        <section className="coaching-panel">
          <h2>Contact trainer</h2>
          <ContactTrainer number={workspace.trainer?.whatsAppNumber} />
        </section>
      )}
      {mode === 'client' && (
        <p className="coaching-muted">
          A fee stays unpaid here after you pay, until your trainer checks that the money arrived. You can keep training whether or not a fee
          is paid.
        </p>
      )}
    </CoachingShell>
  )
}
