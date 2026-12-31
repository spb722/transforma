import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { webauthnOK, passkeyLogin, passkeyRegister, api, BIO } from '../lib/api.js'
import { hasData } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { DEMO, REPO } from '../lib/demo.js'
import { useState, useRef, useEffect } from 'react'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'
import { AgreeBox, LegalLinks } from '../components/Agreement.jsx'
import { guestSheet } from '../sheets.jsx'
import { joinIntent } from '../lib/coaching/join.js'
import { nav } from '../lib/nav.js'

// The browser reports a cancelled, failed and missing passkey the same way, without saying which.
export const passkeyStopped = e => e.name === 'NotAllowedError' || e.name === 'AbortError'

// Signs in. What was logged here without an account becomes theirs only if they say so.
export async function signIn() {
  const u = await passkeyLogin(), { setUser, sync } = useStore.getState()
  setUser(u); await sync()
  if (useStore.getState().user?.id !== u.id) return       // the page still keeps what somebody else typed, and says so
  useUI.getState().toast(t('Welcome back, {0}', u.name))
  if (useStore.getState().guestKept()) guestSheet()
}
export const signInAgain = () => signIn().catch(e => useUI.getState().toast(passkeyStopped(e) ? t('Sign-in failed') : e.message || t('Sign-in failed')))

export function RegisterSheet({ close }) {
  const { setUser, sync } = useStore()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [inviteOnly, setInviteOnly] = useState(false)
  const [terms, setTerms] = useState(() => useStore.getState().config?.terms), [agreed, setAgreed] = useState(false)
  const [error, setError] = useState(null)   // { text, field? } — field is the box to correct
  const [busy, setBusy] = useState(false)
  const coachingToken = joinIntent()
  const ref = useRef(null)
  useEffect(() => { setTimeout(() => ref.current?.focus(), 250) }, [])
  useEffect(() => { api('/api/config').then(c => { setInviteOnly(!!c.invite_only); setTerms(c.terms) }).catch(() => {}) }, [])
  const fail = (text, field) => { setError({ text, field }); if (field) document.getElementById(field)?.focus() }
  const go = async event => {
    event.preventDefault()
    if (busy) return
    const n = name.trim()
    if (!n) return fail(t('Enter a name'), 'reg-name')
    if (inviteOnly && !code.trim() && !coachingToken) return fail(t('An invite code is required'), 'reg-code')
    if (terms && !agreed) return fail(null, 'agree-box')
    setError(null); setBusy(true)
    try {
      const u = await passkeyRegister(n, code.trim(), coachingToken, agreed ? terms : undefined)
      setUser(u, { created: true }); close()
      if (!coachingToken) nav('/home', { replace: true })
      if (hasData(useStore.getState().S)) { await sync(); useUI.getState().toast(t('Profile created — data from this device moved into it')) }
      else { await sync(); useUI.getState().toast(t('Welcome, {0}', u.name)) }
    } catch (e) { fail(passkeyStopped(e) ? t('The passkey was not created. Your name is still here, so you can try again.') : e.message || t('Registration failed')) }
    setBusy(false)
  }
  const errorAt = field => error?.field === field && <div id={field + '-error'} className="small" role="alert" style={{ color: 'var(--red-text)', marginTop: 6 }}>{error.text}</div>
  const box = (id, label, set) => ({ id, className: 'input', placeholder: label, 'aria-label': label, maxLength: 40, enterKeyHint: 'go',
    'aria-invalid': error?.field === id || undefined, 'aria-describedby': error?.field === id ? id + '-error' : undefined,
    onChange: e => { set(e.target.value); setError(null) } })
  return <form noValidate onSubmit={go}>
    <h3>{t('Create your profile')}</h3>
    <div className="muted small" style={{ marginBottom: 14 }}>{t('Pick a name, then confirm with {0}. The passkey is saved in your device — no password needed.', BIO)}</div>
    <input ref={ref} {...box('reg-name', t('Your name'), setName)} autoComplete="name" value={name} />
    {errorAt('reg-name')}
    {inviteOnly && !coachingToken && <>
      <div style={{ height: 10 }} />
      <input {...box('reg-code', t('Invite code'), v => setCode(v.toUpperCase()))} autoComplete="off" value={code} style={{ letterSpacing: '.14em', fontWeight: 600, textAlign: 'center' }} />
      {errorAt('reg-code')}
      <div className="dim small" style={{ marginTop: 6 }}>{t('This app is invite-only — enter the code you were given.')}</div>
    </>}
    {inviteOnly && coachingToken && <div className="card small muted" style={{ marginTop: 10, textAlign: 'left' }}>
      {t('This coaching invitation lets you create your account. You do not need a separate signup code.')}
    </div>}
    {terms && <AgreeBox checked={agreed} onChange={v => { setAgreed(v); setError(null) }} error={error?.field === 'agree-box'} />}
    <div style={{ height: 12 }} />
    <Button type="submit" variant="primary" disabled={busy}>{t('Create passkey')}</Button>
    {error && !error.field && <div className="small" role="alert" style={{ color: 'var(--red-text)', marginTop: 10 }}>{error.text}</div>}
  </form>
}

export default function Login({ embedded = false, allowGuest = true }) {
  const { setGuest, workKept, known, config } = useStore()
  const [error, setError] = useState('')
  const tryIt = async () => {
    setError('')
    try { await signIn() }
    catch (e) { setError(passkeyStopped(e) ? t('Not signed in. New here? Tap “{0}”. Already have a profile? Try again.', t('Create new profile')) : e.message || t('Sign-in failed')) }
  }
  const head = <>
    <div style={{ fontSize: 54, display: 'flex', justifyContent: 'center', color: 'var(--acc-text)' }}><Icon name="dumbbell" /></div>
    <h1 style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-.028em', margin: '10px 0 4px' }}>transforma</h1>
  </>
  const wrap = { display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: embedded ? 'auto' : '78vh', textAlign: 'center' }

  // Demo build: no backend to sign in against — the only way in is the local guest profile.
  if (DEMO) return (
    <div className="narrow" style={wrap}>
      {head}
      <div className="muted" style={{ marginBottom: 30 }}>{t('Live demo — everything stays in this browser.')}</div>
      <Button variant="primary" icon="sparkles" onClick={() => setGuest(true)}>{t('Start the demo')}</Button>
      <div className="card small muted" style={{ textAlign: 'left', marginTop: 16 }}>
        {t('This demo runs entirely in your browser on example data — nothing is sent anywhere. Passkey sign-in and sync across your devices come with the transforma server, which you get by self-hosting it.')}
      </div>
      <div className="dim small" style={{ marginTop: 22, lineHeight: 1.6 }}>
        <a href={REPO} target="_blank" rel="noopener">{t('Self-host it in a minute →')}</a>
      </div>
    </div>
  )

  const seen = known()
  const enter = <Button variant={seen ? 'primary' : 'secondary'} icon="person" onClick={tryIt}>{t('Sign in with passkey')}</Button>
  const create = <Button variant={seen ? 'secondary' : 'primary'} icon="sparkles" onClick={() => useUI.getState().openSheet(close => <RegisterSheet close={close} />)}>{t('Create new profile')}</Button>
  return (
    <div className={embedded ? 'narrow' : 'narrow login'} style={embedded ? wrap : null}>
      <div className="login-head">
        {head}
        <div className="muted">{t('Your workouts. Your weights. Your profile.')}</div>
        <div className="dim small" style={{ margin: '14px 0 24px', lineHeight: 1.5 }}>{t('A passkey lets you sign in with {0} instead of a password.', BIO)}<br />{t('Each profile keeps its own plan, workouts & body weight.')}</div>
        {workKept() && <div className="card small muted" role="status" style={{ textAlign: 'left', marginBottom: 16 }}>{t('Work that has not been sent yet is kept on this device. Sign in with the same profile to get it back.')}</div>}
      </div>
      {webauthnOK() ? <>
        {error && <div className="small" role="alert" style={{ color: 'var(--red-text)', marginBottom: 12, lineHeight: 1.5 }}>{error}</div>}
        {seen ? enter : create}
        <div style={{ height: 10 }} />
        {seen ? create : enter}
        <div style={{ height: 10 }} />
      </> : <div className="card small muted" style={{ textAlign: 'left' }}>{t("This browser doesn't support passkeys — you can still use transforma locally on this device.")}</div>}
      {allowGuest && <Button variant="ghost" className="dim" onClick={() => setGuest(true)}>{t('Continue without account')}</Button>}
      {config?.terms && <LegalLinks center />}
    </div>
  )
}
