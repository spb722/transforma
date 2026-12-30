import { recommend, restCutOf, restLimits, targetsOf, weekAverage, withRestCut } from '../../lib/coaching/diet-maker.js'
import Icon from '../Icon.jsx'

const fmt = n => Math.round(n).toLocaleString('en-US')
const r10 = n => Math.round(n / 10) * 10

// How many days a week have no workout. null without a workout plan, undefined with an older server, which would drop what is set here.
export function restDaysOf({ meals, workout }) {
  if (meals === undefined) return undefined
  return workout ? 7 - new Set(workout.content.days.flatMap(day => day.weekdays)).size : null
}

// "Fewer calories on rest days" on the page of the daily targets.
export default function RestDays({ name, answers, state, restDays, change }) {
  const limits = restDays === undefined ? null : restLimits(answers, state)
  if (!limits) return null
  const { suggested, least, most } = limits, cut = restCutOf(answers, state), on = cut > 0, { calories } = targetsOf(answers, state), { rest } = recommend(answers, state)
  const why = restDays === null ? `${name} has no workout plan yet, so there are no rest days.` : restDays === 0 ? `${name}’s workout plan has no rest days.` : ''
  const step = (label, icon, by, stop) => <button aria-label={label} disabled={stop} onClick={() => change(withRestCut(state, cut + by))}><Icon name={icon} /></button>
  return <>
    <div className="dm-rest-switch"><button className="dm-meal" role="switch" aria-checked={on} aria-describedby={why ? 'dm-rest-why' : undefined} aria-disabled={(!!why && !on) || undefined} onClick={() => { if (on || !why) change(withRestCut(state, on ? 0 : suggested)) }}>
      <span className="n"><b>Fewer calories on rest days</b>{!why && <span className="dm-sub">{name} has {restDays} rest {restDays === 1 ? 'day' : 'days'} a week</span>}</span><span className={`sw${on ? ' on' : ''}`} aria-hidden="true"><span className="knob" /></span>
    </button>{why && <p className="dm-sub" id="dm-rest-why">{why}</p>}</div>
    {on && <><div className="dm-big"><b>Rest days</b><div className="dm-calories dm-rest">{step('Fewer calories on rest days', 'minus', 50, cut >= most)}<output><b>{fmt(calories - cut)}</b> kcal</output>{step('More calories on rest days', 'plus', -50, cut <= least)}</div>
      <span className="dm-note">{cut} less than on workout days{cut === suggested && ' (suggested)'}</span></div>
      {cut >= most && <div className="dm-say warn"><Icon name="warning" /><span>This is the lowest. {calories - cut - 50 < rest ? `${name}’s body needs about ${fmt(r10(rest))} kcal even at rest.` : 'With less, hardly any rice or bread would be left.'}</span></div>}
      <p className="dm-sub">Some servings get smaller. You see each one on the day, and how much protein is left.{restDays > 0 && ` Over the whole week that is about ${fmt(r10(weekAverage(answers, state, restDays)))} kcal a day.`}</p></>}
  </>
}
