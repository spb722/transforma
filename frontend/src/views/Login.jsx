import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { webauthnOK, passkeyLogin, passkeyRegister, api, BIO } from '../lib/api.js'
import { hasData } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { DEMO, REPO } from '../lib/demo.js'
import { MOBILE } from '../lib/mobile.js'
import { useState, useRef, useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'
import { AgreeBox, LegalLinks } from '../components/Agreement.jsx'
import { guestSheet } from '../sheets.jsx'
import { joinIntent } from '../lib/coaching/join.js'
import { lookAround, nav } from '../lib/nav.js'
import { vibrate } from '../lib/sound.js'
import hero from '../img/hero.webp'
import heroDim from '../img/hero-dim.webp'
import './login.css'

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

// The questions for a new profile, in a sheet or on the page after "Start plan". `label` stands above the name, `children` under it.
function ProfileForm({ button, label, focus, done, children }) {
  const { setUser, sync } = useStore()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [inviteOnly, setInviteOnly] = useState(false)
  const [terms, setTerms] = useState(() => useStore.getState().config?.terms), [agreed, setAgreed] = useState(false)
  const [error, setError] = useState(null)   // { text, field? } — field is the box to correct
  const [busy, setBusy] = useState(false)
  const coachingToken = joinIntent()
  const ref = useRef(null)
  useEffect(() => { if (focus) setTimeout(() => ref.current?.focus(), 250) }, [])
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
      setUser(u, { created: true }); done?.()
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
  return <form className="profile-form" noValidate onSubmit={go}>
    {label && <label htmlFor="reg-name">{label}</label>}
    <input ref={ref} {...box('reg-name', t('Your name'), setName)} autoComplete="name" value={name} />
    {errorAt('reg-name')}
    {inviteOnly && !coachingToken && <>
      <div style={{ height: 10 }} />
      <input {...box('reg-code', t('Invite code'), v => setCode(v.toUpperCase()))} autoComplete="off" value={code} style={{ letterSpacing: '.14em', fontWeight: 600, textAlign: 'center' }} />
      {errorAt('reg-code')}
      <div className="dim small" style={{ marginTop: 6 }}>{t('This app is invite-only — enter the code you were given.')}</div>
    </>}
    {inviteOnly && coachingToken && <div className="muted small" style={{ marginTop: 10 }}>
      {t('This coaching invitation lets you create your account. You do not need a separate signup code.')}
    </div>}
    {children}
    <div className="profile-end">
      {terms && <AgreeBox checked={agreed} onChange={v => { setAgreed(v); setError(null) }} error={error?.field === 'agree-box'} />}
      {error && !error.field && <div className="small" role="alert" style={{ color: 'var(--red-text)', margin: '10px 0' }}>{error.text}</div>}
      <Button type="submit" variant="primary" loading={busy}>{button}</Button>
    </div>
  </form>
}

export const RegisterSheet = ({ close }) => <>
  <h3>{t('Create your profile')}</h3>
  <div className="muted small" style={{ marginBottom: 14 }}>{t('Pick a name, then confirm with {0}. The passkey is saved in your device — no password needed.', BIO)}</div>
  <ProfileForm focus button={t('Create passkey')} done={close} />
</>
const register = () => useUI.getState().openSheet(close => <RegisterSheet close={close} />)

// Asked once on this device, after the first plan was started without a profile. "Later" is an answer; Settings keeps its way.
const ASKED = 'transforma_safe_asked'
export const askToKeep = () => {
  if (useStore.getState().user || DEMO || MOBILE || !webauthnOK()) return false
  try { if (localStorage.getItem(ASKED)) return false; localStorage.setItem(ASKED, '1') } catch { return false }
  return true
}
export function KeepSafe() {
  const { user, S } = useStore(), top = useRef(null), home = () => nav('/home', { replace: true })
  useEffect(() => { top.current?.focus({ preventScroll: true }) }, [])
  if (user || !S.program) return <Navigate to="/home" replace />
  return <div className="narrow keep-safe rise">
    <button className="iconbtn" aria-label={t('Back')} onClick={home}><Icon name="chevronLeft" /></button>
    <h1 ref={top} tabIndex={-1} className="wide">{t('Keep your plan safe')}</h1>
    <p className="muted">{t('With a profile, your plan and workouts come back on a new phone.')}</p>
    <ProfileForm label={t('Your name')} button={t('Create my profile')}>
      <div className="card no-password"><Icon name="lock" /><div><b>{t('No password')}</b><p>{t('Your phone makes a passkey: a key that only opens with your face, finger or screen lock.')}</p></div></div>
    </ProfileForm>
    <Button variant="ghost" onClick={home}>{t('Later, keep it on this phone')}</Button>
  </div>
}

const NoPasskeys = () => <div className="card small muted">{t("This browser doesn't support passkeys — you can still use transforma locally on this device.")}</div>
const Kept = () => useStore.getState().workKept() && <div className="card small muted" role="status">{t('Work that has not been sent yet is kept on this device. Sign in with the same profile to get it back.')}</div>
function useSignIn(newHere) {
  const [error, setError] = useState('')
  const enter = async () => {
    setError('')
    try { await signIn() }
    catch (e) { setError(passkeyStopped(e) ? t('Not signed in. New here? Tap “{0}”. Already have a profile? Try again.', newHere) : e.message || t('Sign-in failed')) }
  }
  return [enter, error && <div className="small" role="alert" style={{ color: 'var(--red-text)', lineHeight: 1.5 }}>{error}</div>]
}

// Inside a trainer's invitation: sign in, or make a profile, and stay on that page.
export function SignIn() {
  const seen = useStore(s => s.known()), [enter, error] = useSignIn(t('Create new profile'))
  const buttons = [<Button key="new" variant={seen ? 'secondary' : 'primary'} icon="sparkles" onClick={register}>{t('Create new profile')}</Button>,
    <Button key="enter" variant={seen ? 'primary' : 'secondary'} icon="person" onClick={enter}>{t('Sign in with passkey')}</Button>]
  const terms = useStore(s => s.config?.terms)
  return <div className="narrow sign-in">
    <div className="dim small">{t('A passkey lets you sign in with {0} instead of a password.', BIO)}<br />{t('Each profile keeps its own plan, workouts & body weight.')}</div>
    <Kept />
    {webauthnOK() ? <>{error}{seen ? buttons.reverse() : buttons}</> : <NoPasskeys />}
    {terms && <LegalLinks center />}
  </div>
}

export default function Welcome() {
  const { setGuest, known, config, S } = useStore(), seen = known(), passkeys = webauthnOK()
  const fresh = seen ? t('I am new here') : t('Get started'), [enter, error] = useSignIn(fresh)
  const [lit, setLit] = useState(false), green = (S.accent || 'lime') === 'lime'
  const start = () => { vibrate(10); lookAround(); nav('/plans') }
  const full = !seen || !passkeys
  return <div className="welcome">
    <div className="welcome-pic">
      <img src={heroDim} alt="" />
      {green && <img className={'lamp' + (lit ? ' on' : '')} src={hero} alt="" onLoad={() => setLit(true)} />}
    </div>
    <div className="welcome-in rise">
      <h1 className="wide">{t('Stronger than last time.')}</h1>
      <p className="welcome-line">{t('A plan that fits you, and the right weight for every set.')}</p>
      {/* Demo build: there is no server to sign in to, the only way in is without a profile. */}
      {DEMO ? <>
        <Button variant="primary" onClick={() => setGuest(true)}>{t('Start the demo')}</Button>
        <p className="muted small">{t('This demo runs entirely in your browser on example data — nothing is sent anywhere. Passkey sign-in and sync across your devices come with the transforma server, which you get by self-hosting it.')}</p>
        <a className="muted small" href={REPO} target="_blank" rel="noopener">{t('Self-host it in a minute →')}</a>
      </> : <>
        <Kept />
        {error}
        {full && <Button variant="primary" onClick={start}>{fresh}</Button>}
        {passkeys ? <Button variant={seen ? 'primary' : 'ghost'} onClick={enter}>{seen ? t('Sign in') : t('I have a profile')}</Button> : <NoPasskeys />}
        {!full && <Button variant="ghost" onClick={start}>{fresh}</Button>}
        {config?.terms && <LegalLinks center />}
      </>}
    </div>
  </div>
}
