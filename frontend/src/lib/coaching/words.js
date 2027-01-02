// Everyday words and dates for the coaching screens, which are English only.
// Stands in for t() where the trainer reads: the studio is English only.
export const english = (text, ...values) => values.reduce((all, value, i) => all.replaceAll(`{${i}}`, value), text)

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const valid = date => !Number.isNaN(date.getTime())
const yearNote = (year, now) => year === now.getFullYear() ? '' : ` ${year}`

// '2026-12-21' -> 'Mon, 21 Dec'. Midday UTC keeps the calendar day fixed in every time zone.
export function niceDay(isoDate, now = new Date()) {
  const date = new Date(`${isoDate}T12:00:00Z`)
  if (!isoDate || !valid(date)) return ''
  return `${DAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}${yearNote(date.getUTCFullYear(), now)}`
}

// An exact moment -> '23 Dec, 3:59 pm', in the given time zone or the viewer's own.
export function niceTime(instant, timeZone, now = new Date()) {
  const date = new Date(instant)
  if (!instant || !valid(date)) return ''
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(date)
  const get = type => parts.find(part => part.type === type)?.value
  return `${get('day')} ${MONTHS[get('month') - 1]}${yearNote(Number(get('year')), now)}, ${get('hour')}:${get('minute')} ${get('dayPeriod').toLowerCase()}`
}

const clock = (timeZone, now) => new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(now)

// Compares clocks, not names: Asia/Calcutta and Asia/Kolkata are the same place.
export function zoneNote(timeZone, now = new Date(), viewerZone = undefined) {
  if (!timeZone || clock(timeZone, now) === clock(viewerZone, now)) return ''
  return ` · ${timeZone.replaceAll('_', ' ')} time`
}

export const followed = value => ({ all: 'Followed all of it', mostly: 'Followed most of it', some: 'Followed some of it', none: 'Followed none of it' })[value] || value
export const feeEvent = type => ({ created: 'Fee added', confirmed: 'Payment confirmed', corrected: 'Payment undone', voided: 'Fee cancelled' })[type] || type

// Why a page could not load. Without a status the request never reached the server.
export const loadProblem = error => !error?.status ? 'Could not connect. Check your internet, then try again.'
  : error.status >= 500 ? 'The server is not answering right now. Try again in a moment.' : error.message
