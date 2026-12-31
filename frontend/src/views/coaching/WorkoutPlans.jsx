import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import WorkoutDetails, { canEditWorkout, workoutStatus } from '../../components/coaching/WorkoutDetails.jsx'
import WorkoutPlanEditor, { emptyWorkout } from '../../components/coaching/WorkoutPlanEditor.jsx'
import PlanWeeks, { sendSwap } from '../../components/coaching/PlanWeeks.jsx'
import PlanImport from '../../components/coaching/PlanImport.jsx'
import PlanPicker, { daysLine, workoutsLine } from '../../components/coaching/PlanPicker.jsx'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { useUI } from '../../store/useUI.js'
import { useStore } from '../../store/useStore.js'
import { coachingApi, coachingMutation, retryableCoachingMutation, sendOnce } from '../../lib/coaching/api.js'
import { dateInZone } from '../../lib/coaching/dates.js'
import { planProblem } from '../../lib/coaching/plan-edit.js'
import { normalizeWorkoutDraft, personalPlanSource, starterPlanSource } from '../../lib/coaching/plan-sources.js'
import { onDate, swapTo } from '../../lib/coaching/swap.js'
import { ownAssignmentSchedule } from '../../lib/coaching/schedule.js'
import { loadProblem, niceDay } from '../../lib/coaching/words.js'
import { useLeaveGuard } from '../../lib/leave-guard.js'
import { confirmSheet } from '../../sheets.jsx'
import { Button, StatusBadge, ConflictBanner } from '../../components/ui.jsx'
import { Sent } from './DietMaker.jsx'

// "2026-12-07" → "Mon 7 Dec". Dates are already in the client's time zone, so read them as plain calendar days.
const niceDate = iso => iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : ''
const cloneDraft = value => normalizeWorkoutDraft(structuredClone(value))
// Imported programs are saved as "<name> · Week n of N" templates.
const weekOf = name => name?.match(/^(.*) · Week (\d+) of (\d+)$/)
const occurrenceDraft = occurrence => ({
  name: occurrence.prescription.planName,
  unit: occurrence.prescription.unit,
  days: [{
    id: occurrence.prescription.dayId,
    name: occurrence.prescription.dayName,
    weekdays: [1],
    exercises: structuredClone(occurrence.prescription.exercises || [])
  }]
})
const occurrencePrescription = draft => ({
  dayName: draft.days[0].name,
  unit: draft.unit,
  exercises: draft.days[0].exercises
})

const verifiedOccurrence = (workspace, saved) => {
  const current = (workspace?.occurrences || workspace?.workout?.occurrences || []).find(item => item.id === saved?.id)
  return !!current && current.version === saved.version && current.scheduledDate === saved.scheduledDate
    && current.state === saved.state && current.customized === saved.customized
}

const STILL_SENDING = 'The plan is being sent right now. Stay here to see that it arrives.'
const unverifiedChange = () => new Error('This change could not be verified. Reload the schedule and try again.')

export default function WorkoutPlans() {
  const { relationshipId } = useParams()
  return <ClientWorkoutPlans key={relationshipId} relationshipId={relationshipId} />
}

function ClientWorkoutPlans({ relationshipId }) {
  const nav = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryHandled = useRef(null)
  const detailsRef = useRef(null)
  const editorRef = useRef(null)
  const planEditor = useRef(null)
  const dayEditor = useRef(null)
  const [viewedOccurrenceId, setViewedOccurrenceId] = useState(null)
  const personalState = useStore(state => state.S)
  const { trainerWorkspace: loadedWorkspace, loadTrainerWorkspace, save } = useCoachingStore()
  const trainerWorkspace = loadedWorkspace?.relationship?.id === relationshipId ? loadedWorkspace : null
  const initializedFor = useRef(null)
  const [draft, setDraftState] = useState(emptyWorkout)
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false) // read by async import completion, which would otherwise see a stale value
  dirtyRef.current = dirty
  const [templates, setTemplates] = useState([])
  const [recent, setRecent] = useState([])
  const [sourceTemplateId, setSourceTemplateId] = useState(null)
  const [selectedTemplateId, setSelectedTemplateId] = useState(null)
  const [templateName, setTemplateName] = useState('')
  const [moves, setMoves] = useState({})
  const [status, setStatus] = useState('')
  const [removingPlan, setRemovingPlan] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [loadTry, setLoadTry] = useState(0)
  const [view, setView] = useState('overview') // overview: the client's plan · choose: pick a plan · edit: check it, then send · sent: it is with the client
  const [sending, setSending] = useState(false)
  const sentTitle = useRef(null)
  const [firstWorkout, setFirstWorkout] = useState(null)
  useEffect(() => { if (view === 'sent') { window.scrollTo(0, 0); sentTitle.current?.focus({ preventScroll: true }) } }, [view])
  const [importOpen, setImportOpen] = useState(false)
  const [savedStatus, setSavedStatus] = useState('')
  const [newPlanKey, setNewPlanKey] = useState(null) // the card just saved by an import, highlighted once
  const [deleting, setDeleting] = useState(null) // { key, text } shown on the card being deleted
  const [managedOccurrenceId, setManagedOccurrenceId] = useState(null)
  const [savingOccurrenceId, setSavingOccurrenceId] = useState(null)
  const [occurrenceErrors, setOccurrenceErrors] = useState({})
  const [editingOccurrence, setEditingOccurrence] = useState(null)
  const [occurrenceEditDraft, setOccurrenceEditDraft] = useState(null)
  // Which errors are specifically a 409 (someone else changed this schedule under
  // us) vs. a generic failure — FR-027 requires the conflict to be surfaced as a
  // conflict, not folded into the same plain-text status as any other error.
  const [publishConflict, setPublishConflict] = useState(false)
  const [occurrenceConflicts, setOccurrenceConflicts] = useState({})
  const notify = message => { setStatus(message); useUI.getState().toast(message) }

  const refreshSources = () => Promise.all([
    coachingApi('/templates?kind=workout').then(setTemplates),
    coachingApi('/plan-sources?kind=workout&limit=20').then(setRecent)
  ]).catch(() => {})

  useEffect(() => {
    let active = true
    initializedFor.current = null
    setLoadError('')
    loadTrainerWorkspace(relationshipId).catch(error => { if (active) setLoadError(loadProblem(error)) })
    refreshSources()
    return () => { active = false }
  }, [relationshipId, loadTrainerWorkspace, loadTry])

  useEffect(() => {
    if (!trainerWorkspace || trainerWorkspace.relationship?.id !== relationshipId || initializedFor.current === relationshipId) return
    initializedFor.current = relationshipId
    if (trainerWorkspace.workout?.content) setDraftState(cloneDraft(trainerWorkspace.workout.content))
    else setDraftState(emptyWorkout())
    setSourceTemplateId(trainerWorkspace.workout?.sourceTemplateId || null)
    // No recurring plan yet: start on "choose", unless there are one-time workouts to show or a link opened one.
    const hasRows = (trainerWorkspace.occurrences || trainerWorkspace.workout?.occurrences || []).length > 0
    setView(trainerWorkspace.workout || hasRows || searchParams.has('occurrence') ? 'overview' : 'choose')
    setDirty(false)
  }, [trainerWorkspace, relationshipId])

  // A change can be answered after this page was left. Loading this client then would take the next one off the screen.
  const reload = async () => useCoachingStore.getState().trainerWorkspace?.relationship?.id === relationshipId ? loadTrainerWorkspace(relationshipId) : null
  const setDraft = next => { setDraftState(next); setDirty(true); setStatus('') }
  const setOccurrenceDraft = next => {
    setOccurrenceEditDraft(next)
    if (!occurrenceConflicts[editingOccurrence.id]) setOccurrenceErrors(current => ({ ...current, [editingOccurrence.id]: '' }))
  }
  const fullName = trainerWorkspace?.client?.name || 'your client'
  const clientName = trainerWorkspace ? fullName.split(' ')[0] : fullName
  const occurrenceDirty = !!occurrenceEditDraft && JSON.stringify(occurrenceEditDraft) !== JSON.stringify(occurrenceDraft(editingOccurrence))
  // Both editors can be open on this page, and the router keeps one guard, so they share it.
  useLeaveGuard(dirty || occurrenceDirty, { message: sending ? STILL_SENDING : dirty ? `This plan has not been sent to ${clientName}. Your changes will be lost.` : 'Your change to one workout has not been saved. It will be lost.' })
  // The server names a problem but not the folded exercise it is in, so check here and open it.
  const planReady = () => {
    const problem = planProblem(draft)
    if (problem) { setStatus(problem.message); planEditor.current?.reveal(problem) }
    return !problem
  }
  // Every way of picking a plan ends here: copy it into the editor so the trainer can check it before sending.
  const usePlan = ({ content, template = null }) => {
    if (!content?.days?.length) { setStatus('That plan has no training days yet. Pick another one.'); return }
    const apply = () => {
      setDraftState(cloneDraft(content))
      setSourceTemplateId(template?.id || null)
      setSelectedTemplateId(template?.id || null)
      setTemplateName(template?.name || content.name || '')
      setDirty(true)
      setStatus('')
      setSavedStatus('')
      setImportOpen(false)
      setView('edit')
      window.scrollTo({ top: 0 })
    }
    if (!dirtyRef.current) apply()
    else confirmSheet({ title: 'Throw away your changes?', message: `You changed a plan but didn't send it to ${clientName}. Using another plan replaces those changes.`, confirmText: 'Use the other plan', onConfirm: apply })
  }
  const importDone = async (created, useFirst, { name, replaced } = {}) => {
    setImportOpen(false)
    await refreshSources()
    const what = created.length > 1 ? `all ${created.length} weeks of "${name}"` : `"${name}"`
    const saved = `Saved ${what} to My saved plans${replaced ? ', replacing the old copy' : ''}.`
    if (useFirst) {
      usePlan({ content: created[0].content, template: created[0] })
      setSavedStatus(`${saved} Now check ${created.length > 1 ? 'Week 1' : 'it'} below, then tap Send to ${clientName}.`)
    } else {
      setSavedStatus(`${saved} You'll find it below.`)
      setNewPlanKey(created[0].id)
      window.scrollTo({ top: 0 })
    }
  }
  // Archive every week of a saved plan. Used by Delete and by "Replace the old one" during an import.
  const archiveGroup = async group => {
    for (const item of group.items) await coachingMutation('/templates', { templateId: item.id, expectedVersion: item.version, name: item.name, content: item.content, archived: true }, { method: 'PUT' })
  }

  // Publishing replaces the recurring plan for every future unstarted occurrence —
  // explicitly a plan-replacing action, so FR-013 requires confirmation before it
  // applies, same as the schedule-manager's day-off/return-to-plan/archive actions below.
  const publish = () => {
    if (!planReady()) return
    const week = weekOf(templates.find(item => item.id === sourceTemplateId)?.name)
    confirmSheet({
      title: `Send "${draft.name}" to ${fullName}?`,
      message: `${workoutsLine(draft)}${daysLine(draft) ? ` (${daysLine(draft)})` : ''}. It starts today: ${clientName}'s workouts from today on follow this plan${week ? `, and Week ${week[2]} repeats every week until you send another week` : ''}. Workouts already done or started stay as they are.`,
      confirmText: `Send to ${clientName}`,
      cancelText: 'Keep checking',
      onConfirm: doPublish
    })
  }
  const [send] = useState(sendOnce)
  const onItsWay = useRef(false)       // two quick taps in the question come before the button is off
  const doPublish = async () => {
    if (onItsWay.current) return
    onItsWay.current = true
    setSending(true)
    setStatus('')
    setPublishConflict(false)
    try {
      const published = await save(() => send('/plans/publish', { relationshipId, kind: 'workout', expectedVersion: trainerWorkspace?.workoutAssignmentVersion || 0, sourceTemplateId, content: draft }))
      setDirty(false)   // it is with the client now, whatever happens to the refresh below
      const workspace = await reload().catch(() => null)
      // Without a fresh schedule the plan is sent all the same; the card then names no first workout.
      if (workspace && (workspace.workout?.revisionId !== published.revisionId || workspace.workoutAssignmentVersion !== published.version)) throw unverifiedChange()
      setFirstWorkout(workspace && ownAssignmentSchedule(workspace).upcoming.find(row => row.state === 'scheduled'))
      setView('sent')
      refreshSources()
    } catch (error) {
      if (error.status === 409) { await reload().catch(() => {}); setPublishConflict(true) }
      setStatus(error.status === 409 ? `${error.message}. The latest schedule is shown; your draft is preserved.` : error instanceof TypeError || error.status >= 500 ? loadProblem(error) : error.message)
    } finally { onItsWay.current = false; setSending(false) }
  }

  const removePlan = () => confirmSheet({
    title: `Delete ${clientName}'s workout plan?`,
    message: `Future workouts that haven't started are removed. Finished workouts stay in ${clientName}'s history. You can give a new plan later.`,
    confirmText: 'Delete plan',
    danger: true,
    onConfirm: async () => {
      setRemovingPlan(true)
      setStatus('Deleting workout plan…')
      try {
        const removed = await save(() => retryableCoachingMutation('/plans/remove', { relationshipId, expectedVersion: trainerWorkspace?.workout?.version }))
        const workspace = await reload()
        if (!workspace || workspace.workout || workspace.workoutAssignmentVersion !== removed.version) throw unverifiedChange()
        setDraftState(emptyWorkout())
        setSourceTemplateId(null)
        setSelectedTemplateId(null)
        setTemplateName('')
        setDirty(false)
        setView('choose')
        notify('Workout plan deleted')
      } catch (error) {
        if (error.status === 409) await reload().catch(() => {})
        setStatus(error.message)
      } finally { setRemovingPlan(false) }
    }
  })

  const saveAsTemplate = () => {
    if (!templateName.trim()) { setStatus('Give the plan a name first.'); return }
    if (!planReady()) return
    const twin = templates.find(item => item.name.trim().toLowerCase() === templateName.trim().toLowerCase())
    if (twin) confirmSheet({ title: `You already have "${templateName.trim()}"`, message: 'Saving makes a second plan with the same name. To change the saved one instead, cancel and tap Update the saved plan, or pick a different name.', confirmText: 'Save a second copy', onConfirm: doSaveAsTemplate })
    else doSaveAsTemplate()
  }
  const doSaveAsTemplate = async () => {
    setStatus('Saving to your plans…')
    try {
      const created = await coachingMutation('/templates', { kind: 'workout', name: templateName, content: draft })
      await refreshSources()
      setSelectedTemplateId(created.id)
      setSourceTemplateId(created.id)
      notify(`Saved to your plans as "${templateName.trim()}"`)
    } catch (error) { setStatus(error.message) }
  }

  const updateTemplate = async (archived = false) => {
    const selected = templates.find(item => item.id === selectedTemplateId)
    if (!selected || !planReady()) return
    setStatus('Saving…')
    try {
      await coachingMutation('/templates', { templateId: selected.id, expectedVersion: selected.version, name: templateName || selected.name, content: draft, archived }, { method: 'PUT' })
      await refreshSources()
      if (archived) { setSelectedTemplateId(null); setSourceTemplateId(null) }
      notify(`Updated "${templateName || selected.name}" in your plans`)
    } catch (error) { setStatus(error.message) }
  }

  // "Delete" hides the template from every list (the server archives it). Clients already
  // following a plan made from it keep their copy, because assignments store their own content.
  const deleteTemplates = async group => {
    const say = text => setDeleting({ key: group.key, text })
    say(group.items.length > 1 ? `Deleting ${group.items.length} weeks…` : 'Deleting…')
    let done = 0
    try {
      for (const item of group.items) {
        await coachingMutation('/templates', { templateId: item.id, expectedVersion: item.version, name: item.name, content: item.content, archived: true }, { method: 'PUT' })
        done += 1
      }
      if (group.items.some(item => item.id === selectedTemplateId)) { setSelectedTemplateId(null); setSourceTemplateId(null) }
      setDeleting(null)
      setSavedStatus(`Deleted "${group.base || group.items[0].name}"`)
    } catch (error) {
      say(`Deleted ${done} of ${group.items.length}, then stopped: ${error.message}. Tap Delete again to remove the rest.`)
    } finally { await refreshSources() }
  }

  const changeOccurrence = async (occurrence, action) => {
    const labels = { cancel: 'Saving day off', restore: 'Restoring', customize: 'Returning to the weekly plan' }
    setSavingOccurrenceId(occurrence.id)
    setOccurrenceErrors(current => ({ ...current, [occurrence.id]: '' }))
    setOccurrenceConflicts(current => ({ ...current, [occurrence.id]: false }))
    setStatus(`${labels[action]} session…`)
    try {
      const scheduledDate = moves[occurrence.id] || occurrence.scheduledDate
      const saved = await coachingMutation(`/occurrences/${action}`, { occurrenceId: occurrence.id, expectedVersion: occurrence.version, ...(action === 'restore' ? { scheduledDate } : {}), ...(action === 'customize' ? { prescription: null } : {}) })
      const workspace = await reload()
      if (!verifiedOccurrence(workspace, saved)) throw unverifiedChange()
      setMoves(current => { const next = { ...current }; delete next[occurrence.id]; return next })
      setManagedOccurrenceId(null)
      notify(action === 'cancel' ? 'Day off saved' : action === 'customize' ? 'Workout returned to the weekly plan' : 'Workout restored')
    } catch (error) {
      if (error.status === 409) { await reload().catch(() => {}); setOccurrenceConflicts(current => ({ ...current, [occurrence.id]: true })) }
      const message = error.status === 409 ? `${error.message}. Schedule reloaded.` : error.message
      setOccurrenceErrors(current => ({ ...current, [occurrence.id]: message }))
      setStatus(message)
    } finally { setSavingOccurrenceId(null) }
  }

  const openOccurrenceEditor = occurrence => {
    if (!canEditWorkout(occurrence, dateInZone(new Date(), trainerWorkspace?.relationship?.timeZone || 'UTC'))) return
    const open = () => {
      setEditingOccurrence(occurrence)
      setOccurrenceEditDraft(occurrenceDraft(occurrence))
      setOccurrenceErrors(current => ({ ...current, [occurrence.id]: '' }))
      requestAnimationFrame(() => editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    }
    // Opening the same workout again reloads it, so that asks too.
    if (occurrenceDirty) confirmSheet({ title: 'Throw away your changes?', message: `Your changes to ${niceDate(editingOccurrence.scheduledDate)} haven't been saved.`, confirmText: 'Throw away', danger: true, onConfirm: open })
    else open()
  }

  const closeOccurrenceEditor = () => {
    const close = () => { setEditingOccurrence(null); setOccurrenceEditDraft(null) }
    if (!occurrenceDirty) close()
    else confirmSheet({ title: 'Throw away your changes?', message: `Your changes to ${niceDate(editingOccurrence.scheduledDate)} haven't been saved.`, confirmText: 'Throw away', danger: true, onConfirm: close })
  }

  const saveOccurrenceEdit = async () => {
    if (!editingOccurrence || !occurrenceEditDraft) return
    const problem = planProblem(occurrenceEditDraft)
    if (problem) {
      setOccurrenceErrors(current => ({ ...current, [editingOccurrence.id]: problem.message }))
      setOccurrenceConflicts(current => ({ ...current, [editingOccurrence.id]: false }))
      dayEditor.current?.reveal(problem)
      return
    }
    setSavingOccurrenceId(editingOccurrence.id)
    setOccurrenceErrors(current => ({ ...current, [editingOccurrence.id]: '' }))
    try {
      const saved = await coachingMutation('/occurrences/customize', { occurrenceId: editingOccurrence.id, expectedVersion: editingOccurrence.version, prescription: occurrencePrescription(occurrenceEditDraft) })
      const workspace = await reload()
      if (!verifiedOccurrence(workspace, saved)) throw unverifiedChange()
      setEditingOccurrence(null)
      setOccurrenceEditDraft(null)
      setManagedOccurrenceId(null)
      notify('This workout was customized for one day')
    } catch (error) {
      let message = error.message
      if (error.status === 409) {
        const workspace = await reload().catch(() => null)
        const latest = (workspace?.occurrences || workspace?.workout?.occurrences || []).find(item => item.id === editingOccurrence.id)
        setOccurrenceConflicts(current => ({ ...current, [editingOccurrence.id]: true }))
        // Saving again must build on the newest version, or it would conflict forever.
        if (latest?.state === 'scheduled') {
          setEditingOccurrence(latest)
          message = 'This workout was changed somewhere else. Your edit is still here. Saving again replaces the other change.'
        } else message = latest ? 'This workout was started, finished or taken off the schedule, so it can no longer be changed.' : `${error.message}. Your edit is still here.`
      }
      setOccurrenceErrors(current => ({ ...current, [editingOccurrence.id]: message }))
      setStatus(message)
    } finally { setSavingOccurrenceId(null) }
  }

  const zone = trainerWorkspace?.relationship?.timeZone || 'UTC'
  const today = dateInZone(new Date(), zone)
  const groups = useMemo(() => {
    const rows = trainerWorkspace?.occurrences || trainerWorkspace?.workout?.occurrences || []
    return {
      canceled: rows.filter(item => item.state === 'canceled' && item.cancellationReason === 'explicit' && item.scheduledDate >= today).slice(0, 24),
      // Today's is in the week, also when it is finished.
      past: rows.filter(item => item.scheduledDate < today).slice(-8).reverse()
    }
  }, [trainerWorkspace, today])

  const rows = trainerWorkspace?.occurrences || trainerWorkspace?.workout?.occurrences || []
  const viewedOccurrence = rows.find(item => item.id === viewedOccurrenceId)
  const viewOccurrence = occurrence => {
    setViewedOccurrenceId(occurrence.id)
    requestAnimationFrame(() => detailsRef.current?.scrollIntoView({ block: 'start' }))
  }
  useEffect(() => {
    const id = searchParams.get('occurrence')
    const key = searchParams.toString()
    if (!trainerWorkspace || !id || queryHandled.current === key) return
    queryHandled.current = key
    const occurrence = (trainerWorkspace.occurrences || trainerWorkspace.workout?.occurrences || []).find(item => item.id === id)
    if (!occurrence) { setStatus('This workout is no longer available. Choose a workout from the schedule.'); return }
    setView('overview')
    setViewedOccurrenceId(id)
    if (searchParams.get('edit') === '1') openOccurrenceEditor(occurrence)
  }, [trainerWorkspace, searchParams])

  // Weeks of one import are saved within seconds of each other; group them so they delete together.
  const savedPlans = useMemo(() => {
    const groups = []
    for (const item of [...templates].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))) {
      const week = weekOf(item.name)
      // shortcut: no program id is stored, so a second import with the same name saved within 2 minutes could still join; a repeated week number starts a new group.
      const entry = week ? { ...item, week: Number(week[2]) } : item
      const group = week && groups.find(g => g.base === week[1] && g.total === Number(week[3]) && Math.abs(Date.parse(item.created_at) - g.createdAt) < 120000 && !g.items.some(other => other.week === entry.week))
      if (group) group.items.push(entry)
      else groups.push(week ? { key: item.id, base: week[1], total: Number(week[3]), createdAt: Date.parse(item.created_at), items: [entry] } : { key: item.id, items: [entry] })
    }
    for (const g of groups) if (g.total) g.items.sort((a, b) => a.week - b.week)
    return groups.map(g => ({ ...g, title: g.base || g.items[0].name })).reverse()
  }, [templates])

  const currentPlan = trainerWorkspace?.workout
  const liveTemplate = templates.find(item => item.id === currentPlan?.sourceTemplateId)
  const liveWeek = weekOf(liveTemplate?.name)
  // Same-named imports can exist; the next week is the one saved alongside the live one.
  // shortcut: matched by name, so renaming a week template hides the reminder; store a program id if trainers rename them.
  const nextWeek = liveWeek && templates
    .filter(item => item.name === `${liveWeek[1]} · Week ${Number(liveWeek[2]) + 1} of ${liveWeek[3]}`)
    .sort((a, b) => Math.abs(Date.parse(a.created_at) - Date.parse(liveTemplate.created_at)) - Math.abs(Date.parse(b.created_at) - Date.parse(liveTemplate.created_at)))[0]
  const editCurrent = () => {
    setDraftState(cloneDraft(currentPlan.content))
    setSourceTemplateId(currentPlan.sourceTemplateId || null)
    setSelectedTemplateId(currentPlan.sourceTemplateId || null)
    setTemplateName(liveTemplate?.name || currentPlan.content.name || '')
    setDirty(false)
    setStatus('')
    setView('edit')
    window.scrollTo({ top: 0 })
  }
  // With no recurring plan but one-time workouts on the schedule, "overview" still has something to show.
  const hasOverview = !!currentPlan || rows.length > 0
  const leaveEditor = () => {
    if (sending) return     // it cannot be thrown away any more, and the card comes in a moment
    const go = () => { setDirty(false); setView(hasOverview ? 'overview' : 'choose') }
    if (!dirty) go()
    else confirmSheet({ title: 'Throw away your changes?', message: `Nothing has been sent to ${clientName} yet.`, confirmText: 'Throw away', danger: true, onConfirm: go })
  }
  const readyMade = [
    { key: 'starter', title: '3-day starter plan', subtitle: 'Push, Pull and Legs on Mon, Wed and Fri. Good for most beginners.', content: starterPlanSource(personalState) },
    ...(personalState?.routines?.length ? [{ key: 'personal', title: 'Copy my own plan', subtitle: 'The weekly plan you follow yourself in transforma.', content: personalPlanSource(personalState) }] : []),
    { key: 'blank', title: 'Start from empty', subtitle: 'Add every exercise yourself.', content: emptyWorkout() }
  ]
  const otherClients = recent.filter(item => item.content?.days?.length && item.clientName !== trainerWorkspace?.client?.name).slice(0, 5)
  const toClient = () => nav(`/studio/clients/${relationshipId}`)
  const back = view === 'edit' ? leaveEditor : view === 'choose' && hasOverview ? () => { setImportOpen(false); setSavedStatus(''); setView('overview') } : toClient

  if (!trainerWorkspace) return <CoachingShell mode="trainer" title="Workout plan" eyebrow="Client" back={toClient}>
    <section className="coaching-panel"><p role={loadError ? 'alert' : 'status'}>{loadError || 'Loading client workout…'}</p>{loadError && <div className="coaching-actions"><Button onClick={() => setLoadTry(count => count + 1)}>Try again</Button></div>}</section>
  </CoachingShell>

  return <CoachingShell mode="trainer" title={view === 'choose' ? 'Choose a plan' : view === 'edit' ? 'Check the plan' : 'Workout plan'} eyebrow={trainerWorkspace?.client?.name || 'Client'} back={back}>
    {view === 'sent' && <div className="dm">
      <Sent name={clientName} title={sentTitle}>{firstWorkout ? `First workout: ${niceDay(firstWorkout.scheduledDate).replace(',', '')}, ${firstWorkout.prescription.dayName}` : `${clientName} sees the new plan now.`}</Sent>
      <Button variant="primary" onClick={toClient}>Done</Button>
    </div>}
    {view === 'overview' && currentPlan && <section className="coaching-panel coaching-current-plan">
      <div>
        <span className="coaching-kicker">{clientName}'s plan right now</span>
        <h2>{currentPlan.content.name}</h2>
        <p>{workoutsLine(currentPlan.content)}{daysLine(currentPlan.content) ? ` · ${daysLine(currentPlan.content)}` : ''}</p>
        {liveWeek && <p className="coaching-week-reminder">This is Week {liveWeek[2]} of {liveWeek[3]}. {clientName} repeats it every week until you send the next one.</p>}
      </div>
      <div className="plan-overview-actions">
        {nextWeek && <Button variant="primary" icon="arrowRight" onClick={() => usePlan({ content: nextWeek.content, template: nextWeek })}>Check Week {Number(liveWeek[2]) + 1}, then send</Button>}
        <Button icon="pencil" onClick={editCurrent}>Edit the weekly plan</Button>
        <Button icon="list" onClick={() => setView('choose')}>Give a different plan</Button>
        <Button variant="danger" disabled={removingPlan} onClick={removePlan}>{removingPlan ? 'Deleting…' : 'Delete workout plan'}</Button>
      </div>
    </section>}

    {view === 'overview' && !currentPlan && <section className="coaching-panel"><h2>No weekly plan yet</h2><p>One-time workouts are listed below.</p><Button icon="list" onClick={() => setView('choose')}>Give {clientName} a weekly plan</Button></section>}

    {view === 'overview' && status && <p className="coaching-save-status plan-sent" role="status">{status}</p>}

    {view === 'overview' && viewedOccurrence && <div ref={detailsRef}><WorkoutDetails occurrence={viewedOccurrence} timeZone={zone} today={today} onEdit={trainerWorkspace.relationship.status === 'active' ? openOccurrenceEditor : undefined} onClose={() => {
      setViewedOccurrenceId(null)
      requestAnimationFrame(() => document.querySelector(`[data-date="${viewedOccurrence.scheduledDate}"] .day-name button`)?.focus())
      if (searchParams.has('occurrence')) { const next = new URLSearchParams(searchParams); next.delete('occurrence'); next.delete('edit'); setSearchParams(next, { replace: true }) }
    }}>{trainerWorkspace.relationship.status === 'active' && canEditWorkout(viewedOccurrence, today) && <WorkoutChanges key={`${viewedOccurrence.id}:${viewedOccurrence.version}`} workspace={trainerWorkspace} row={viewedOccurrence} today={today} busy={savingOccurrenceId === viewedOccurrence.id} error={occurrenceErrors[viewedOccurrence.id]} conflict={occurrenceConflicts[viewedOccurrence.id]} onEdit={openOccurrenceEditor} onAction={changeOccurrence} />}</WorkoutDetails></div>}

    {view === 'choose' && <>
      <p className="plan-step">{currentPlan ? `Pick a new plan for ${clientName}. You can check and change it before ${clientName} sees anything.` : `${clientName} has no plan yet. Pick one to start. You can check and change it before ${clientName} sees anything.`}</p>
      {importOpen
        ? <PlanImport unit={draft.unit} clientName={clientName} savedPlans={savedPlans} onReplace={async group => { await archiveGroup(group); await refreshSources() }} onClose={() => setImportOpen(false)} onDone={importDone} />
        : <>
          {(savedStatus || status) && <p className="coaching-save-status plan-sent" role="status">{savedStatus || status}</p>}
          <PlanPicker clientName={clientName} savedPlans={savedPlans} readyMade={readyMade} otherClients={otherClients} liveTemplateId={currentPlan?.sourceTemplateId} newKey={newPlanKey} busyKey={deleting?.text?.endsWith('…') ? deleting.key : null} cardStatus={deleting} onUse={usePlan} onImport={() => { setSavedStatus(''); setImportOpen(true) }} onDelete={deleteTemplates} />
        </>}
    </>}

    {view === 'edit' && <div className="coaching-composer">
      {savedStatus && <p className="coaching-save-status plan-sent" role="status">{savedStatus}</p>}
      <p className="plan-step">Change anything you need. Nothing reaches {clientName} until you tap <strong>Send to {clientName}</strong>.</p>
      <section className="coaching-panel" inert={sending}>
        <WorkoutPlanEditor ref={planEditor} value={draft} onChange={setDraft} onNotice={notify} />
      </section>
      <details className="coaching-panel plan-save-copy" inert={sending}>
        <summary>Save this plan for other clients too</summary>
        <label><span>Plan name</span><input aria-label="Plan name for your saved plans" value={templateName} onChange={event => setTemplateName(event.target.value)} placeholder="e.g. Beginner 3-day" /></label>
        <div className="coaching-actions">
          <Button onClick={saveAsTemplate}>Save as a new plan</Button>
          {selectedTemplateId && templates.some(item => item.id === selectedTemplateId) && <Button onClick={() => updateTemplate(false)}>Update the saved plan</Button>}
        </div>
      </details>
      {publishConflict && <ConflictBanner message={`Someone changed ${clientName}'s schedule while you were editing. The latest schedule is shown; your changes are kept.`} />}
      <div className="plan-send-bar">
        <span role="status">{status || (dirty ? `Not sent to ${clientName} yet` : '')}</span>
        <Button variant="primary" icon="arrowRight" disabled={sending} onClick={publish}>{sending ? 'Sending…' : `Send to ${clientName}`}</Button>
      </div>
    </div>}

    {view === 'overview' && hasOverview && <section className="coaching-panel"><h2>{clientName}'s upcoming workouts</h2><p>Tap a workout to see it, change it or give a day off. Swap trades two days. The weekly plan stays the same.</p>
      <PlanWeeks workspace={trainerWorkspace} today={today} clientName={clientName} onView={viewOccurrence} />
      <OccurrenceGroup title="Days off" empty="No upcoming days off." onView={viewOccurrence} rows={groups.canceled} today={today} moves={moves} setMoves={setMoves} onAction={changeOccurrence} managedId={managedOccurrenceId} setManagedId={setManagedOccurrenceId} savingId={savingOccurrenceId} errors={occurrenceErrors} conflicts={occurrenceConflicts} />
      <OccurrenceGroup title="Past workouts" empty="No past workouts yet." onView={viewOccurrence} rows={groups.past} today={today} moves={moves} setMoves={setMoves} onAction={changeOccurrence} managedId={managedOccurrenceId} setManagedId={setManagedOccurrenceId} savingId={savingOccurrenceId} errors={occurrenceErrors} conflicts={occurrenceConflicts} />
    </section>}

    {editingOccurrence && occurrenceEditDraft && <section ref={editorRef} className="coaching-panel coaching-occurrence-editor-panel">
      <div className="coaching-panel-head"><div><span className="coaching-kicker">Change one workout</span><h2>{editingOccurrence.prescription.dayName} · {niceDate(editingOccurrence.scheduledDate)}</h2><p>Only {niceDate(editingOccurrence.scheduledDate)} changes. {clientName}'s other workouts stay the same. {clientName} sees the change as soon as you save.</p></div><Button onClick={closeOccurrenceEditor}>Cancel</Button></div>
      <WorkoutPlanEditor key={`${editingOccurrence.id}:${editingOccurrence.version}`} ref={dayEditor} value={occurrenceEditDraft} onChange={setOccurrenceDraft} onNotice={notify} singleDay />
      {occurrenceErrors[editingOccurrence.id] && (occurrenceConflicts[editingOccurrence.id]
        ? <ConflictBanner message={occurrenceErrors[editingOccurrence.id]} />
        : <p className="coaching-error" role="alert">{occurrenceErrors[editingOccurrence.id]}</p>)}
      <div className="coaching-actions coaching-publish"><Button variant="primary" disabled={savingOccurrenceId === editingOccurrence.id} onClick={saveOccurrenceEdit}>{savingOccurrenceId === editingOccurrence.id ? 'Saving…' : `Save change for ${niceDate(editingOccurrence.scheduledDate)}`}</Button></div>
    </section>}

  </CoachingShell>
}

// What a trainer can change about one workout that has not started.
function WorkoutChanges({ workspace, row, today, busy, error, conflict, onEdit, onAction }) {
  const [date, setDate] = useState(row.scheduledDate), [sending, setSending] = useState(false)
  const name = row.prescription.dayName, there = date !== row.scheduledDate && onDate(workspace, date)
  const target = swapTo(workspace, row, date, today), home = row.overrideDate && swapTo(workspace, row, row.originalDate, today), off = busy || sending
  const swap = async choice => { setSending(true); await sendSwap(choice, today); setSending(false) }
  const full = date && date !== row.scheduledDate && date >= today && !target
  return <div className="coaching-occurrence-controls workout-changes">
    <Button variant="primary" icon="pencil" disabled={off} onClick={() => onEdit(row)}>Change exercises for this date</Button>
    <label><span>Move to another date</span><input aria-label={`Move ${name} to another date`} type="date" min={today} value={date} onChange={event => setDate(event.target.value)} /></label>
    {full && <p className="coaching-error" role="alert">{there ? `${there.prescription.dayName} on ${niceDay(date)} can no longer be moved.` : `The weekly plan has its own workout on ${niceDay(date)}.`} Choose another date.</p>}
    <Button disabled={off || !target} onClick={() => swap(target)}>{target?.other ? `Swap with ${target.other.prescription.dayName}` : target ? `Move to ${niceDay(date)}` : 'Move'}</Button>
    {target?.other && <p className="workout-details-notice">{target.other.prescription.dayName} moves to {niceDay(row.scheduledDate)}.</p>}
    {home && <Button disabled={off} onClick={() => swap(home)}>Put back on {niceDay(row.originalDate)}{home.other ? ` (${home.other.prescription.dayName} moves to ${niceDay(row.scheduledDate)})` : ''}</Button>}
    {row.customized && !row.oneTime && <Button disabled={off} onClick={() => confirmSheet({ title: 'Return to the weekly plan?', message: 'This one-day change is removed and the workout from the weekly plan is used.', confirmText: 'Return to plan', onConfirm: () => onAction(row, 'customize') })}>Return workout to plan</Button>}
    <Button variant="danger" icon="moon" disabled={off} onClick={() => confirmSheet({ title: 'Give this client a day off?', message: `${name} on ${niceDay(row.scheduledDate)} will become a day off. You can bring it back later.`, confirmText: 'Give day off', danger: true, onConfirm: () => onAction(row, 'cancel') })}>Give day off</Button>
    {error && (conflict ? <ConflictBanner message={error} /> : <p className="coaching-error" role="alert">{error}</p>)}
  </div>
}

function OccurrenceGroup({ title, empty, rows, today, moves, setMoves, onAction, onView, managedId, setManagedId, savingId, errors, conflicts }) {
  return <div className="coaching-schedule-group"><h3>{title}</h3>{!rows.length ? <p className="coaching-empty-inline">{empty}</p> : <div className="coaching-occurrence-list">{rows.map(item => {
    const mutable = item.scheduledDate >= today
    const status = workoutStatus(item, today)
    const canceled = item.state === 'canceled'
    const explicit = item.cancellationReason === 'explicit'
    const managed = managedId === item.id
    const busy = savingId === item.id
    const targetDate = moves[item.id] || item.scheduledDate
    return <div key={item.id} className={managed ? 'managed' : ''}>
      <div className="coaching-occurrence-summary"><span><button type="button" className="workout-details-link" onClick={() => onView(item)}>{item.prescription.dayName}</button><small>{niceDate(item.scheduledDate)}{item.overrideDate ? ` · moved from ${niceDate(item.originalDate)}` : ''}</small></span><StatusBadge status={status.key} label={status.label} /></div>
      {mutable && canceled && explicit && <Button aria-expanded={managed} onClick={() => setManagedId(managed ? null : item.id)}>{managed ? 'Done' : 'Change'}</Button>}
      {managed && <div className="coaching-occurrence-controls">
        {canceled && explicit && <>
          <label><span>Restore date</span><input aria-label={`Restore ${item.prescription.dayName}`} type="date" min={today} value={targetDate} onChange={event => setMoves(current => ({ ...current, [item.id]: event.target.value }))} /></label>
          <Button disabled={busy} onClick={() => onAction(item, 'restore')}>{targetDate === item.scheduledDate ? 'Restore on this date' : 'Restore on selected date'}</Button>
        </>}
        {errors[item.id] && (conflicts[item.id]
          ? <ConflictBanner message={errors[item.id]} />
          : <p className="coaching-error" role="alert">{errors[item.id]}</p>)}
      </div>}
      {(!mutable || ['started', 'completed'].includes(item.state) || (canceled && !explicit)) && <span className="coaching-lock-note">This workout cannot be changed.</span>}
    </div>
  })}</div>}</div>
}
