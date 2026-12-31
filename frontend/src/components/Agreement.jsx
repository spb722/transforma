import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { agree } from '../lib/account.js'
import { t } from '../lib/i18n.js'
import { signOutAsking } from '../sheets.jsx'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'

// Pages of the server, in a tab of their own so that nothing typed here is lost.
export const LegalLinks = ({ center }) => <div className="legal-links" style={center ? { justifyContent: 'center' } : null}>
  <a href="/privacy" target="_blank" rel="noopener">{t('Privacy policy')}</a>
  <a href="/terms" target="_blank" rel="noopener">{t('Terms of use')}</a>
</div>

// One sentence with both links in it: the words in the first brackets lead to the terms, those in the second to the
// privacy policy. A link opens its page and does not tick the box.
export function AgreeBox({ checked, onChange, error }) {
  const [a, terms, b, privacy, c] = t('I am 18 or older, I agree to the [terms of use], and I have read the [privacy policy].').split(/[[\]]/)
  return <div className="agree">
    <label><input id="agree-box" type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} aria-invalid={error || undefined} aria-describedby={error ? 'agree-error' : undefined} />
      <span>{a}<a href="/terms" target="_blank" rel="noopener">{terms}</a>{b}<a href="/privacy" target="_blank" rel="noopener">{privacy}</a>{c}</span></label>
    {error && <div id="agree-error" className="small" role="alert" style={{ color: 'var(--red-text)' }}>{t('Please tick the box first.')}</div>}
  </div>
}

// It closes when there is nothing left to ask: agreed, signed out, or on the page for deleting.
function AgreeSheet({ version }) {
  const nav = useNavigate()
  const [checked, setChecked] = useState(false), [error, setError] = useState(false), [busy, setBusy] = useState(false)
  const go = async () => {
    if (!checked) { setError(true); document.getElementById('agree-box')?.focus(); return }
    setBusy(true)
    try { await agree(version) } catch { useUI.getState().toast(t('Nothing was changed. Check your connection and try again.')) }
    setBusy(false)
  }
  return <>
    <h3>{t('Before you go on')}</h3>
    <div className="muted small" style={{ marginBottom: 14, lineHeight: 1.5 }}>{t('We wrote down what happens with your data, and the rules for using transforma. Please read both.')}</div>
    <AgreeBox checked={checked} onChange={v => { setChecked(v); setError(false) }} error={error} />
    <Button variant="primary" disabled={busy} onClick={go}>{t('Agree and continue')}</Button>
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={() => signOutAsking()}>{t('Sign out')}</Button>
    <Button variant="ghost" className="dim" onClick={() => nav('/delete-account')}>{t('Delete my account')}</Button>
  </>
}
export const agreeSheet = version => useUI.getState().openSheet(() => <AgreeSheet version={version} />, { locked: true })
