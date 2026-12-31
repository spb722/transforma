import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../components/ui.jsx'
import Icon from '../components/Icon.jsx'
import { deleteAccount } from '../lib/account.js'
import { VAULT, webauthnOK } from '../lib/api.js'
import { exportFile } from '../lib/export-file.js'
import { t } from '../lib/i18n.js'
import { useStore } from '../store/useStore.js'
import { passkeyStopped, signIn } from './Login.jsx'

// Also for people who only use the phone app: /delete-account of the server leads here, signed in or not.
export default function DeleteAccount() {
  const nav = useNavigate()
  // An address of its own: the page starts anew when nobody is signed in any more.
  const done = useLocation().pathname.endsWith('/done')
  const { user } = useStore()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const attempt = async (work, stopped) => {
    if (busy) return
    setBusy(true); setError('')
    try { await work() }
    catch (e) {
      setError(passkeyStopped(e) ? stopped
        : e.code === 'ADMIN_ACCOUNT' ? t('This account manages the server, so it cannot be deleted here.')
        : e.code === 'OTHER_PASSKEY' ? t('That passkey belongs to another profile. Nothing was deleted.')
        : !e.status || e.status >= 500 ? t('It is not certain that this worked. Check your internet, then try again.') : e.message)
    }
    setBusy(false)
  }
  const more = <p className="legal-links"><a href="/delete-account" target="_blank" rel="noopener">{t('What exactly is deleted, and what stays?')}</a></p>
  const problem = error && <p className="small" role="alert" style={{ color: 'var(--red-text)', lineHeight: 1.5 }}>{error}</p>

  if (done && !user) return <div className="narrow delete-account" role="status">
    <h1 className="headline" style={{ fontSize: 28 }}>{t('Your account is deleted')}</h1>
    <p className="muted" style={{ lineHeight: 1.5 }}>{t('Your passkey stays in {0} until you remove it there. On your other devices, sign out or remove the app.', VAULT)}</p>
    <Button variant="primary" onClick={() => nav('/', { replace: true })}>{t('Close')}</Button>
  </div>

  return <div className="narrow delete-account">
    <div className="hdr">
      {user && <button className="iconbtn" onClick={() => nav('/settings')} aria-label={t('Settings')}><Icon name="chevronLeft" /></button>}
      <div><h1>{t('Delete my account')}</h1>{user && <div className="sub">{user.name}</div>}</div>
    </div>
    <p style={{ lineHeight: 1.5 }}>{t('This deletes your profile, workouts, plans, weights and coaching records right away. It cannot be undone.')}</p>
    {user?.capabilities?.trainer && <p style={{ lineHeight: 1.5 }}>{t('Coaching ends for all your clients. They keep their own workouts and the plans you gave them.')}</p>}
    {more}
    {user ? <>
      <p className="muted small" style={{ lineHeight: 1.5 }}>{t('Want to keep your workouts? Export a backup first.')}</p>
      <Button variant="secondary" icon="download" disabled={busy} onClick={() => exportFile(useStore.getState().backup())}>{t('Export backup')}</Button>
      <div />
      <Button variant="danger" icon="trash" disabled={busy} onClick={() => attempt(async () => { await deleteAccount(); nav('/delete-account/done', { replace: true }) }, t('Not confirmed, so nothing was deleted.'))}>{t('Delete my account')}</Button>
      <p className="muted small" style={{ textAlign: 'center' }}>{t('You confirm this with your passkey.')}</p>
      {problem}
      <Button variant="ghost" disabled={busy} onClick={() => nav('/settings')}>{t('Keep my account')}</Button>
    </> : webauthnOK() ? <>
      <p className="muted small" style={{ lineHeight: 1.5 }}>{t('Sign in first, with the same passkey as in the app.')}</p>
      <Button variant="primary" icon="person" disabled={busy} onClick={() => attempt(signIn, t('Sign-in failed'))}>{t('Sign in with passkey')}</Button>
      {problem}
    </> : <p className="muted">{t('Passkeys not supported in this browser.')}</p>}
  </div>
}
