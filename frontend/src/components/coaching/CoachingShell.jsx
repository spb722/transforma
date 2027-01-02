import { NavLink, useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { t } from '../../lib/i18n.js'
import Icon from '../Icon.jsx'
import { BackButton } from '../ui.jsx'

// Also the bar at the bottom of a phone (TabBar.jsx). The studio is English only.
export const studioNav = [
  ['/studio', 'house', 'Overview'],
  ['/studio/invitations', 'link', 'Invitations'],
  ['/home', 'dumbbell', 'My workouts'],
  ['/studio/settings', 'gear', 'Settings']
]

// `back`: what the arrow does, on every page below the first one. A client has the normal bar, and nothing at the side.
export default function CoachingShell({ mode, title, eyebrow, back, action, children }) {
  const nav = useNavigate()
  const user = useStore(s => s.user)
  const trainer = mode === 'trainer'
  return <div className={'coaching-app' + (trainer ? '' : ' client')}>
    {trainer && <aside className="coaching-nav" aria-label="Trainer Studio">
      <button className="coaching-brand" onClick={() => nav('/studio')}>
        <span className="coaching-mark"><Icon name="dumbbell" /></span>
        <span><strong>transforma</strong><small>Trainer Studio</small></span>
      </button>
      <nav>
        {studioNav.map(([to, icon, label]) => <NavLink key={to} to={to} end={to === '/studio'}>
          <Icon name={icon} /><span>{label}</span>
        </NavLink>)}
      </nav>
      <div className="coaching-account"><Icon name="personCircle" /><span><strong>{user?.name}</strong><small>Trainer account</small></span></div>
    </aside>}
    <main className="coaching-main">
      {back && <BackButton label={trainer ? 'Back' : t('Back')} onClick={back} />}
      <header className="coaching-header">
        <div className="coaching-title">{eyebrow && <p>{eyebrow}</p>}<h1>{title}</h1></div>
        {action}
      </header>
      {children}
    </main>
  </div>
}
