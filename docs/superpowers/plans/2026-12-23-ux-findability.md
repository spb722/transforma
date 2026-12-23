# UX Findability and Safe Drafts Implementation Plan

> **For agentic workers:** Tasks 1 to 6 run in parallel, one agent per worktree, after Task 0 is committed. Each agent edits only the files its task lists. Steps are test first, then code, then verify, then commit.

**Goal:** People can find every screen from where they land, never lose typed work without a warning, and can read what the app says.

**Architecture:** One shared leave-guard hook on the router covers links, Back buttons and the browser's own Back. Navigation gains two missing doors: Coaching for clients, client list for trainers. The rest is wording, layout and labels in existing screens.

**Tech Stack:** React 19, react-router 7.18 (HashRouter becomes createHashRouter), Zustand, plain CSS, Vitest (node environment, `renderToStaticMarkup`, no jsdom).

**Spec:** the "Findings" table below.

## Findings (the spec)

| # | Seen in the running app | Must become |
|---|---|---|
| 1 | No control on any personal screen leads to `/coaching`; diet, check-in and fees are unreachable after leaving | Coaching tab, plus Diet / Weekly check-in / Fees shortcuts on Home, for clients with an active trainer, with or without a workout plan |
| 2 | Trainers land on a personal page; Studio is a row inside Settings, and Studio has no way back | Trainers opening the app land on `/studio`; Home shows a "Your clients" card; Studio nav has "My workouts" |
| 3 | Editing Sets "3" to "4": sets 2 and 3 lose their weights and 14 sets appear | Count changes one at a time with − and +; existing sets are never changed by adding one |
| 4 | Leaving the weekly plan by a nav link, or diet and check-in by any route, drops typed work silently | Ask first, on every route out including browser Back |
| 5 | A 2-day, 5-exercise plan is 7.1 phone screens and 57 fields; Remove sticks 23px out of its card | Exercises fold to one summary line; a set is one row; nothing overflows at 360px |
| 6 | "Needs attention" holds 5 of 5 clients because a missing check-in counts from Monday | Missing check-in gets its own "Awaiting check-in" filter; urgent clients come first and say why |
| 7 | Check-in has "Mostly" preselected and never says what it measures | Nothing preselected; asks "How much of your plan did you follow?" |
| 8 | "Invite client" with no studio profile leads to a disabled button | "Set up and invite" goes to settings, and saving continues to invitations |
| 9 | Grey text is 2.64:1 dark and 1.77:1 light | At least 4.5:1 in both themes |
| 10 | Set buttons are 20 to 32px wide, unnamed for screen readers | At least 36px wide and 44px high at 360px, 44x44 checkbox, every control named |
| 11 | "On device" shows for signed-in people whose data is on the server | "Synced" when signed in, "On this device" for guests |
| 12 | "adherence", "Audit history", raw ISO dates and timestamps | Everyday words and dates |
| 13 | A person with no plan sees "Build a plan first" as the main action | "Start without a plan" is the main action |
| 14 | "Pay now" stays after paying; the explanation is at the page bottom | A line beside each button says what happens after paying |

## Global Constraints

- No change to the API, database or stored data (constitution IX). Frontend only.
- Coach-assigned plans stay read-only for clients (constitution IV). Started and completed workouts are never altered (V).
- Works at 360x800, 390x844, 768x1024 and 1440x900 with no sideways scroll (II, VII).
- Use existing components and CSS tokens. No new dependencies.
- Personal screens wrap text in `t()`. Task 0 already added every new key to all 11 locale files: use the exact strings listed there. Do not edit `src/locales`. Coaching and Studio screens are plain English today; keep them so.
- Comments explain why, briefly. No arrows or bold in source.
- Never name an unknown state as good: "Synced" must not show while a sync has failed.

## Review Focus

- A person with an ended coaching relationship: past records stay reachable (Settings row), no Coaching tab.
- A trainer who reloads on `#/home`: stays there. Only opening the app with no route goes to Studio.
- Cancelling the leave question by Escape, backdrop or swipe: stays on the page with the draft intact, and the question works a second time.
- Saving, then leaving: no question.
- A background refresh while someone types: the draft survives.

---

### Task 0: Foundation (sequential, first)

**Files:** `src/App.jsx` (router only), `src/lib/leave-guard.js`, `src/sheets.jsx` (`confirmSheet` returns its handle), `src/lib/coaching/words.js` + test, `src/index.css` (label tokens, day strip), `src/locales/*`

**Produces:**
- `useLeaveGuard(dirty: boolean, { title?, message? }?)` from `src/lib/leave-guard.js`. Also warns on tab close.
- From `src/lib/coaching/words.js`: `niceDay(isoDate)` "Mon, 21 Dec" (adds the year when it is not this year); `niceTime(instant, timeZone?)` "23 Dec, 3:59 pm"; `zoneNote(timeZone)` returns `''` when the viewer's clock matches, else `' · Asia/Kolkata time'`; `followed(value)`; `feeEvent(type)`.
- Translation keys: `Coaching`, `Synced`, `On this device`, `From your trainer`, `Diet`, `Weekly check-in`, `Fees`, `Your clients`, `See who needs help today`, `Diet, check-ins, fees and progress`, `Start without a plan`, `Pick exercises as you go`, `Make a weekly plan`, `Set {0}: {1}`, `Set {0}: lower {1}`, `Set {0}: raise {1}`, `Set {0} done`.

### Task 1: Finding your way (findings 1, 2, 11)

**Files:** `src/App.jsx`, `src/components/TabBar.jsx`, `src/components/coaching/CoachingShell.jsx`, `src/views/Home.jsx`, `src/views/Settings.jsx`, `src/components/ui.jsx` (`ScreenHeader` only), `src/views/Plan.jsx` / `Stats.jsx` / `Library.jsx` (header label only), `src/index.css` (`#tabbar` block and new Home classes only), create `src/lib/coaching/doors.js` + test

- [x] Test, then write `landingPath(user)`: `'/studio'` when `user?.capabilities?.trainer`, else `'/home'`.
- [x] Test, then write `coachingDoor(ownWorkspace, bootstrap)`: `{ active, relationshipId, any }`. `active` when `ownWorkspace.relationship.status === 'active'`, or bootstrap has an active relationship. `any` also covers ended ones.
- [x] `/` and unknown routes go to `landingPath(user)`. Signing out returns to `/`, so the next account lands correctly.
- [x] TabBar: a sixth tab `Coaching` to `/coaching` when `active`. Labels in sentence case, no letter spacing; all six fit at 360px in the longest language without overlap.
- [x] Home, when `active`: section "From your trainer" under the workout card with Diet, Weekly check-in, Fees, each a 44px or taller button to `/coaching/:id/diet|check-in|fees`. Shown even without a workout plan.
- [x] Home, for trainers: "Your clients" / "See who needs help today" button to `/studio`, directly under the header.
- [x] CoachingShell: client nav `Personal` becomes `My workouts`; trainer nav gains `My workouts` to `/home`; `Studio settings` reads `Settings` in the nav so four items fit at 360px.
- [x] Settings: `Coaching` row to `/coaching` when `any`.
- [x] Header badge: `Synced` / `On this device`, honest when the last sync failed (`gym_dirty`) or offline: show no badge.

### Task 2: Weekly plan editor (findings 3, 4, 5)

**Files:** `src/components/coaching/WorkoutPlanEditor.jsx`, `src/components/coaching/editor.css`, `src/views/coaching/WorkoutPlans.jsx`, `src/components/coaching/OneTimeWorkout.jsx`, create `src/lib/coaching/plan-edit.js` + test

- [x] Test, then write `resizeSets(sets, count, fallback)`: clamps 1 to 20; growing copies the last set; shrinking drops from the end; surviving sets are the same values. Pin: `[50,55,60]` to 4 gives `[50,55,60,60]`.
- [x] Test, then write `exerciseSummary(exercise, unit)`: "3 sets · 8 reps · 50 kg" when equal, "3 sets · 8 reps · 50–60 kg" when they differ; also time and cardio.
- [x] Sets become − count + (44px, named "Fewer sets of X" / "More sets of X"). No typing.
- [x] Each exercise is a button row (name, summary, `aria-expanded`) that opens its fields. Folded at first; a newly added exercise opens. Applies to `singleDay` too.
- [x] A set is one row at 360px: "Set 1", reps, weight. Column names shown once above; inputs keep their `aria-label`.
- [x] Day Remove button stays inside its card at 360px.
- [x] `useLeaveGuard` for an unsent weekly plan and for an unsaved one-day edit or one-time workout. Remove the page's own `beforeunload`.

### Task 3: Diet and check-in (findings 4, 7, 12)

**Files:** `src/views/coaching/DietPlans.jsx`, `MyDiet.jsx`, `WeeklyCheckIn.jsx`, `src/components/coaching/DietPlanEditor.jsx`, `CheckInResponse.jsx`, `diet.css`, `checkin.css`, create `src/lib/coaching/check-in-form.js` + test

- [x] Test, then write `checkInForm(report)` and `sameForm(a, b)`; a new form has `adherence: ''`.
- [x] Check-in asks "How much of your plan did you follow?" with All of it / Most of it / Some of it / None of it. Saving with none chosen shows "Choose one of these first" beside the choices and sends nothing. Stored values stay `all|mostly|some|none`.
- [x] Guard diet edits, check-in edits and the trainer's reply. Saving clears it. A failed save keeps the text and the guard.
- [x] Every diet field has a visible label (Meal, Food, Portion). Foods and meals can be removed; removing one with text asks first.
- [x] `Publish to client` becomes `Send to {first name}`, matching the plan page.
- [x] Dates through `words.js`.

### Task 4: Trainer overview and inviting (findings 6, 8)

**Files:** `src/views/coaching/TrainerHome.jsx`, `trainer-today.css`, `Invitations.jsx`, `TrainerSettings.jsx`, create `src/lib/coaching/attention.js` + test

- [x] Test, then write `attentionReasons(item)`: ordered plain reasons: missed workouts, workout feedback, check-in to answer, workout left unfinished or without sets, fee overdue. A missing check-in alone returns `[]`.
- [x] Test, then write `sortClients(items)`: clients with reasons first, more reasons first, otherwise the order given. Does not mutate.
- [x] Filters: All clients, Needs attention, Training today, Awaiting check-in. Stat tiles use the same counts.
- [x] Rows show each reason as its own short label. Time zone through `zoneNote`.
- [x] With no studio profile the button reads "Set up and invite" and opens `/studio/settings?next=invite`; the first save then opens `/studio/invitations`. Invitations offers the same button in place of the disabled one.

### Task 5: Working out (findings 10, 13)

**Files:** `src/views/Workout.jsx`, `src/components/ui.jsx` (`Check` only), `src/index.css` (`.stp`, `.setrow`, `.sethead`, `.chk` blocks only)

- [x] `Check` accepts `label` as its accessible name.
- [x] Set controls are named with `Set {0}: {1}`, `Set {0}: lower {1}`, `Set {0}: raise {1}`, `Set {0} done`, where {1} is the column heading.
- [x] At 360px and 390px, buttons are at least 36px wide and 44px high, the checkbox 44x44, and "102.5" is not cut off. With the effort column on, effort moves to its own line in the set.
- [x] Back and Finish in the workout header are 44x44.
- [x] No plan yet: "Start without a plan" (sub-line "Pick exercises as you go") is the primary button, "Make a weekly plan" the secondary. People with a plan see today's order.

### Task 6: Coaching words, progress and fees (findings 12, 14)

**Files:** `src/views/coaching/ClientHome.jsx`, `ClientWorkspace.jsx`, `Progress.jsx`, `Fees.jsx`, `fees.css`, `src/components/coaching/TodayWorkoutCard.jsx`, `SessionReport.jsx`, `WorkoutDetails.jsx`

- [x] Dates, zones, check-in answers and fee history through `words.js`. No raw ISO date or timestamp is visible on these screens.
- [x] Client's own page is titled "Your coaching", not their own name. "Open workspace" becomes "Diet, check-ins and fees".
- [x] Workspace order for clients: today, check-in, diet, fees, schedule, progress, then contact and End coaching.
- [x] Beside each Pay now: "Already paid? Your trainer will mark it paid once they see it."
- [x] `Audit history` becomes `Payment history`; `Personal history summary` says who can see what; `Server sync` becomes `Last updated`.

### Task 7: Bring together (sequential, last)

- [x] Merge, run frontend tests, build, locale check and API tests.
- [x] Repeat every measurement in Findings against the built branch, at all four sizes.
- [x] Update `e2e/*.mjs` for the new wording and run all three scripts.
- [x] Independent whole-branch review, then fix.
