import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { coachingApi, coachingMutation } from '../../lib/coaching/api.js'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { niceTime } from '../../lib/coaching/words.js'
import { describeInvitation, shareText } from '../../lib/coaching/invitations.js'
import CoachingShell from '../../components/coaching/CoachingShell.jsx'
import { Button, StatusBadge, EmptyState, SkeletonRow } from '../../components/ui.jsx'
import JoinAlerts from '../../components/coaching/JoinAlerts.jsx'
import { confirmSheet } from '../../sheets.jsx'

// A phone has a share menu of its own. Computers have one too, but there copying is what people do.
const canShare = () => !!navigator.share && matchMedia('(pointer:coarse)').matches

export default function Invitations() {
  const nav = useNavigate()
  const bootstrap = useCoachingStore(s => s.bootstrap)
  const userId = useCoachingStore(s => s.userId)
  const loadBootstrap = useCoachingStore(s => s.loadBootstrap)
  const startRevalidation = useCoachingStore(s => s.startRevalidation)
  const stopRevalidation = useCoachingStore(s => s.stopRevalidation)
  const [items, setItems] = useState(null)
  const [share, setShare] = useState(null)
  const [error, setError] = useState('')
  const [profileError, setProfileError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  // Open while asking for a name: { id, name }, where a missing id means a new invitation.
  const [form, setForm] = useState(null)
  const [copyState, setCopyState] = useState('')
  const generation = useRef(0)
  const loadSequence = useRef(0)
  const copySequence = useRef(0)
  const savingRef = useRef(false)
  const refreshProfile = useCallback(async () => {
    const accountGeneration = generation.current
    try {
      await loadBootstrap()
      if (accountGeneration === generation.current) setProfileError('')
    } catch (error) { if (accountGeneration === generation.current) setProfileError(error.message) }
  }, [loadBootstrap])
  const load = useCallback(async () => {
    const request = ++loadSequence.current
    const accountGeneration = generation.current
    const current = () => request === loadSequence.current && accountGeneration === generation.current && useCoachingStore.getState().userId === userId
    setLoading(true)
    try {
      const result = await coachingApi('/invitations')
      if (current()) { setItems(result.items); setLoadError('') }
    } catch (error) {
      if (current()) {
        if ([401, 403, 404].includes(error.status)) setItems(null)
        setLoadError(error.message)
      }
    } finally { if (current()) setLoading(false) }
  }, [userId])
  useEffect(() => {
    generation.current += 1
    setItems(null); setShare(null); setError(''); setProfileError(''); setLoadError(''); setCopyState(''); setSaving(false); setForm(null); savingRef.current = false
    refreshProfile()
    load()
    startRevalidation(load)
    return () => { stopRevalidation(); generation.current += 1; loadSequence.current += 1; copySequence.current += 1 }
  }, [refreshProfile, load, startRevalidation, stopRevalidation])
  const submit = async event => {
    event.preventDefault()
    if (savingRef.current) return
    const accountGeneration = generation.current
    savingRef.current = true; setSaving(true); setError('')
    try {
      const result = form.id
        ? await coachingMutation('/invitations/name', { invitationId: form.id, clientName: form.name })
        : await coachingMutation('/invitations', { clientName: form.name })
      if (accountGeneration !== generation.current || useCoachingStore.getState().userId !== userId) return
      setForm(null)
      if (!form.id) { copySequence.current += 1; setShare(result); setCopyState('') }
      await load()
    } catch (error) { if (accountGeneration === generation.current) setError(error.message) }
    finally { if (accountGeneration === generation.current) { savingRef.current = false; setSaving(false) } }
  }
  const doRevoke = async id => {
    const accountGeneration = generation.current
    setError('')
    try {
      await coachingMutation('/invitations/revoke', { invitationId: id })
      if (accountGeneration !== generation.current || useCoachingStore.getState().userId !== userId) return
      if (share?.id === id) { copySequence.current += 1; setShare(null); setCopyState('') }
      await load()
    } catch (error) { if (accountGeneration === generation.current) setError(error.message) }
  }
  // Revoking permanently invalidates the link — a client holding it can no longer
  // use it to connect, so FR-013 requires confirmation before it applies.
  const revoke = (id, name) => confirmSheet({
    title: name ? `Revoke the invitation for ${name}?` : 'Revoke this invitation?',
    message: 'The link stops working immediately. Create a new invitation if this client still needs to connect.',
    confirmText: 'Revoke',
    danger: true,
    onConfirm: () => doRevoke(id)
  })
  const copy = async () => {
    const accountGeneration = generation.current
    const request = ++copySequence.current
    setCopyState('')
    try {
      await navigator.clipboard.writeText(share.shareUrl)
      if (accountGeneration === generation.current && request === copySequence.current) setCopyState('copied')
    } catch {
      if (accountGeneration === generation.current && request === copySequence.current) setCopyState('manual')
    }
  }
  const sendLink = async () => {
    setCopyState('')
    try { await navigator.share({ text: shareText(share) }) } catch (error) {
      // Put away without sharing, or tapped twice.
      if (!['AbortError', 'InvalidStateError'].includes(error.name)) setCopyState('unshared')
    }
  }
  // A used link is no use to copy or revoke, so its panel goes once the client joins.
  const linkOpen = share && !items?.some(item => item.id === share.id && item.state !== 'pending')
  const needsSetup = bootstrap && !bootstrap.trainerProfile
  const action = linkOpen ? null : needsSetup
    ? <Button variant="primary" icon="plus" onClick={() => nav('/studio/settings?next=invite')}>Set up and invite</Button>
    : <Button variant={form ? 'plain' : 'primary'} icon="plus" disabled={!bootstrap?.trainerProfile || saving} onClick={() => { setError(''); setForm({ name: '' }) }}>New invitation</Button>
  return <CoachingShell mode="trainer" title="Invitations" eyebrow="Trainer Studio" action={action}>
    {needsSetup && <div className="coaching-banner"><div><strong>Studio profile required</strong><p>Save your trainer name and time zone before creating invitations.</p></div></div>}
    {bootstrap?.trainerProfile && <JoinAlerts />}
    {profileError && <div className="coaching-error" role="alert"><p>{profileError}</p><div className="coaching-actions"><Button onClick={refreshProfile}>Try again</Button></div></div>}
    {error && <div className="coaching-error" role="alert">{error}</div>}
    {form && <form key={form.id || 'new'} className="coaching-panel coaching-form" onSubmit={submit}>
      <label><span>{form.id ? 'Who did you send this invitation to?' : 'Who is this invitation for?'}</span><input autoFocus required maxLength="60" autoComplete="off" placeholder="Client’s name" disabled={saving} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /><small>Only you see this name.</small></label>
      <div className="coaching-actions"><Button variant="primary" type="submit" disabled={saving || !form.name.trim()}>{saving ? 'Saving…' : form.id ? 'Save name' : 'Create link'}</Button><Button type="button" disabled={saving} onClick={() => { setError(''); setForm(null) }}>Cancel</Button></div>
    </form>}
    {linkOpen && <section className="coaching-panel coaching-share"><div><span>One-time invitation link for {share.clientName}</span><strong>{share.shareUrl}</strong><small>Expires {niceTime(share.expiresAt)}. This link is shown only now.</small>
      {copyState === 'copied' && <p role="status">Link copied.</p>}
      {copyState === 'unshared' && <p role="status">The phone could not open its share menu. Copy the link instead.</p>}
      {copyState === 'manual' && <div className="coaching-form"><p role="status">Copying is unavailable. Select the link below and copy it manually.</p><label><span>Invitation link</span><input readOnly value={share.shareUrl} onFocus={event => event.target.select()} /></label></div>}
    </div>
      {canShare() && <div className="coaching-share-wide"><Button variant="primary" icon="upload" onClick={sendLink}>Share link</Button><Button icon="link" onClick={copy}>Copy link</Button></div>}
      <div className="coaching-actions">{!canShare() && <Button variant="primary" onClick={copy}>Copy link</Button>}<Button onClick={() => revoke(share.id, share.clientName)}>Revoke</Button><Button onClick={() => { copySequence.current += 1; setShare(null); setCopyState('') }}>Done</Button></div></section>}
    <section className="coaching-panel"><div className="coaching-panel-head"><div><h2>Invitation history</h2>{items?.some(item => item.state === 'pending') && <p>Lost the link? Revoke the invitation and make a new one.</p>}</div></div>
      {loadError && <div className="coaching-error" role="alert"><p>{loadError}</p>{items && <p>Showing the last loaded invitations. They may be out of date.</p>}<div className="coaching-actions"><Button disabled={loading} onClick={load}>Try again</Button></div></div>}
      {items === null ? loading ? <div className="coaching-client-list" role="status" aria-label="Loading invitations"><SkeletonRow /><SkeletonRow /></div> : <p>Invitation history is unavailable.</p> : !items.length ? <EmptyState icon="link" description="No invitations yet." /> : <div className="coaching-client-list">{items.map(item => {
        const { title, label, detail } = describeInvitation(item)
        return <div className="coaching-invite-row" key={item.id}><span><strong>{title}</strong><small>{detail}</small></span><StatusBadge status={item.state} label={label} />
          {item.state === 'pending' && !item.clientName && <Button onClick={() => { setError(''); setForm({ id: item.id, name: '' }); window.scrollTo(0, 0) }}>Add name</Button>}
          {item.state === 'pending' && <Button aria-label={item.clientName ? `Revoke invitation for ${title}` : undefined} onClick={() => revoke(item.id, item.clientName)}>Revoke</Button>}</div>
      })}</div>}
    </section>
  </CoachingShell>
}
