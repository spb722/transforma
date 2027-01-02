import { useEffect, useRef, useState } from 'react'
import { createHashRouter, RouterProvider, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { FULL, useStore } from './store/useStore.js'
import { useCoachingStore } from './store/useCoachingStore.js'
import { useUI } from './store/useUI.js'
import { bindUI, Button, OfflineBanner } from './components/ui.jsx'
import { ACCENTS } from './lib/format.js'
import { setLang, t, useLang } from './lib/i18n.js'
import { looksAround, lookAround, setNav, visited } from './lib/nav.js'
import { closeFirst } from './lib/back.js'
import { oneTap } from './lib/one-tap.js'
import { useWakeLock } from './lib/wakelock.js'
import { DEMO } from './lib/demo.js'
import { MOBILE } from './lib/mobile.js'
import { changedSheet, clashSheet, startFlow } from './sheets.jsx'
import { exportFile } from './lib/export-file.js'
import Icon from './components/Icon.jsx'
import TabBar from './components/TabBar.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import Modals from './components/Modals.jsx'
import ClosingBanner from './components/ClosingBanner.jsx'
import Toast from './components/Toast.jsx'
import RestTimer from './components/RestTimer.jsx'
import Welcome, { KeepSafe, signInAgain } from './views/Login.jsx'
import Home from './views/Home.jsx'
import Plan from './views/Plan.jsx'
import PlanDay from './views/PlanDay.jsx'
import ReadyPlans from './views/ReadyPlans.jsx'
import RoutineEdit from './views/RoutineEdit.jsx'
import Workout from './views/Workout.jsx'
import Stats from './views/Stats.jsx'
import History from './views/History.jsx'
import WorkoutEdit from './views/WorkoutEdit.jsx'
import Library from './views/Library.jsx'
import Settings from './views/Settings.jsx'
import Admin from './views/Admin.jsx'
import Coach from './views/Coach.jsx'
import CoachIntake from './views/CoachIntake.jsx'
import CoachProposal from './views/CoachProposal.jsx'
import Join from './views/coaching/Join.jsx'
import TrainerHome from './views/coaching/TrainerHome.jsx'
import ClientHome from './views/coaching/ClientHome.jsx'
import ClientWorkspace from './views/coaching/ClientWorkspace.jsx'
import TrainerSettings from './views/coaching/TrainerSettings.jsx'
import Invitations from './views/coaching/Invitations.jsx'
import WorkoutPlans from './views/coaching/WorkoutPlans.jsx'
import DietPlans from './views/coaching/DietPlans.jsx'
import ClientMeals from './views/coaching/ClientMeals.jsx'
import MyDiet from './views/coaching/MyDiet.jsx'
import WhatDidYouEat from './views/coaching/WhatDidYouEat.jsx'
import WeeklyCheckIn from './views/coaching/WeeklyCheckIn.jsx'
import Progress from './views/coaching/Progress.jsx'
import Fees from './views/coaching/Fees.jsx'
import Details from './views/coaching/Details.jsx'
import './components/coaching/coaching.css'
import './components/coaching/editor.css'
import './components/coaching/diet.css'
import './components/coaching/checkin.css'
import './components/coaching/fees.css'
import './views/coaching/details.css'
import { hasActiveCoachPlan } from './lib/coaching/schedule.js'
import { landingPath } from './lib/coaching/doors.js'
import { mustAgree } from './lib/account.js'
import { agreeSheet } from './components/Agreement.jsx'
import DeleteAccount from './views/DeleteAccount.jsx'

bindUI(useUI)   // lets the shared controls open sheets without importing the store at module scope

function applyPrefs(theme, accent) {
  const de = document.documentElement
  de.dataset.theme = theme === 'light' ? 'light' : 'dark'
  de.dataset.accent = ACCENTS[accent] ? accent : 'lime'
  // the page colours (--bg) of index.css
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.content = de.dataset.theme === 'light' ? '#f1f1ee' : '#131413'
}

// Why what is here is not saved everywhere, and what the person can do about it.
const ENDED = 'You are signed out, and this browser has no storage space left, so your latest changes are only on this page. Keep it open, export a backup, then sign in again.'
const OUTDATED = 'This page is out of date and cannot save to your profile any more. What you log is kept on this device. Finish what you are typing, then reload.'
const REFUSED = {
  TOO_LARGE: 'Your profile has become too big to save, so your latest changes are only on this device. Export a backup, then delete something you no longer need.',
  INVALID: 'The server did not accept your data, so your latest changes are only on this device. Export a backup and tell the person who runs this app.',
  DISK_FULL: 'The server has no storage space left, so your latest changes are only on this device. Tell the person who runs this app.'
}

function SavingBanner() {
  const { full, refused, ended, outdated } = useStore()
  if (!full && !refused && !ended && !outdated) return null
  // What is only in this page would be gone after a reload, so that is not offered then.
  const only = full || ended
  return <div className="inline-banner banner-neutral" role="alert"><Icon name="warning" />
    <span className="inline-banner-m">{t(ended ? ENDED : full ? FULL : outdated ? OUTDATED : REFUSED[refused])}
      {(only || outdated) && <span className="inline-banner-b">
        {only ? <Button size="sm" variant="secondary" onClick={() => exportFile(useStore.getState().backup())}>{t('Export backup')}</Button>
          : <Button size="sm" variant="secondary" onClick={() => location.reload()}>{t('Reload transforma')}</Button>}
        {ended && <Button size="sm" variant="primary" onClick={signInAgain}>{t('Sign in with passkey')}</Button>}
      </span>}
    </span>
  </div>
}

function Shell() {
  const navigate = useNavigate()
  const loc = useLocation()
  const { S, user, ready, clash, asking, keepsCopies, config } = useStore()
  const coachingUserId = useCoachingStore(s => s.userId)
  const ownWorkspace = useCoachingStore(s => s.ownWorkspace)
  const coachPlanActive = hasActiveCoachPlan(ownWorkspace)
  const bindCoachingUser = useCoachingStore(s => s.bindUser)
  const refreshOwnCoaching = useCoachingStore(s => s.refreshOwnCoaching)
  const startOwnRevalidation = useCoachingStore(s => s.startOwnRevalidation)
  const stopOwnRevalidation = useCoachingStore(s => s.stopOwnRevalidation)
  const isGuest = useStore(s => s.isGuest())
  const langV = useLang()   // re-renders the whole shell when the language (pack) changes
  // FR-028: a clear, app-wide offline indicator. The service worker already keeps
  // previously loaded screens usable offline; this only makes that state visible.
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  useEffect(() => {
    const goOnline = () => {
      setOnline(true)
      const userId = useStore.getState().user?.id
      useCoachingStore.getState().sendMeals()
      useCoachingStore.getState().syncAssignedResults().then(async () => {
        if (!userId || useStore.getState().user?.id !== userId) return
        // Refresh local History from the receipt after uploading offline changes.
        await useStore.getState().sync()
      }).catch(() => {})
    }
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => { window.removeEventListener('online', goOnline); window.removeEventListener('offline', goOffline) }
  }, [])
  useEffect(() => { setNav(navigate) }, [navigate])
  useEffect(() => { bindCoachingUser(user) }, [bindCoachingUser, user])
  useEffect(() => {
    if (!user) { stopOwnRevalidation(); return }
    refreshOwnCoaching().catch(() => {})
    startOwnRevalidation()
    return stopOwnRevalidation
  }, [user?.id, refreshOwnCoaching, startOwnRevalidation, stopOwnRevalidation])
  // Nothing that was open for one person stays open for the next: neither sheets, nor forms, nor timers.
  const last = useRef({ id: null, times: 0 })
  if (last.current.id !== (user?.id || null)) last.current = { id: user?.id || null, times: last.current.times + (last.current.id ? 1 : 0) }
  const { times } = last.current
  useEffect(() => { if (times) { const ui = useUI.getState(); ui.closeAll(); ui.stopRest(); ui.stopWork(); lookAround(false) } }, [times])
  useEffect(() => { if (clash) return clashSheet(clash).close }, [clash])
  useEffect(() => { if (asking) return changedSheet(asking, keepsCopies).close }, [asking, keepsCopies])
  useEffect(() => { applyPrefs(S.theme, S.accent) }, [S.theme, S.accent])
  useEffect(() => { setLang(S.lang || 'en') }, [S.lang])
  useEffect(() => { document.documentElement.lang = S.lang || 'en' }, [langV, S.lang])
  // every tab/route change starts at the top of the page
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  useEffect(() => { visited(loc.pathname) }, [loc])
  // bound to the workout, not to the route — checking Stats mid-session keeps the screen on
  useWakeLock(!!S.active && S.keepAwake !== false)

  const authed = user || isGuest
  const joinRoute = loc.pathname.startsWith('/join/')
  const looking = /^\/plans(\/|$)/.test(loc.pathname) && looksAround()      // the questions and the plans, before there is anybody
  const adminRoute = loc.pathname === '/admin' && !DEMO && !MOBILE   // has its own sign-in
  const deleteRoute = /^\/delete-account(\/done)?$/.test(loc.pathname) && !DEMO && !MOBILE   // the same
  // Asked once, on whatever page they are, but not in the middle of a workout.
  const terms = !MOBILE && !adminRoute && !deleteRoute && mustAgree(config, user, S) ? config.terms : null
  useEffect(() => { if (terms) return agreeSheet(terms).close }, [terms, user?.id])
  const coachingRoute = /^\/(studio|coaching|details)(\/|$)/.test(loc.pathname)
  // Child requests need the account binding established by this shell's effect.
  const coachingBindingPending = user && coachingRoute && coachingUserId !== user.id
  if (!ready && !authed) return (
    <div id="app">
      <svg viewBox="0 0 256 256" width="52" height="52" fill="var(--label-3)" style={{ display: 'block', margin: '44vh auto 0' }} aria-hidden="true">
        <path d="M104 104H52V56h152v48h-52v128h-48z" /><rect x="20" y="24" width="52" height="112" rx="11" /><rect x="184" y="24" width="52" height="112" rx="11" />
      </svg>
    </div>
  )

  return (
    <>
      {/* keyed on the route: a view that throws is contained, and switching tabs
          re-mounts the boundary, so the tab bar is always a way out */}
      <div id="app" className="vfade" key={loc.pathname + ' ' + times}>
        {!online && <OfflineBanner message="You're offline — showing what's already on this device. Actions that need the network will fail until you're back online." />}
        <SavingBanner />
        <ClosingBanner />
        <ErrorBoundary>
          {!authed && !joinRoute && !adminRoute && !deleteRoute && !looking ? <Welcome /> : coachingBindingPending ? (
            <div role="status" aria-live="polite" style={{ padding: 24 }}>Loading coaching workspace…</div>
          ) : (
            <Routes>
              <Route path="/join/:token" element={<Join />} />
              <Route path="/home" element={<Home />} />
              <Route path="/plan" element={<Plan />} />
              <Route path="/plan/r/:id" element={coachPlanActive ? <Navigate to="/plan" replace /> : <RoutineEdit />} />
              <Route path="/plan/day/:iso" element={coachPlanActive ? <Navigate to="/plan" replace /> : <PlanDay />} />
              <Route path="/plans/safe" element={<KeepSafe />} />
              <Route path="/plans/:id?" element={<ReadyPlans />} />
              <Route path="/workout" element={<Workout />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/history" element={<History />} />
              <Route path="/history/new" element={<WorkoutEdit />} />
              <Route path="/history/edit/:id" element={<WorkoutEdit />} />
              <Route path="/library" element={<Library />} />
              <Route path="/settings" element={<Settings />} />
              {/* The Coach screens gate themselves on the instance config; the routes exist
                  unconditionally so a deep link from a notification lands somewhere sane
                  rather than on the catch-all. */}
              <Route path="/coach" element={coachPlanActive ? <Navigate to="/plan" replace /> : <Coach />} />
              <Route path="/coach/intake" element={coachPlanActive ? <Navigate to="/plan" replace /> : <CoachIntake />} />
              <Route path="/coach/proposal" element={coachPlanActive ? <Navigate to="/plan" replace /> : <CoachProposal />} />
              {/* Asks for its own sign-in; demo and mobile builds have no server to administer. */}
              <Route path="/delete-account/*" element={deleteRoute ? <DeleteAccount /> : <Navigate to="/home" replace />} />
              <Route path="/admin" element={DEMO || MOBILE ? <Navigate to="/home" replace /> : <Admin />} />
              <Route path="/studio" element={user?.capabilities?.trainer ? <TrainerHome /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId" element={user?.capabilities?.trainer ? <ClientWorkspace mode="trainer" /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId/workout" element={user?.capabilities?.trainer ? <WorkoutPlans /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId/diet" element={user?.capabilities?.trainer ? <DietPlans /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId/meals" element={user?.capabilities?.trainer ? <ClientMeals /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId/check-in" element={user?.capabilities?.trainer ? <WeeklyCheckIn mode="trainer" /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId/progress" element={user?.capabilities?.trainer ? <Progress mode="trainer" /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId/fees" element={user?.capabilities?.trainer ? <Fees mode="trainer" /> : <Navigate to="/home" replace />} />
              <Route path="/studio/clients/:relationshipId/details" element={user?.capabilities?.trainer ? <Details mode="trainer" /> : <Navigate to="/home" replace />} />
              <Route path="/studio/invitations" element={user?.capabilities?.trainer ? <Invitations /> : <Navigate to="/home" replace />} />
              <Route path="/studio/settings" element={user?.capabilities?.trainer ? <TrainerSettings /> : <Navigate to="/home" replace />} />
              <Route path="/coaching" element={user ? <ClientHome /> : <Navigate to="/home" replace />} />
              <Route path="/coaching/:relationshipId" element={user ? <ClientWorkspace mode="client" /> : <Navigate to="/home" replace />} />
              <Route path="/coaching/:relationshipId/diet" element={user ? <MyDiet /> : <Navigate to="/home" replace />} />
              <Route path="/coaching/:relationshipId/diet/:date/:mealId" element={user ? <WhatDidYouEat /> : <Navigate to="/home" replace />} />
              <Route path="/coaching/:relationshipId/check-in" element={user ? <WeeklyCheckIn mode="client" /> : <Navigate to="/home" replace />} />
              <Route path="/coaching/:relationshipId/progress" element={user ? <Progress mode="client" /> : <Navigate to="/home" replace />} />
              <Route path="/coaching/:relationshipId/fees" element={user ? <Fees mode="client" /> : <Navigate to="/home" replace />} />
              <Route path="/coaching/:relationshipId/details" element={user ? <Details mode="client" /> : <Navigate to="/home" replace />} />
              <Route path="/details" element={user ? <Details mode="own" /> : <Navigate to="/home" replace />} />
              {/* Opening the app names no screen, so trainers get their client list. */}
              <Route path="*" element={<Navigate to={landingPath(user, !!S.active)} replace />} />
            </Routes>
          )}
        </ErrorBoundary>
      </div>
      <TabBar onStart={startFlow} />
      <RestTimer />
      <Modals />
      <Toast />
    </>
  )
}

// A data router, because only those can hold a navigation back (see lib/leave-guard.js).
const router = closeFirst(() => createHashRouter([{ path: '*', element: <Shell /> }]))
router.subscribe(oneTap)     // another page is coming up

export default function App() {
  const boot = useStore(s => s.boot)
  useEffect(() => { boot() }, [boot])
  return <RouterProvider router={router} />
}
