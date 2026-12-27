import { useLocation } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { t } from '../lib/i18n.js'
import { signInAgain } from '../views/Login.jsx'
import Icon from './Icon.jsx'
import { Button } from './ui.jsx'

const ENDED = 'You are signed out, but what you typed is still here. Sign in again, or save it first: then it is kept on this device for you.'
const OTHER = 'Somebody else is signed in on this browser now, but what you typed is still here. Sign in again, or save it first: then it is kept on this device for you.'

export const PRIVATE = 'Your answers for the Coach are private: they are not sent, and not kept on this device. Sign in again to go on.'

// The session ended while something was being typed. The page locks once that is saved or given up.
export default function ClosingBanner() {
  const closing = useStore(s => s.closing), { pathname } = useLocation()
  if (!closing) return null
  return <div className="inline-banner banner-neutral" role="alert"><Icon name="warning" />
    <span className="inline-banner-m">{pathname === '/coach/intake' ? `${t(closing === 'OTHER' ? 'Somebody else is signed in on this browser now.' : 'You are signed out.')} ${t(PRIVATE)}` : t(closing === 'OTHER' ? OTHER : ENDED)}
      <span className="inline-banner-b"><Button size="sm" variant="primary" onClick={signInAgain}>{t('Sign in with passkey')}</Button></span>
    </span>
  </div>
}
