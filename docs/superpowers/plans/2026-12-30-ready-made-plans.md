# Ready-made Workout Plans Implementation Plan

> **For agentic workers:** each task has one builder and afterwards one reviewer. Build test-first (failing test, code, passing test, commit). Your prompt names your task.

**Goal:** A person without a trainer answers three questions, gets one fitting ready-made plan (or picks from all 28), starts it on days that suit them, trains through its weeks, and is told what comes next.

**Architecture:** The 28 plans live in `workout-plans/plans/` and are built into one file. Starting a plan copies it into the person's own data: normal routines + week (so every screen and old app version that knows routines goes on working) plus one new key `program`, which says how the weeks run. Everything about "which week, which workout, how many sets" is worked out from that key and the workout history by one plain JavaScript file, the same in website and app. The person's data is already saved on the server, so the choice is too.

**Tech Stack:** Node 22 API; React 19 + Vite; Expo SDK 58 / React Native. No new packages.

**Spec:** the approved mock-up `mock-up.html` in this folder. Open it, use it, read its script. Follow its words, order and rules. This page wins where it differs. The plans, their shape and what the app can't do yet: `workout-plans/README.md`, `workout-plans/check.mjs`, `workout-plans/research/evidence.md`.

## Global Constraints

- Keep it small ("don't make the application too complex"). Where nothing is said, take the smallest solution that fits the code around it.
- Three questions, one per page, one tap each: how long have you trained, where, how many days. The goal comes from "Your details" when it is known, otherwise "Get stronger and fitter"; it can be changed on the result page. That change does not change the details.
- Works without an account and without internet (the plans are in the app).
- The person's own routines are never deleted or changed by starting, changing, stopping or finishing a ready-made plan. The week they had before comes back when a plan is stopped.
- Finished workouts and weights are always kept.
- A trainer's plan wins while it is active. Then the flow is not offered, and the ready-made plan waits: weeks without its workouts don't count.
- Nobody has to know a starting weight: exercises with weight use the app's own "How many more could you do?" (`autoWeight`).
- Before a plan starts the doctor sentence is shown (mock-up words). No promise of results; the words of the plans stay as they are.
- No points, streaks or scolding. "They" for people.
- App version 8 and older browser pages keep working with the data (they see normal routines and a week); website and app keep working with the data of people who have no `program`. A trainer's workouts behave exactly as before, to the last weight.
- Interface words exist in all 11 languages of each code base. The texts inside the plans (names, tips, phases) and exercise names stay English, as food names do.
- Touch areas at least 44 px, no sideways scrolling of the page at 320 px and 200 % text (a row of filter chips may slide), keyboard and screen reader work, light and dark.

## Shared shapes

```
S.program = null | {
  id: 'beginner-gym-full-body-3', name, days: 3, weeks: 12, minutes: 45,
  start: '2027-01-04',                       // first day it counts; nothing is planned before it
  alternate: null | [['a','b','a'],['b','a','b']], lighter: [5,10], phases: [{ weeks:[1,2], name, say, sets, left }], next: ['…'],
  routines: { a: '<id in S.routines>', b: '…' },
  before: { …S.week as it was }              // kept when changing from one ready-made plan to the next
}
S.planAnswers = null | { level, place, days }        // new|beginner|intermediate|advanced, gym|dumbbells|none, 2-6; fills the questions next time
routine.ex[] of a plan: { id, mode:'reps', sets, reps, repsMin?, restSec, left, sg?, autoWeight?, prog:'double', why? } | time: { mode:'time', sets, sec, most, restSec, prog:'time' } | cardio: { mode:'cardio', min }
  // autoWeight: true only where more weight is harder (isLoaded in set-weight.js), never for body weight or time. build.mjs writes mode, prog and autoWeight into the file, so nobody works them out again.
  // S.week counts days as getDay() does: Sunday is 0. The plans and the screens say 7; startProgram and changeDays turn 7 into 0 and sort Monday first, Sunday last.
```
A copy of the plan is kept in `program`, so a corrected plan on the server never changes a running one. Both keys go through the normal state saving and joining, but merge-states.js joins objects key by key and `week` day by day, which would mix two plans. So `program` and `planAnswers` are each one value, the later one wins, also in displaced.js. When the two sides have different programs, `week` comes whole from the side whose program won, and the routines of the plan that lost go, finished workouts stay. `addGuestWork` takes `program` and `planAnswers` along when it takes the guest's week. DEF gets both keys, at its end. Every place that lists the keys of a state (state.js DEF, store/shape.js, backup, open-account, damaged/displaced on the server) must let them through.

`lib/ready-plans.js` (new; the same file in website and app; pure; no React; English source strings that screens put through `t`; no imports at all, because the server has the same file for its reminder: api/state/ready-plans.js):
```js
LEVELS, PLACES, GOALS, FILTERS                     // values with their words, from the mock-up
rank(plans, answers)                               // best first, the mock-up's `score`
differences(plan, answers)                         // parts of the sentence "Different from your answers: …"
programState(S, iso, today)                        // null | { state:'soon'|'on'|'done', week, of, phase|null, light, done, planned /* this week */, workouts, total }
programRoutineId(S, iso, today)                    // undefined: the program has no say for this day; null: rest; or a routine id
                                                   // today: the person's own date. The server must pass it (its clock can be a day off); effectiveRoutineId(S, iso, today = todayISO()) hands it on
exercisesFor(S, routine, iso, today)               // the routine's exercises with this week's sets and `left`
startProgram(s, plan, { days:[1,3,5], start, ids })   // changes the draft s, like the other update functions
changeDays(s, days), stopProgram(s)
swapsFor(plans, planId, ex, here, known)           // up to 4 entries { id, autoWeight?, why?, level? } for the same muscle and of the same mode as `ex`, from plans of the same place: the own level, then lower ones, then one level higher (those also have `level`); `here`: ids already in that workout; `known`: exercises by id
```
Rules:
- **Is it active?** Only while its parts are sound and at least one of its routines still exists and stands in S.week. One function in ready-plans.js decides that and every other one begins with it, so broken data is the same as no program. Screens ask programState, never S.program itself. Starting a plan while an old `program` is not active takes S.week as `before`, not the old `before`. Whatever replaces the week (Coach, import, deleting routines) thereby ends it, without extra code.
- **Weeks** start on Monday. The week number is 1 + the number of earlier weeks (since `start`) with at least one finished workout of this plan (its routineId, a set done, `d` not before `start`). A week without training doesn't count, so nobody falls behind; no pause button. Weeks after today are shown as if every week from now on is trained; the current week counts there only if it has such a workout or still has a planned day from today on.
- **Days**: S.week holds the training days (week 1's workouts, so old versions show something sensible). With `alternate` the workouts of a day follow the row of the week: the plan's days in S.week, Monday to Sunday, get the row's workouts in order. A day in S.week with a routine that is not the plan's is the person's own: undefined, also after the end. A workout whose routine is gone is a rest day and is not counted as planned. A day the person moved (`S.dayPlan`) wins, as today. Before `start` S.program.before counts.
- **Done**: all weeks counted, or in the last week as many workouts of this plan are finished as it has planned. Then nothing of the plan is planned any more; Home shows "You finished your plan" with `next`, "Do this plan again" and "Answer the questions again" until something is chosen or the plan is stopped. "Do this plan again" starts today, or tomorrow when a workout of this plan was finished today, so that one is not counted twice.
- **Sets**: in a lighter week half the sets, rounded up, at least 1. Otherwise the phase's `sets` are added to exercises with restSec of 180 or more. Cardio stays as it is. `left` (only for mode reps): 4 in a lighter week; otherwise the phase's when it is 3 or more, for all exercises, because the plans' own words say so ("with 3 reps left"); otherwise the exercise's own number.
- **Weights**: `auto-weight.js` leaves 2 reps today. It gets an optional number: the target's `left`, 2 when missing, so a trainer's workouts find exactly the same weights as before. `firstWeight` reads a trainer's target (a list of sets); an own target has `sets` as a number. For it "managed everything" means: that many sets done, each with at least `repsMin` (`reps` without one), even when one rep more is asked today; otherwise a person who climbs from 9 to 10 reps gets less weight (100 kg becomes 97.5). This counts only when today's target has `left`: a trainer's exercise can have an own workout as its last time and must find the old weight. When today asks to leave more than last time, "not less than last time" doesn't hold, so a lighter week gets lighter.
- **Reps and seconds** of exercises with `left`, and of timed ones of the plan: the rules of today don't fit. "double" asks 12, 8, 9, 10 and then 8 for ever, because climbing counts as failing; body weight asks reps + 1 and time asks 5 seconds more for ever, because the target never grows. So nextPrescription has one small branch for them, with low = repsMin or reps, top = reps, worked out from the sets that were done last time:
  - first time: low. All sets reached top: low again if the exercise has weight (`autoWeight` then finds more), else stay at top. Otherwise min(top, max(low, least reps + 1)). Never a deload.
  - time: first `sec`, then min(2 × sec, max(sec, least seconds + 5)).
  - At top without weight the page says "You reached the top. Do it slower, or swap it for a harder one."
  Timed exercises have no `left`: they carry `most: 2 × sec`, and that is how the branch knows them. Everything without `left` or `most` behaves as today.
- **Change/stop**: the plan's routines go away, own ones stay, `before` comes back (days that point to a routine that is gone stay empty). Days in S.dayPlan that point to a plan's routine go with it. "Do it again" and "Change my days" keep the same routines, also swapped exercises.
- **Swap**: changes the exercise in the person's routine for good (keeps sets, reps, rest and the pair; `autoWeight` and `why` come from the new one, because `why` says things like "for each leg"). The same muscle, never one already in that workout.
- **Start**: "Next Monday" (first choice) or "This week" (from today; days already gone are left out). On a Monday "This week" is the first choice.

The plans as data: `node workout-plans/build.mjs` writes one file `{ version, plans }` (version: a whole number; build.mjs raises it by one when the plans differ from those in the file, and otherwise changes nothing) to `frontend/src/lib/ready-plans.json` and `api/state/ready-plans.json` (that folder is already in the server's Dockerfile, a new file beside server.js is not); a test fails when their plans are not what the folder gives. The website loads it only when needed (dynamic import). The server answers `GET /api/ready-plans` for everybody, with an ETag. The app has the same file inside and, when the flow opens and there is internet, takes the server's when its version is higher and every plan is sound (an unknown exercise id drops that plan), and keeps it. So a coach's corrections arrive without a new app. No waiting for it: the list opens at once with what is there.

## Screens (both code bases)

1. **Home without a plan** (no trainer's plan, no routines, no program): the mock-up's card "What will you train?" with "Find my plan", then "See all plans", "I have a trainer", "Train without a plan". Replaces today's card with "Load ready-made plan". People with their own routines see no change on Home.
2. **Questions, result, all plans, plan page, days and start** as in the mock-up. "You need: …" is shown before starting. The place answer "Without weights: At home. You need a bar or rail to pull on".
3. **Home with a plan**: soon / today's workout / rest day / lighter week / finished. It uses today's Home as far as possible: the same card for today's workout, the same week strip; new are the line "Week 3 of 12", the row with the plan's name (opens My plan) and the week bar. A lighter week says so.
4. **My plan**: the plan page with swap, "Change my days", "Choose another plan", "Stop this plan" (asks first).
5. **S.week is not this week.** With a program, these must ask programRoutineId / programState instead of S.week, or they name the wrong workout every second week and plan something before the start and after the end: the week list on the Plan tab (shows this week; a day of the plan opens "Change my days", another day the sheet of today), "Weekly plan: …" in the sheet of a day (website DayOverride, app OwnDay: task 4), and "2 / 3 this week" on Home. The old phone build of the website (lib/mobile.js) stays as it is.
6. **Plan tab** without a trainer: with a program a row to My plan on top; without one a row "Ready-made plans" (also for people who have own routines). Settings: "Load ready-made plan" becomes "Ready-made plans" and opens the flow. The old Push/Pull/Legs starter is no longer offered; the code that the demo and the trainer's "ready-made" source need stays. In both `starter.js` exercise 2330 shows a different move than its name: use 0198.
7. **In the workout**: under the target "Stop when you could do 3 more" (the target's `left`, only when it has one); the question after a set as in a trainer's workout.

## Tasks

| # | Builder | Folder | Does |
|---|---|---|---|
| 1 | Rules, data, server | website repo, branch `ready-logic` | build.mjs + test, `lib/ready-plans.js` with tests (owner of this file), auto-weight, progression, history (`effectiveRoutineId` asks programRoutineId), state keys everywhere on website and server, `GET /api/ready-plans`, the server's own workout reminder (its week, no reminder before the start or after the end), privacy text names "how long you have trained, where and how often" |
| 2 | Website screens | website repo, branch `ready-web` | everything under Screens on the website, `beginWorkout` with exercisesFor/fillFirst |
| 3 | App: choosing | app repo, branch `ready-app-choose` | questions, result, all plans, plan page, days and start; the plan file inside the app and its renewal; Plan tab (row and week list, see Screens 5) and Settings; old starter |
| 4 | App: training | app repo, branch `ready-app-train` | shared files in the app's lib (history, auto-weight, progression, state, merge-states, backup, open-account; reminder.js must also watch `program`), `startWorkout`, Home in all its states, My plan with swap / days / stop, words in the workout |

Task 3 owns the route files and the plan page component `screens/ready-plans/plan-page.jsx` (props: plan, and an optional `mine` part that task 4 fills); task 4 writes `screens/ready-plans/my-plan.jsx` and `home-program.jsx`. Routes: `/plans` (questions), `/plans/match`, `/plans/all`, `/plans/[id]`, `/plans/start?id=`, `/plans/mine`. Agree on more by one short message if needed.
Shared rules files are owned by task 1: take them from the marker (see rules.md) and never change your copy.

## Review Focus

1. Somebody who already has own routines and a week starts a plan, changes to another one, stops: their routines and their old week are back exactly as they were.
2. Two devices: the plan is started on the website, the app (and app version 8) gets it, trains a day offline, comes back: right week, nothing doubled or lost. One device starts plan A, the other plan B while offline.
3. Two weeks of illness, training on another day than planned, a workout at 23:50, a start in the middle of a week, summer time change, Sunday as a training day, the week number across the new year.
4. A trainer's plan arrives in week 3 and ends a month later. A trainer's own workouts find exactly the same weights as before this change (compare with the old file on many random histories).
5. Last workout of the last week; a plan "done" with missed workouts; "Do this plan again" the same day.
6. A lighter week for a 1-set or timed exercise; supersets keep their pairs; an exercise deleted or swapped by the person.
7. Broken data: `program` with missing or odd parts from a backup must never stop the app from opening.
8. The workout reminder on both phone and server: right name on alternating weeks, silent before the start and after the end.

## Corrections

**2026-12-30, supervisor.** Checked against the mock-up, the 28 plans and the real code; the rules above are already changed. What was wrong:
1. Reps and seconds: today's "double", body weight and time rules get stuck (run with the real code). One small branch instead. `most` marks timed exercises.
2. Weights: "managed" for own workouts, only when today's target has `left`; lighter weeks may go down.
3. `left`: the phase's number counts for all exercises when it is 3 or more. Beginner plans have no exercise with 180 seconds rest, so their "3 reps left" would never have shown. The extra rule for level `new` is gone; the plans already keep it.
4. Joining two devices mixed two plans into one week. `program` is one value and takes its week along.
5. `autoWeight` only for exercises with weight; build.mjs writes it.
6. `today` is a parameter; Sunday is 0 in S.week; "Do this plan again" on the day of the last workout; when the current week counts for the days ahead.
7. swapsFor gets the workout's other exercises and only offers the same mode; `why` changes with the exercise.
8. Places that read S.week directly are named (Screens, 5).
9. The server's files are in api/state/, because its Dockerfile copies that folder. ready-plans.js has no imports.

## Decided after the reviews
- **Two devices**: the later plan, days or stop wins without a question and takes its training days along. Own workouts, own days and finished workouts of both sides stay.
- **Start today instead** moves the next planned workout to today. Plans whose workouts take turns always begin with A.
- **Reps** start again at the low number only when the weight went up. A lighter week never asks for more weight than last time, and the weeks after it go on from before it.
- **Deleting a workout** of a running plan leaves its day as a rest day and the others keep their letters; with the last one the plan ends.
- **Swapping** says the level of a harder exercise. Where nothing similar is left the row has no swap sign.
- **Coach** cannot change the days of a running plan; those suggestions are greyed out. Undoing brings back a plan that ended with its last workout.
