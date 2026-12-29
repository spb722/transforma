import { signText } from '../../lib/coaching/meals.js'
import Icon from '../Icon.jsx'
import './trainer-meals.css'

export const MARK_WORDS = { ate: 'Ate it', other: 'Something else', skip: 'Skipped' }
const ICONS = { ate: 'check', other: 'swap', skip: 'minus' }
// What a client said about one meal, as a small sign. Without a mark it is a dot.
export const MealMark = ({ kind }) => <span className={`mw-mark ${kind || 'none'}`} aria-hidden="true">{kind && <Icon name={ICONS[kind]} />}</span>

export const MealSigns = ({ signs }) => signs?.length > 0 && <span className="mw-signs">{signs.map(sign => <span key={sign.id}><Icon name="warning" />{signText(sign)}</span>)}</span>
