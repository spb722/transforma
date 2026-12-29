# Marking Meals and Rest Days Implementation Plan

> **For agentic workers:** Each task has one builder and afterwards one reviewer. Build your own task with test-first steps (failing test, code, passing test, commit). Your prompt names your task.

**Goal:** A client marks every meal of the diet (Ate it / Something else / Skipped), the trainer sees the week including rest days and gets a sign when a meal keeps going wrong, and a diet can have fewer calories on rest days.

**Architecture:** The server keeps one row for each marked meal and tells both sides which days are rest days. The rules (day's meals, plate, week table, rest-day servings) live in two plain JavaScript files that are identical in the website and the phone app. Screens only draw them.

**Tech Stack:** Node 22 + better-sqlite3; React 19 + Vite; Expo SDK 58 / React Native.

**Spec:** the approved mock-up `mock-up.html` (kept outside this repository). Open it, use it, read its script. Follow its words, order, places and rules. This page wins where it differs. Situation "4 Later: a photo" is NOT built.

## Global Constraints

- Keep it small. Where nothing is said, take the smallest solution that fits the code around it. No new packages.
- No photo, no camera button, no AI. The page "What did you eat?" is one list (the plate) filled by search or note, so that a photo can fill the same list one day. No hidden switches or empty fields for it.
- Every client is shown to the trainer with their meals on rest days too, and can be opened.
- Only the client marks meals. Marks can be made or changed for today and yesterday (the client's calendar days, `relationship.timeZone`).
- One tap is enough: "Something else" is saved at once, and what was eaten can be added or left out. Typed text that was not added yet is saved as a note when "Save" is pressed.
- Without internet a tap is kept on the device and sent later; the page says so. The last tap of a meal wins, by the time of the tap.
- Foods come only from our list (`api/coaching/foods.json`). What is not in it becomes a note without calories, and sums say that something is missing. Never a guessed number.
- No points, streaks, red crosses or scolding. People are "they" or their name. No medical advice. Calories are called estimates.
- With the answer "eating" (eating disorder) in the shared details the client sees no calories on Home, the diet page and "What did you eat?" (`showCalories: false`). The trainer still sees them.
- With diabetes, heart, kidney, preg, eating or med (`canSuggest` false) the rest-day switch is not offered. It is also not offered for a typed diet. Never below the calories at rest.
- "Fewer calories on rest days" is off at first. Suggested: 10 % less, rounded to 50.
- App version 8 and older browser pages stay working with the new server; the new app and website stay usable with the old server (`workspace.meals` missing: the new parts are not shown).
- A typed diet (up to 20 meals, own ids, foods without calories) can be marked too: its calories are left out where unknown.
- Client words exist in all 11 languages of each code base; trainer pages stay English as they are today.
- Touch areas at least 44 px, no sideways scrolling of the page at 320 px and 200 % text, keyboard and screen reader work, light and dark.

## Shared shapes

```
workspace.meals (client and trainer) = null when there is neither a diet nor a mark, else {
  showCalories: true,
  reminder: false,                                   // client only
  days: [{ date:'2026-12-29', kind:'workout'|'rest'|null, workout:'Pull Day'|null }],   // today-6 … today+7, so that a phone without internet knows the next days
  marks: [{ date, mealId, kind:'ate'|'other'|'skip', note:'', items:[ { foodId, name, count, unit, grams, calories } | { note } ],
            calories: 390|null, open: false /* something in it has no calories */, planned: { name, time, foods:['Matta rice'], calories: 470|null }, at: iso }],   // today-6 … today
  signs: [{ id:'dinner', type:'missed', name:'Dinner', count:3, skipped:true } | { id:'quiet', type:'quiet', days:3 }]    // trainer only, [] for the client
}
overview.items[].meals = null (no diet) | { marked: 1, planned: 4, kind, signs }           // today
PUT  /api/coaching/meal-marks         { relationshipId, date, mealId, kind: 'ate'|'other'|'skip'|null /* undo */, note, items:[{ foodId, count, unit, grams } | { note }], at: iso } -> { mark: null | mark }
PUT  /api/coaching/meal-reminder      { relationshipId, on } -> { reminder }              client
POST /api/coaching/meal-signs/seen    { relationshipId } -> { signs: [] }                 trainer
GET  /api/coaching/foods              now for every signed-in person
diet content, optional: rest: { cut: 150, targets: { … }, meals: [{ id, items: [ …like the diet's items ] }] }     // meals of rest days; ids are ids of content.meals, a meal that is not in it stays as it is
```
- `kind` of a day: 'workout' when any occurrence of that date was not canceled; otherwise 'rest' when there is a workout plan and the date is not before its first occurrence; otherwise null (normal servings). A swapped day follows by itself.
- `planned` is a copy made when the meal is first marked (with the rest-day servings on a rest day), so a later diet does not rewrite old days.
- Marking: no version number, no mutation receipt. `at` older than the stored tap changes nothing and answers the stored mark. Undo keeps the row without a kind so that an older tap cannot come back. Accepted when `at` lies on `date` or the day after it in the client's time zone, is at most 7 days old. A time ahead of the server's clock counts as the server's time (C1). mealId must be in the diet now or in an earlier revision of this coaching. note up to 200 characters, up to 12 items, item note 60 characters. Items only with 'other'.
- Sign 'missed': the same mealId is 'skip' or 'other' 3 times or more within today-6 … today. Sign 'quiet': at least one meal was ever marked, the diet is older than 3 days, and nothing is marked today and on the 3 days before. "Seen" hides a sign for the trainer on every device; it returns after one more such mark (or, for 'quiet', after a new mark and 3 more quiet days).
- Marks end like check-ins: the trainer cannot read them after coaching ended; deleting the account deletes them (`api/account.js`), and the table references client_relationships ON DELETE CASCADE.
- Reminder: 21:00 in the client's time zone, once a day, only when it is on and a meal of today is not marked: message kind `mealsOpen`, locked-screen text without details ("Some meals of today are not marked yet."), in all languages of phone-words.js, opens the diet page.

`lib/coaching/meals.js` (new, same file in website and app, no React, English source strings which screens put through `t`):
```js
mealsOn(content, kind)                    // the day's meals; with content.rest and kind 'rest' the smaller servings, each meal { …meal, smaller: [{ name, count, before }] }
caloriesOf(meal)                          // number rounded to 10, or null when a food has no calories
markOf(marks, date, mealId)               // the mark or null
soFar(content, day, marks)                // { eaten, planned, open } in kcal; planned null when unknown
nextMeal(content, day, marks)             // first meal without a mark, or null
putTap(taps, tap), withTaps(marks, taps, content, days, foods)   // kept taps (plain JSON, one for each date and meal, newest wins) laid over the server's marks
tapsToSend(taps), withoutTap(taps, sent)  // a tap that was replaced while it was being sent stays
findFoods(foods, text)                    // up to 6 [{ foodId, name, serving, calories }]: names that start with it, names with it, other and Malayalam names
oftenFoods(foods, marks)                  // up to 4, the person's own first, then masala-dosa, malabar-chicken-biryani, kerala-porotta, banana
addFoodTo(plate, foods, foodId), addNoteTo(plate, text), changePlate(plate, index, direction /* half steps */), plateSum(plate) // { calories, open }
textOf(mark)                              // 'Masala dosa ×1½, maggi'
weekOf(meals, content)                    // { columns:[{ id, name, hot }], rows: newest first [{ date, kind, workout, cells:[mark|null] }], asPlanned, marked, different:[{ date, name, mark }] }
otherMarks(content, date, marks)          // marks of that day whose meal is not in the diet any more (C5)
signText(sign)                            // 'Dinner skipped 3 times' | 'Dinner not as planned 3 times' | 'No meals marked for 3 days'
```
`lib/coaching/diet-maker.js` additions (state gets `restCut: 0` and `restPicks: {}`; a kept draft without them still opens):
```js
restLimits(answers, state)                // null when not offered, else { suggested, least: 50, most } in steps of 50, never below the calories at rest
withRestCut(state, cut)                   // 0 switches it off; restPicks are emptied (C8)
restDay(foods, answers, state)            // a state for the rest day: fewer calories (carbs only; protein and fat stay), the SAME foods in smaller servings, first rice, bread and other starchy foods, protein as untouched as possible.
                                          // targetsOf, planOf, checkDay, changeCount, addFood, offersFor work on it as on any state
keepRestDay(state, changed, slot)         // the trainer's own change of that rest-day meal; a later change of the same meal on workout days drops it
weekAverage(answers, state, restDays)     // kcal a day over 7 days
```
`toContent` adds `rest` when the cut is on, `fromContent` reads it.

## Tasks

| # | Task | Repository, folder name | Files |
|---|---|---|---|
| 1 | Server | website, meals-server | migration `015_meal_marks.sql`, `api/coaching/meals.js`, routes, workspaces (get, overview), diets (`rest`), reminder in server.js, phone-words, account deletion, `api/legal.js` (names what is marked; new version date; terms where needed), tests |
| 2 | Rules | website, meals-logic | `frontend/src/lib/coaching/meals.js`, `diet-maker.js`, their tests, thousands of made-up people for the rest day |
| 3 | Website, client | website, meals-web-client | card on Home and client home, `MyDiet.jsx`, page "What did you eat?", note, reminder switch, kept taps, words, `e2e/20-meal-marks.mjs` |
| 4 | Website, trainer | website, meals-web-trainer | `TrainerHome` list with rest day and meals, attention reasons, page "{name}'s meals" with day sheet, Seen / Change the diet / Message, rest days in `DietMaker.jsx` pages 2 and 5, `e2e/21-meals-trainer.mjs` |
| 5 | App, client | app, meals-app-client | the same as 3 in the app: home card, `my-diet`, new page, kept taps (`src/lib/coaching/`), reminder switch, tapped message `mealsOpen`, words, `.maestro/meals.yaml` |
| 6 | App, trainer | app, meals-app-trainer | the same as 4 in the app: `clients`, `client`, new page `clients/[relationshipId]/meals`, attention reasons, diet maker pages 2 and 5 |

Differences from the mock-up: the diet page keeps the parts it has today (targets, notes, "Keep the screen on"); the mock-up's reduced targets page and day page are today's pages 2 and 5 with the new part added, and on page 5 each meal can be opened for both kinds of day; a week with more than 5 meals scrolls inside its own table with the day column standing still; without a workout plan the rest-day switch is shown disabled with "{name} has no workout plan yet, so there are no rest days."; the sentence "Reading this page does not tell your trainer what you ate …" goes.

## Review Focus

1. A tap at 00:10 for yesterday's dinner, and a phone in another time zone than the coaching: the right day is marked.
2. Taps made offline on two devices: the later tap wins on both, nothing comes back after Undo.
3. A diet sent at noon on a day with marks, with other meals or a changed rest day: marks of today stay and the page makes sense.
4. A workout swapped onto a rest day: servings follow on client, trainer and in what is stored.
5. A typed diet with 12 meals and long names at 320 px; a diet without calories.

## Corrections

2026-12-29, supervisor. These win over the text above.

- C1 (1): `at` ahead of the server's clock is set to the server's time instead of refused; a phone with a fast clock would lose every tap. `date` must still be today or yesterday by the rule above, so never tomorrow. The same `at` again is the same tap and answers the stored mark.
- C2 (3, 5): a kept tap goes away when the server took it or refused it for good (400, 404, 409, 422). Then the workspace is loaded again and the page says "This could not be saved." Any other failure keeps it. Kept taps belong to one signed-in person and one coaching, and go where that person's other unsent coaching texts go at sign-out.
- C3 (1, 2): names of eaten foods are the same everywhere: the name in the list without what stands in brackets (`name.replace(/ \(.*?\)/g, '')`). `items[].calories` is kept to 0.1, as in the diet. `mark.calories`, `planned.calories` and sums are rounded to 10. Both sides count alike: 'skip' is 0 and not open; 'ate' is `planned.calories`, open when that is null; 'other' is the sum of its foods, open with a note among the items, and null and open without items.
- C4 (2, 3, 5): items on the plate carry `name` and `calories`, and a kept tap keeps them, so that it can be drawn without the food list. The server ignores both and works them out itself. While the food list is not loaded (no internet), "What did you eat?" says "The food list needs internet. You can write a note." and offers the note. Load the list when the diet page or Home with a diet opens.
- C5 (2, 3, 4, 5, 6): marks of a day whose meal is not in the diet any more (a new diet at noon) are not lost: `soFar` counts them, `otherMarks` gives them, and the client's day and the trainer's day sheet show them after the diet's meals with the name and foods of `planned`, only to read. `weekOf` puts their columns after the diet's meals. For a marked meal `soFar` takes the planned calories from the mark, otherwise from the diet.
- C6 (1): `overview.meals.marked` counts only meals that today's diet has, so never "5 of 4". A 'missed' sign is given only for a meal that is in the diet now. After Undo the next mark makes a new `planned` copy.
- C7 (all): a rest-day meal with `items: []` is not eaten on rest days: `mealsOn` leaves it out, and it does not count as planned or open, also not for the reminder. This is what the trainer gets by removing the last food on page 5.
- C8 (2): `withRestCut` empties `restPicks`; otherwise the servings of a reopened diet would not follow a new number. A cut above `most` (the calories were lowered afterwards) counts as `most`. When `restLimits` is null, `toContent` writes no `rest`; `withLatestAnswers` with a new condition also resets `restCut` and `restPicks`. `rest.meals` holds only meals that are in `content.meals`. `restLimits` is null when `most` would be under 50.
- C9 (2): `meals.days` always has 14 entries and the 7th is the server's today. `weekOf` shows the first 7. `hot` is counted from the marks, so it stays after "Seen".
- C10 (3, 5): the page finds today and yesterday by date, `dateInZone(now, relationship.timeZone)`, never by place in the list: a kept workspace can be from yesterday.
- C11 (1): `showCalories` is false only for the client; a trainer always gets true. After coaching has ended the shared details are gone, then the client's own details decide. With false the client also sees no calories among "Daily targets".
- C12 (1, 3, 5): `mealsOpen` is sent with `{ client: relationshipId }` and has the title of the client's other messages. Website page: `./#/coaching/{id}/diet`. App: `news-way.js`, page 'diet'.
- C13 (4, 6): `meals` that is missing (undefined) means an old server: nothing new is shown, and also no rest-day switch, because an old server drops `rest` silently. `null` means there is no diet yet: "No diet yet".
- C14 (4, 6): when the workout plan has a workout on all 7 weekdays the switch is disabled with "{name}'s workout plan has no rest days." A switch that is on can always be switched off.
- Known and accepted: yesterday's meals that were not marked are shown and stored with today's diet, because only the current diet is sent to the client. A trainer who changes a diet in app version 8 sends it without `rest`.
