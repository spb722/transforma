import { useEffect, useState } from 'react'
import ContactTrainer from '../../components/coaching/ContactTrainer.jsx'
import { useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { coachingMutation } from '../../lib/coaching/api.js'
import { canPay, money, openCheckout } from '../../lib/coaching/fees.js'
import { Button, StatusBadge, EmptyState } from '../../components/ui.jsx'

const iso = () => new Date().toISOString().slice(0, 10)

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
  const [form, setForm] = useState({ amount: '', currency: 'INR', periodStart: iso(), periodEnd: iso(), dueDate: iso(), paymentUrl: '' })
  useEffect(() => {
    Promise.all([load(relationshipId), store.loadBootstrap()]).catch(() => {})
  }, [relationshipId, load, store.loadBootstrap])
  useEffect(() => {
    const code = store.bootstrap?.currencies?.[0]?.code
    if (code) setForm(x => ({ ...x, currency: code }))
  }, [store.bootstrap?.currencies])
  const actorName = id =>
    id === workspace?.trainer?.userId
      ? workspace.trainer.displayName
      : id === workspace?.client?.id
        ? workspace.client.name
        : id || 'Trainer'
  const create = async () => {
    if (!workspace || workspace.relationship.status !== 'active') return
    setStatus('Saving…')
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
      setStatus('Fee published')
    } catch (e) {
      setStatus(e.message)
    }
  }
  const action = async (kind, fee) => {
    try {
      const body = { feeId: fee.id, expectedVersion: fee.version }
      if (kind === 'confirm') Object.assign(body, { paidDate: iso(), receiptVerified: true })
      else
        Object.assign(body, {
          reason: prompt(kind === 'correct' ? 'Why is this confirmation being reversed?' : 'Why is this fee being voided?') || ''
        })
      await coachingMutation(`/fees/${kind}`, body)
      await load(relationshipId)
    } catch (e) {
      setStatus(e.message)
    }
  }
  return (
    <CoachingShell
      mode={mode}
      title="Fees"
      eyebrow={workspace?.client?.name || 'Coaching'}
      action={
        <Button onClick={() => nav(mode === 'trainer' ? `/studio/clients/${relationshipId}` : `/coaching/${relationshipId}`)}>Back</Button>
      }
    >
      {!workspace && (
        <section className="coaching-panel">
          <p role={store.error ? 'alert' : 'status'}>{store.error?.message || 'Loading fees…'}</p>
        </section>
      )}
      {workspace && mode === 'trainer' && (
        <section className="coaching-panel coaching-form">
          <h2>Publish a fee</h2>
          {store.bootstrap && !store.bootstrap.feeSetupReady ? (
            <div className="coaching-error">Payment hosts and currencies are not configured on this server.</div>
          ) : (
            <>
              <label>
                <span>Amount</span>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.amount}
                  onChange={e => setForm({ ...form, amount: e.target.value })}
                />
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
                <span>External payment link</span>
                <input
                  type="url"
                  placeholder="https://approved-provider.example/order"
                  value={form.paymentUrl}
                  onChange={e => setForm({ ...form, paymentUrl: e.target.value })}
                />
              </label>
              <div className="coaching-actions">
                <Button variant="primary" onClick={create}>
                  Publish fee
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
          {!workspace?.fees?.length ? (
            <EmptyState icon="clock" description="No fee records yet." />
          ) : (
            <div className="coaching-fees">
              {workspace.fees.map(fee => (
                <article key={fee.id}>
                  <div>
                    <StatusBadge status={fee.overdue ? 'overdue' : fee.status} label={fee.overdue ? 'overdue' : fee.status} />
                    <h3>{money(fee)}</h3>
                    <p>
                      {fee.currency} · {workspace.relationship.timeZone}
                    </p>
                    {fee.paidDate && <p>Paid {fee.paidDate}</p>}
                    {fee.status === 'paid' &&
                      fee.events
                        ?.filter(event => event.type === 'confirmed')
                        .slice(-1)
                        .map(event => (
                          <p key={event.createdAt}>
                            Confirmed by {actorName(event.actorId)} · {new Date(event.createdAt).toLocaleString()}
                          </p>
                        ))}
                    <p>
                      {fee.periodStart} to {fee.periodEnd} · due {fee.dueDate}
                    </p>
                    {fee.paymentHost && <small>Checkout: {fee.paymentHost}</small>}
                  </div>
                  <div className="coaching-actions">
                    {mode === 'client' && canPay(fee) && (
                      <Button variant="primary" onClick={() => openCheckout(fee)}>
                        Pay now
                      </Button>
                    )}
                    {mode === 'trainer' && fee.status === 'unpaid' && (
                      <>
                        <Button variant="primary" onClick={() => action('confirm', fee)}>
                          Confirm receipt
                        </Button>
                        <Button onClick={() => action('void', fee)}>Void</Button>
                      </>
                    )}
                    {mode === 'trainer' && fee.status === 'paid' && <Button onClick={() => action('correct', fee)}>Correct</Button>}
                  </div>
                  {fee.events?.length > 0 && (
                    <details>
                      <summary>Audit history</summary>
                      {fee.events.map((e, i) => (
                        <p key={i}>
                          {e.type} · {actorName(e.actorId)} · {new Date(e.createdAt).toLocaleString()}
                          {e.paidDate ? ` · paid ${e.paidDate}` : ''}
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
          The fee stays unpaid after checkout until your trainer verifies the external receipt. Training remains available regardless of
          payment status.
        </p>
      )}
    </CoachingShell>
  )
}
