import { useNavigate } from 'react-router-dom'
import { t } from '../../lib/i18n.js'
import Icon from '../Icon.jsx'

// For a client whose trainer has no answers yet. Older servers do not say, and then nothing is asked.
// `main`: the first thing on Home, while there is nothing else to do.
export default function DetailsCard({ workspace, main }) {
  const nav = useNavigate()
  if (workspace?.relationship?.status !== 'active' || workspace.detailsFilled !== false) return null
  const name = workspace.trainer?.displayName || t('Your trainer')
  const open = () => nav(`/coaching/${workspace.relationship.id}/details`)
  if (main) return <div className="trainer-block plans-best">
    <div><h2>{t('{0} needs a few details', name)}</h2><p className="plans-text">{t('They help {0} make your plan.', name)}</p></div>
    <button className="trainer-cta" onClick={open}><span>{t('Fill in my details')}</span><Icon name="arrowRight" /></button>
  </div>
  return <button className="details-card" onClick={open}>
    <Icon name="clipboard" />
    <span><strong>{t('{0} needs a few details', name)}</strong><small>{t('They help {0} make your plan.', name)}</small><b>{t('Fill in my details')}</b></span>
    <Icon name="chevronRight" />
  </button>
}
