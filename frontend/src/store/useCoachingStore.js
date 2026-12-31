import { create } from 'zustand'
import { coachingApi, mutationId, retryableCoachingMutation, sendResults } from '../lib/coaching/api.js'
import { assignedOutbox } from '../lib/coaching/outbox.js'
import { putTap, tapsToSend, withoutTap } from '../lib/coaching/meals.js'
import { activeOwnRelationship } from '../lib/coaching/schedule.js'
import { swapBody, withSwapped } from '../lib/coaching/swap.js'
import { dropDietDrafts, get as stored, isStored, mealTapsOf, parse } from './shelf.js'

const ownCacheKey = userId => `coaching_v1_${userId}`
const browserStorage = () => typeof localStorage === 'undefined' ? null : localStorage

function readOwnCache(userId) {
  if (!userId) return null
  try {
    const kept = JSON.parse(browserStorage()?.getItem(ownCacheKey(userId)) || 'null'), whose = kept?.relationship?.clientId
    if (!whose || whose === userId) return kept
    // Only what belongs to this person is shown.
    writeOwnCache(userId, null)
  } catch { /* the cache is optional */ }
  return null
}

function writeOwnCache(userId, value) {
  if (!userId) return
  try {
    if (value) browserStorage()?.setItem(ownCacheKey(userId), JSON.stringify(value))
    else browserStorage()?.removeItem(ownCacheKey(userId))
  } catch { /* cache is optional */ }
}

// The same tap again would get the same answer.
const REFUSED = [400, 404, 409, 422]
// What the server has agreed to since this page was opened. An answer that was on its way meanwhile does not know it yet.
const agreed = []
const withMark = (relationshipId, { date, mealId, at }, mark) => workspace => {
  if (workspace?.relationship?.id !== relationshipId || !workspace.meals) return workspace
  const { marks } = workspace.meals, same = one => one.date === date && one.mealId === mealId
  if (marks.some(one => same(one) && one.at > at)) return workspace
  return { ...workspace, meals: { ...workspace.meals, marks: [...marks.filter(one => !same(one)), ...(mark ? [mark] : [])] } }
}
const withReminder = (relationshipId, reminder) => workspace => workspace?.relationship?.id === relationshipId && workspace.meals ? { ...workspace, meals: { ...workspace.meals, reminder } } : workspace

async function fetchOwnWorkspace(relationshipId) {
  const from = agreed.length
  const [workspace, sessions] = await Promise.all([
    coachingApi(`/workspace?relationshipId=${encodeURIComponent(relationshipId)}`),
    coachingApi(`/sessions?relationshipId=${encodeURIComponent(relationshipId)}`)
  ])
  const startedSession = sessions?.items?.find(item => item.state === 'started') || null
  return { ...agreed.slice(from).reduce((now, change) => change(now), workspace), startedSession, cachedAt: Date.now() }
}

let unanswered = null     // a swap nobody knows the end of; trying again sends the same request
let refreshTimer = null
let focusListener = null
let ownRefreshTimer = null
let ownFocusListener = null

export const useCoachingStore = create((set, get) => {
  let userGeneration = 0
  const requests = { bootstrap: 0, own: 0, ownView: 0, overview: 0, workspace: 0, save: 0 }
  const begin = kind => ({ kind, id: ++requests[kind], userId: get().userId, generation: userGeneration })
  const current = request => request.userId === get().userId && request.generation === userGeneration && requests[request.kind] === request.id
  // It was for somebody who has left, so it is nobody's error.
  const late = error => { if (error.away) return null; throw error }
  // The page is not this person's any more. It locks by itself; what is on the screen may be being typed.
  const forget = (request, { status }) => { if (status === 401) writeOwnCache(request.userId, null) }
  // Taps the storage had no room for: { userId, mealTaps }, until the server has answered once.
  let unstored = null
  // Other tabs write there too, so it is read again before every change.
  const readTaps = userId => unstored?.userId === userId ? unstored.mealTaps : (userId && parse(stored(mealTapsOf(userId)))) || {}
  const changeTaps = (userId, relationshipId, change) => {
    const all = readTaps(userId), mealTaps = { ...all, [relationshipId]: change(all[relationshipId] || []) }
    if (!mealTaps[relationshipId].length) delete mealTaps[relationshipId]
    unstored = isStored(mealTapsOf(userId), JSON.stringify(mealTaps)) ? null : { userId, mealTaps }
    set({ mealTaps })
  }
  const agree = change => {
    agreed.push(change)
    set(state => ({ ownWorkspace: change(state.ownWorkspace), ownViewedWorkspace: change(state.ownViewedWorkspace) }))
    if (get().ownWorkspace) writeOwnCache(get().userId, get().ownWorkspace)
  }
  let sendingMeals = null
  return ({
  userId: null,
  bootstrap: null,
  ownWorkspace: null,
  ownViewedWorkspace: null,
  trainerOverview: null,
  trainerWorkspace: null,
  trainerList: null,     // what the trainer looks for in the list of clients, and who they opened there: { key, search, filter, opened }
  loading: false,
  saving: false,
  error: null,
  lastLoadedAt: null,
  mealTaps: {},          // meals marked here that the server does not have yet: { relationshipId: taps }
  mealTrouble: null,     // 'offline' or 'waiting': why they are still here. 'refused': one that could not be saved

  bindUser(user) {
    const nextId = user?.id || null
    if (get().userId === nextId) return
    userGeneration += 1
    get().stopRevalidation()
    get().stopOwnRevalidation()
    set({
      userId: nextId,
      bootstrap: null,
      ownWorkspace: readOwnCache(nextId),
      ownViewedWorkspace: null,
      trainerOverview: null,
      trainerWorkspace: null,
      trainerList: null,
      loading: false,
      saving: false,
      error: null,
      lastLoadedAt: null,
      mealTaps: readTaps(nextId),
      mealTrouble: null
    })
    if (nextId) { get().syncAssignedResults().catch(() => {}); get().sendMeals() }
  },

  async syncAssignedResults() {
    const userId = get().userId
    const generation = userGeneration
    if (!userId || !assignedOutbox.pending(userId).length) return []
    const sent = await sendResults(userId)
    if (get().userId === userId && generation === userGeneration) await get().refreshOwnCoaching()
    return sent
  },

  // The client says how a meal went; without a kind it is not marked any more. It counts at once, and goes to the server as soon as that answers.
  tapMeal(relationshipId, { date, mealId, kind, note = '', items = [] }) {
    const { userId, mealTaps, ownWorkspace, ownViewedWorkspace } = get()
    const known = [...(mealTaps[relationshipId] || []), ...[ownWorkspace, ownViewedWorkspace].flatMap(one => one?.relationship?.id === relationshipId && one.meals?.marks || [])]
    // Later than what it changes, also when that was made on a device whose clock is ahead.
    const last = Math.max(0, ...known.filter(one => one.date === date && one.mealId === mealId).map(one => Date.parse(one.at) + 1))
    changeTaps(userId, relationshipId, taps => putTap(taps, { date, mealId, kind, note, items, at: new Date(Math.max(Date.now(), last)).toISOString() }))
    return get().sendMeals()
  },

  async sendMeals() {
    const { userId } = get(), generation = userGeneration, tried = new Set()
    if (!userId || sendingMeals === generation) return
    sendingMeals = generation
    const next = () => Object.entries(readTaps(userId)).flatMap(([relationshipId, taps]) => tapsToSend(taps).map(tap => ({ relationshipId, tap, key: [relationshipId, tap.date, tap.mealId, tap.at].join() }))).find(one => !tried.has(one.key))
    let trouble = null, refused = false, lost = false
    try {
      for (let one; (one = next());) {
        const { relationshipId, tap, key } = one
        tried.add(key)
        try {
          const { mark } = await coachingApi('/meal-marks', { method: 'PUT', owner: userId, body: { relationshipId, ...tap }, signal: AbortSignal.timeout?.(20_000) })
          if (generation !== userGeneration) return
          agree(withMark(relationshipId, tap, mark))
          if (tap.kind && !mark) lost = true              // it was taken away later, on another device
        } catch (error) {
          if (error.away || generation !== userGeneration) return
          if (!REFUSED.includes(error.status)) {
            trouble = error.status || error.name === 'TimeoutError' ? 'waiting' : 'offline'
            // Neither stored nor sent: only what was stored before still waits.
            if (unstored) { unstored = null; lost = true; set({ mealTaps: readTaps(userId) }) }
            if (error.status) continue
            break
          }
          refused = true
        }
        changeTaps(userId, relationshipId, taps => withoutTap(taps, tap))
      }
      if (tried.size) set({ mealTrouble: refused || lost ? 'refused' : trouble })
      else if (get().mealTrouble !== 'refused') set({ mealTrouble: null })       // another tab has sent them
    } finally { if (sendingMeals === generation) sendingMeals = null }
    // What it does not take is not on the page any more either.
    if (refused) await Promise.all([get().ownWorkspace && get().refreshOwnCoaching(), get().ownViewedWorkspace && get().loadOwnWorkspace(get().ownViewedWorkspace.relationship.id)]).catch(() => {})
  },

  async setMealReminder(relationshipId, on) {
    const { userId } = get()
    const { reminder } = await coachingApi('/meal-reminder', { method: 'PUT', owner: userId, body: { relationshipId, on } })
    if (get().userId === userId) agree(withReminder(relationshipId, reminder))
  },

  async loadBootstrap() {
    if (!get().userId) return null
    const request = begin('bootstrap')
    set({ loading: true, error: null })
    try {
      const bootstrap = await coachingApi('/bootstrap')
      if (!current(request)) return null
      set({ bootstrap, loading: false, lastLoadedAt: Date.now() })
      return bootstrap
    } catch (error) {
      if (!current(request)) return late(error)
      if ([401, 403, 404].includes(error.status) && !error.away) get().clearTrainerData()
      set({ loading: false, error })
      throw error
    }
  },

  async loadOwnWorkspace(relationshipId) {
    if (!get().userId) return null
    const request = begin('ownView')
    set({ error: null })
    if (get().ownViewedWorkspace?.relationship?.id !== relationshipId) set({ ownViewedWorkspace: null })
    try {
      const data = await fetchOwnWorkspace(relationshipId)
      if (!current(request)) return null
      // An archived route must survive active-coaching refreshes without becoming
      // the personal app's active assignment or replacing its offline cache.
      if (data.relationship.status === 'active') {
        writeOwnCache(request.userId, data)
        set({ ownWorkspace: data })
      }
      set({ ownViewedWorkspace: data, lastLoadedAt: Date.now(), error: null, mealTaps: readTaps(request.userId) })
      get().sendMeals()
      return data
    } catch (error) {
      if (current(request)) {
        if (error.away) forget(request, error)
        else if ([403, 404].includes(error.status)) set({ ownViewedWorkspace: null })
        set({ error })
      } else return late(error)
      throw error
    }
  },

  async refreshOwnCoaching() {
    if (!get().userId) return null
    const request = begin('own')
    const bootstrapRequest = begin('bootstrap')
    set({ loading: true })
    try {
      const bootstrap = await coachingApi('/bootstrap')
      if (!current(request) || !current(bootstrapRequest)) return null
      const active = activeOwnRelationship(bootstrap)
      if (!active) {
        writeOwnCache(request.userId, null)
        set({ bootstrap, ownWorkspace: null, error: null, loading: false, lastLoadedAt: Date.now() })
        return { bootstrap, workspace: null }
      }
      const workspace = await fetchOwnWorkspace(active.id)
      if (!current(request) || !current(bootstrapRequest)) return null
      writeOwnCache(request.userId, workspace)
      set({ bootstrap, ownWorkspace: workspace, error: null, loading: false, lastLoadedAt: Date.now(), mealTaps: readTaps(request.userId) })
      get().sendMeals()
      return { bootstrap, workspace }
    } catch (error) {
      if (!current(request) || !current(bootstrapRequest)) return late(error)
      if (error.away) forget(request, error)
      else if (error.status === 403 || error.status === 404) {
        requests.ownView += 1
        writeOwnCache(request.userId, null)
        set({ bootstrap: null, ownWorkspace: null, ownViewedWorkspace: null })
      }
      set({ error, loading: false })
      throw error
    }
  },

  async loadTrainerOverview() {
    if (!get().userId) return null
    const request = begin('overview')
    try {
      const trainerOverview = await coachingApi('/overview')
      if (!current(request)) return null
      // The list is complete, so coaching with anybody else has ended.
      dropDietDrafts(request.userId, trainerOverview.items.map(item => item.relationship.id))
      set({ trainerOverview, error: null, lastLoadedAt: Date.now() })
      return trainerOverview
    } catch (error) {
      if (!current(request)) return late(error)
      if (!error.away) get().clearTrainerData()
      set({ error })
      throw error
    }
  },

  async loadTrainerWorkspace(relationshipId) {
    if (!get().userId) return null
    const request = begin('workspace')
    set({ error: null })
    if (get().trainerWorkspace?.relationship?.id !== relationshipId) set({ trainerWorkspace: null })
    try {
      const trainerWorkspace = await coachingApi(`/workspace?relationshipId=${encodeURIComponent(relationshipId)}`)
      if (!current(request)) return null
      set({ trainerWorkspace, error: null, lastLoadedAt: Date.now() })
      return trainerWorkspace
    } catch (error) {
      if (!current(request)) return late(error)
      // A dropped connection keeps the client on screen, and with it whatever is being typed there.
      // So does the end of the session: the page locks when that is saved or given up.
      set([403, 404].includes(error.status) ? { trainerWorkspace: null, error } : { error })
      throw error
    }
  },

  async save(action) {
    const request = begin('save')
    set({ saving: true, error: null })
    try {
      const result = await action()
      if (current(request)) set({ saving: false })
      return result
    } catch (error) {
      if (current(request)) set({ saving: false, error })
      throw error
    }
  },

  // Two days trade their workouts. Nothing changes here before the server has agreed; then the pages show it at once.
  async swapDays(swap) {
    const { userId } = get(), generation = userGeneration, body = swapBody(swap), what = JSON.stringify([userId, body])
    if (unanswered?.what !== what) unanswered = { what, id: mutationId() }
    const again = () => Promise.all([get().ownWorkspace && get().refreshOwnCoaching(), ...['ownViewedWorkspace', 'trainerWorkspace'].map(key => {
      const id = get()[key]?.relationship?.id
      return id && get()[key === 'trainerWorkspace' ? 'loadTrainerWorkspace' : 'loadOwnWorkspace'](id)
    })]).catch(() => {})
    try {
      const saved = await retryableCoachingMutation('/occurrences/swap', { ...body, mutationId: unanswered.id }, { owner: userId })
      unanswered = null
      if (get().userId !== userId || generation !== userGeneration) return saved
      set(state => ({ ownWorkspace: withSwapped(state.ownWorkspace, saved), ownViewedWorkspace: withSwapped(state.ownViewedWorkspace, saved), trainerWorkspace: withSwapped(state.trainerWorkspace, saved) }))
      if (get().ownWorkspace) writeOwnCache(userId, get().ownWorkspace)
      again()
      return saved
    } catch (error) {
      if (error.status && error.status < 500) { unanswered = null; if (!error.away) await again() }
      throw error
    }
  },

  startRevalidation(loader) {
    get().stopRevalidation()
    if (typeof window === 'undefined' || typeof loader !== 'function') return
    const refresh = () => { if (document.visibilityState !== 'hidden') Promise.resolve(loader()).catch(() => {}) }
    refreshTimer = window.setInterval(refresh, 30_000)
    focusListener = refresh
    window.addEventListener('focus', focusListener)
    // An app opened from an iPhone home screen has no reload button; this fires when it comes back.
    document.addEventListener('visibilitychange', focusListener)
  },

  startOwnRevalidation() {
    if (ownRefreshTimer && typeof window !== 'undefined') window.clearInterval(ownRefreshTimer)
    if (ownFocusListener && typeof window !== 'undefined') window.removeEventListener('focus', ownFocusListener)
    if (typeof window === 'undefined' || !get().userId) return
    const refresh = () => { if (document.visibilityState !== 'hidden') get().refreshOwnCoaching().catch(() => {}) }
    ownRefreshTimer = window.setInterval(refresh, 30_000)
    ownFocusListener = refresh
    window.addEventListener('focus', ownFocusListener)
  },

  stopOwnRevalidation() {
    if (ownRefreshTimer && typeof window !== 'undefined') window.clearInterval(ownRefreshTimer)
    if (ownFocusListener && typeof window !== 'undefined') window.removeEventListener('focus', ownFocusListener)
    ownRefreshTimer = null
    ownFocusListener = null
  },

  stopRevalidation() {
    if (refreshTimer && typeof window !== 'undefined') window.clearInterval(refreshTimer)
    if (focusListener && typeof window !== 'undefined') {
      window.removeEventListener('focus', focusListener)
      document.removeEventListener('visibilitychange', focusListener)
    }
    refreshTimer = null
    focusListener = null
  },

  clearTrainerData() {
    requests.overview += 1
    requests.workspace += 1
    requests.bootstrap += 1
    set({ trainerOverview: null, trainerWorkspace: null })
  },
  clearError() { set({ error: null }) }
  })
})
