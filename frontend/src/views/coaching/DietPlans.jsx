import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import DietPlanEditor from '../../components/coaching/DietPlanEditor.jsx'
import DietMaker from './DietMaker.jsx'
import { newDiet, normalizeDiet } from '../../lib/coaching/diet.js'
import { fromContent } from '../../lib/coaching/diet-maker.js'
import { dietDraft, dropDietDraft } from '../../lib/coaching/diet-draft.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { coachingMutation } from '../../lib/coaching/api.js'
import { dietProblem, useDraft } from '../../lib/coaching/check-in-form.js'
import { loadProblem } from '../../lib/coaching/words.js'
import { useLeaveGuard } from '../../lib/leave-guard.js'
import { Button, ConflictBanner } from '../../components/ui.jsx'
import { confirmSheet } from '../../sheets.jsx'

export default function DietPlans() {
  const { relationshipId } = useParams()
  // Each client gets a fresh editor, including when the next client has no diet.
  return <ClientDiet key={relationshipId} relationshipId={relationshipId} />
}

function ClientDiet({ relationshipId }) {
  const nav = useNavigate()
  const { trainerWorkspace, loadTrainerWorkspace } = useCoachingStore()
  const workspace = trainerWorkspace?.relationship?.id === relationshipId ? trainerWorkspace : null
  const [loadError, setLoadError] = useState('')
  const load = useCallback(() => {
    setLoadError('')
    return loadTrainerWorkspace(relationshipId).catch(error => {
      // Coaching has ended, so nothing about this client stays on the device.
      if (error.status === 403 || error.status === 404) dropDietDraft(useCoachingStore.getState().userId, relationshipId)
      setLoadError(loadProblem(error))
    })
  }, [relationshipId, loadTrainerWorkspace])
  useEffect(() => { load() }, [load])

  if (workspace) return <DietPages workspace={workspace} load={load} />
  return <CoachingShell mode="trainer" title="Diet plan" eyebrow="Client" action={<Button icon="chevronLeft" onClick={() => nav(`/studio/clients/${relationshipId}`)}>Back</Button>}>
    <section className="coaching-panel">
      {loadError ? <div className="coaching-error" role="alert"><p>{loadError}</p><div className="coaching-actions"><Button onClick={load}>Try again</Button></div></div>
        : <p role="status">Loading client diet…</p>}
    </section>
  </CoachingShell>
}

// A diet is made page by page, unless the client has one that was typed. Either way leads to the other.
function DietPages({ workspace, load }) {
  const [typing, setTyping] = useState(() => !!workspace.diet && !fromContent(workspace.diet.content) && !dietDraft(useCoachingStore.getState().userId, workspace.relationship.id))
  return typing ? <TypedDiet workspace={workspace} load={load} onMake={() => setTyping(false)} /> : <DietMaker workspace={workspace} load={load} onType={() => setTyping(true)} />
}

function TypedDiet({ workspace, load, onMake }) {
  const nav = useNavigate(), relationshipId = workspace.relationship.id
  const save = useCoachingStore(store => store.save)
  const [status, setStatus] = useState('')
  const [sending, setSending] = useState(false)
  const fullName = workspace.client?.name || 'your client'
  const clientName = workspace.client?.name ? fullName.split(' ')[0] : fullName
  const sentStatus = `Sent to ${clientName}`
  const draft = useDraft(
    `${workspace.diet?.id || 'new'}:${workspace.diet?.version || 0}`,
    () => workspace.diet?.content ? structuredClone(workspace.diet.content) : newDiet()
  )
  useLeaveGuard(draft.dirty, { message: `This diet has not been sent to ${clientName}. Your changes will be lost.` })

  const send = async () => {
    const content = draft.value
    setSending(true); setStatus('Sending…')
    try {
      await save(() => coachingMutation('/plans/publish', {
        relationshipId, kind: 'diet', expectedVersion: workspace.diet?.version || 0, content: normalizeDiet(content)
      }))
      draft.sent(content)
      setStatus(sentStatus)
      await load()
    } catch (error) {
      setStatus(dietProblem(error, clientName))
      // Someone else sent a diet first: load it, so the choice below appears.
      if (error.status === 409) await load()
    } finally { setSending(false) }
  }
  const confirmSend = () => confirmSheet({
    title: `Send this diet to ${fullName}?`, message: `It replaces the diet ${clientName} sees now.`,
    confirmText: `Send to ${clientName}`, onConfirm: send
  })
  const make = () => draft.dirty ? confirmSheet({
    title: 'Leave what you typed?', message: `This diet has not been sent to ${clientName}. Your changes will be lost.`,
    confirmText: 'Leave', cancelText: 'Stay here', danger: true, onConfirm: onMake
  }) : onMake()
  const unsent = draft.dirty && (!status || status === sentStatus)

  return <CoachingShell mode="trainer" title="Diet plan" eyebrow={workspace.client?.name || 'Client'} action={<Button icon="chevronLeft" onClick={() => nav(`/studio/clients/${relationshipId}`)}>Back</Button>}>
    <section className="coaching-panel">
      <div className="coaching-actions dm-switch"><Button onClick={make}>Make a diet page by page</Button></div>
      <DietPlanEditor value={draft.value} onChange={draft.edit} />
      {draft.outdated && <ConflictBanner className="coaching-draft-notice" message={`A newer diet was sent to ${clientName} while you were editing. Sending yours replaces it.`} reloadLabel="Use the newer one" onReload={draft.takeSaved} />}
      <div className="coaching-actions coaching-publish"><Button variant="primary" disabled={sending} onClick={confirmSend}>Send to {clientName}</Button><span role="status">{unsent ? `Not sent to ${clientName} yet` : status}</span></div>
    </section>
  </CoachingShell>
}
