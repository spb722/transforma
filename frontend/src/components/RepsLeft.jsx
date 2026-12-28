import { ANSWERS, answerText } from '../lib/auto-weight.js'
import { t } from '../lib/i18n.js'

// "How many more could you do?" with its five answers. One tap logs the set. `label` starts what a screen reader says.
export default function RepsLeft({ no, label, value, hint, onAnswer }) {
  return <div className="repsleft" role="group" aria-label={t('After set {0}: how many more could you do?', no)}>
    <p>{t('After set {0}: how many more could you do?', no)}</p>
    <div className="repsleft-five">
      {ANSWERS.map(left => <button type="button" key={left} aria-pressed={value === left} aria-label={`${label}: ${t('{0} left', answerText(left))}`} onClick={() => onAnswer(left)}>{answerText(left)}</button>)}
    </div>
    {hint && <small>{t('Tap a number to log the set')}</small>}
  </div>
}
