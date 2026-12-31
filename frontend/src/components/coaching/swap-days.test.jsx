import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { useCoachingStore } from '../../store/useCoachingStore.js'
import { dateInZone } from '../../lib/coaching/dates.js'
import { shiftDay } from '../../lib/coaching/schedule.js'
import { swapTo } from '../../lib/coaching/swap.js'
import { LANGS } from '../../lib/i18n.js'
import { useUI } from '../../store/useUI.js'
import PlanWeeks, { sendSwap } from './PlanWeeks.jsx'
import { SwapButton, useSwaps } from './SwapDays.jsx'

const asked = vi.hoisted(() => ({ bodies: [], answer: null, personal: { workouts: [], active: null } }))
vi.mock('../../lib/request.js', async original => ({ ...await original(), request: async (path, { body }) => {
  if (!path.endsWith('/occurrences/swap')) throw new TypeError('away')
  asked.bodies.push(JSON.parse(body))
  return { ok: true, status: 200, data: { data: asked.answer() } }
} }))
vi.mock('../../store/useStore.js', () => ({ useStore: Object.assign(selector => selector({ S: asked.personal }), { getState: () => ({ S: asked.personal }) }) }))

const today = dateInZone(new Date(), 'UTC'), later = shiftDay(today, 2)
const row = (id, date, more) => ({ id, version: 1, scheduledDate: date, originalDate: date, overrideDate: null, state: 'scheduled', swap: null, prescription: { dayName: id, exercises: [{}] }, ...more })
const space = (more = {}) => ({ relationship: { id: 'rel', status: 'active', timeZone: 'UTC' }, client: { name: 'Asha Test' }, occurrences: [row('Legs', today), row('Chest', later)], ...more })
const swapped = by => space({ occurrences: [row('Legs', later, { version: 2, overrideDate: later, swap: { by, with: 'Chest', from: today } }), row('Chest', today, { version: 2, overrideDate: today, swap: { by, with: 'Legs', from: later } })] })
const Card = ({ workspace }) => { const swaps = useSwaps(workspace); return <>{swaps.line}<SwapButton swaps={swaps} /></> }
const card = workspace => renderToStaticMarkup(<Card workspace={workspace} />)

beforeEach(() => { asked.bodies.length = 0; asked.personal = { workouts: [], active: null }; useCoachingStore.setState({ userId: 'client', ownWorkspace: space(), ownViewedWorkspace: null, trainerWorkspace: null }) })

describe('sending a swap', () => {
  const swap = () => swapTo(space(), space().occurrences[0], later, today)
  it('changes nothing before the server has agreed, and asks the same again when nobody answered', async () => {
    asked.answer = () => { throw new TypeError('Failed to fetch') }
    for (let i = 0; i < 2; i += 1) await expect(useCoachingStore.getState().swapDays(swap())).rejects.toThrow('Failed to fetch')
    expect(useCoachingStore.getState().ownWorkspace).toEqual(space())
    asked.answer = () => ({ relationshipId: 'rel', occurrences: swapped('client').occurrences })
    await useCoachingStore.getState().swapDays(swap())
    expect(new Set(asked.bodies.map(body => body.mutationId)).size).toBe(1)
    expect(useCoachingStore.getState().ownWorkspace.occurrences.map(item => item.scheduledDate)).toEqual([later, today])
    await useCoachingStore.getState().swapDays(swap())
    expect(asked.bodies.at(-1).mutationId).not.toBe(asked.bodies[0].mutationId)
  })
})

describe('the card of today', () => {
  it('offers the swap, and after it the way back', () => {
    expect(card(space())).toContain('Swap day')
    expect(card(swapped('client'))).toMatch(/Legs is now on .*Swap back/)
    expect(card(swapped('trainer'))).toContain('Swap day')
  })
  it('offers nothing when a workout is open or finished here, or there is nothing to swap with', () => {
    asked.personal = { workouts: [], active: { id: 'x' } }; expect(card(space())).toBe('')
    asked.personal = { workouts: [{ occurrenceId: 'Legs' }], active: null }; expect(card(space())).toBe('')
    asked.personal = { workouts: [], active: null }
    expect(card(space({ occurrences: [row('Legs', today, { state: 'started' }), row('Chest', later)] }))).toBe('')
    expect(card(null)).toBe('')
  })
})

describe('the week of the trainer', () => {
  const week = workspace => renderToStaticMarkup(<PlanWeeks workspace={workspace} today={today} clientName="Asha" onView={() => {}} />)
  it('says who swapped, and lets it be put back in one tap', () => {
    const html = week(swapped('client'))
    expect(html.match(/Swapped by Asha<\/small>/g)).toHaveLength(2)
    expect(html).toMatch(/Asha swapped (Legs and Chest|Chest and Legs)\./)
    expect(html).toContain('Put back')
    expect(week(swapped('trainer'))).toContain('>From ')
    expect(week(swapped('trainer'))).not.toContain('Put back')
  })
  it('names the workouts, however many days were swapped', () => {
    const last = shiftDay(today, 3), html = week(space({ occurrences: [
      row('Arms', today, { overrideDate: today, swap: { by: 'client', with: 'Chest', from: last } }), row('Legs', later, { overrideDate: later, swap: { by: 'client', with: 'Chest', from: today } }),
      row('Chest', last, { overrideDate: last, originalDate: later, swap: { by: 'client', with: 'Arms', from: today } })] }))
    expect(html.match(/Swapped by Asha<\/small>/g)).toHaveLength(3)
    expect(html).toContain('Asha swapped Arms and Chest.')
    expect(html).not.toContain('two days')
  })
  it('says the date of a day that is not in this week', async () => {
    const said = [], away = shiftDay(today, 8 - (new Date(`${today}T12:00:00Z`).getUTCDay() || 7) + 1)      // Tuesday of next week
    asked.answer = () => ({ relationshipId: 'rel', occurrences: [row('Legs', away), row('Chest', today)] })
    const { toast } = useUI.getState(); vi.stubGlobal('requestAnimationFrame', () => {}); useUI.setState({ toast: text => said.push(text) })
    await sendSwap(swapTo(space(), space().occurrences[0], later, today), today); useUI.setState({ toast })
    expect(said[0]).toMatch(/^Legs is on Tue, \d+ \w+( \d+)?, Chest is on \w{3}\.$/)
  })
  it('has every rest day, and no buttons after the end of coaching', () => {
    expect(week(space()).match(/<li /g).length).toBe(14 - ((new Date(`${today}T12:00:00Z`).getUTCDay() || 7) - 1))
    expect(week(space({ relationship: { id: 'rel', status: 'ended', timeZone: 'UTC' } }))).not.toContain('day-act')
  })
})

it('has its words in every language', async () => {
  const words = [...readFileSync(new URL('./SwapDays.jsx', import.meta.url), 'utf8').matchAll(/\bt\((?:work\.length \? )?'([^']+)'(?: : '([^']+)')?/g)].flatMap(([, a, b]) => (b ? [a, b] : [a]))
  words.push('Your trainer plans this. You can swap days.', 'See exercises', 'Do it today')
  expect(words.length).toBeGreaterThan(18)
  for (const lang of Object.keys(LANGS).filter(lang => lang !== 'en')) {
    const pack = (await import(`../../locales/${lang}.js`)).default
    expect([lang, words.filter(word => !pack[word])]).toEqual([lang, []])
  }
})
