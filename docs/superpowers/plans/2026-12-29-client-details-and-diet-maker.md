# Client Details and Page-by-Page Diet Implementation Plan

> **For agentic workers:** implement your own task with test-first steps (failing test, code, passing test, commit). Your prompt names your task and your folder.

**Goal:** A person answers seven short pages about themselves once, after joining a trainer or after making a profile, and the trainer makes a diet from those answers page by page.

**Architecture:** Answers live on the server in two tables: a person's own answers, and the answers shared inside one coaching. The rules (steps, wheels, targets, meal suggestions) live in two plain JavaScript files that are the same in the website and in the phone app. Screens only draw them.

**Tech Stack:** Node 22 + better-sqlite3, React 19 + Vite, Expo SDK 58 / React Native.

**Spec:** the two approved mock-ups, `client-details-when-joining.html` and `diet-page-by-page.html` (paths in your prompt). Open them, use them, read their scripts. Follow their words, order, places and rules. This page wins where it differs.

## Global Constraints

- Keep it small. Where nothing is said, take the smallest solution. No new packages.
- Nobody sees a person's own answers until that person presses "Send to {trainer}". The server never tells a trainer that own answers exist.
- 18 and older: a birth year that makes somebody younger than 18 this year is refused by screen and server.
- Every page can be skipped. Every answer can be removed later.
- Never a suggested number when the answers hold diabetes, heart, kidney, preg, eating or med. The trainer then types the doctor's or dietitian's numbers.
- Health not answered or "rather not say": suggestions are shown with the warning "Health is open. Ask {name} before you set targets."
- Foods with a ticked allergy, of another diet kind, or left out never appear in suggestions or in "Add a food". A typed allergy is shown as a warning, because the app cannot check it.
- Height and weight are chosen on scroll wheels that start at a usual value: 160 cm / 60 kg (female), 170 / 70 (male), 165 / 65 (not said). The latest weigh-in is the start for weight if there is one. Nothing is stored until Next or Done.
- App version 7 and older browser pages stay working: a diet still has `name`, `notes`, `meals[{id,name,notes,items[{name,portion,notes}]}]`; all new fields are optional; unknown kinds of messages do not break them.
- People are "they" or their name, never "she" or "he". No "just", no scolding, no medical advice.
- Client words exist in all 11 languages; trainer pages follow what each code base does today.
- Touch areas at least 44 px, no sideways scrolling at 320 px and 200 % text, works with keyboard and screen reader.

## Shared shapes

```js
answers = { goal: 'lose'|'gain'|'fit'|'keep'|null, sex: 'f'|'m'|null, birthYear: 1997|null,
  heightCm: 163|null, weightKg: 60.5|null, units: { height: 'cm'|'ft', weight: 'kg'|'lb' }, activity: 0|1|2|3|null,
  diet: 'veg'|'egg'|'all'|null, allergies: null | [] /* none */ | ['peanut', ...], otherAllergy: '',
  meals: null | ['breakfast','mid','lunch','evening','after','dinner','bed'], health: null | [] /* none of these */ | ['diabetes', ...],
  healthHidden: false /* "I'd rather not say", then health is null */, injury: '' }
```
Allergy ids are those of the food list: milk egg peanut tree-nut fish shellfish gluten soy. Health ids: diabetes heart kidney preg eating med pain.
Limits: heightCm 120–220, weightKg 30–200 in steps of 0.1, otherAllergy and injury 60 characters, birthYear a whole number up to 100 years back. `injury` only with pain, `preg` not with sex 'm'.

```
GET  /api/coaching/details                      -> { details: null | { answers, version, updatedAt } }          own answers, any signed-in person
PUT  /api/coaching/details                      { mutationId, expectedVersion, answers } -> { answers, version, updatedAt }
GET  /api/coaching/client-details?relationshipId -> { details: null | { answers, version, filledBy: 'client'|'trainer'|'both', updatedAt }, askedAt: null | iso }
PUT  /api/coaching/client-details               { mutationId, relationshipId, expectedVersion, answers } -> details     client or trainer, active coaching
POST /api/coaching/client-details/ask           { mutationId, relationshipId } -> { askedAt }                    trainer
GET  /api/coaching/foods                        -> { foods: api/coaching/foods.json }                            trainers
bootstrap.relationships[] and overview.items[] and workspace get detailsFilled: boolean
diet content, all optional: targets { calories, protein, carbs, fat, fibre }, setup { goal, diet, leaveOut[], groups[], useOften[], meals[] },
  meal.time '8:00 AM', meal.slot 'breakfast', item { foodId, count, unit, grams, nutrition { calories, protein, carbs, fat, fibre } }
```
expectedVersion is 0 when there is nothing yet; a wrong one gives 409 VERSION_CONFLICT as elsewhere.

`lib/coaching/details.js` (same file in website and app, no React, English source strings; screens put them through `t`):
```js
STEPS                                  // ['goal','about','body','act','food','meals','health']
GOALS, ACTIVITIES, DIETS, ALLERGIES, MEALS, HEALTH   // [{ id, label, sub? }] in the mock-up's order
blankAnswers()
wheel(kind /* 'height'|'weight' */, unit) // { values: number[], text(value), toStored(value), nearest(stored) -> index }
startValue(kind, answers, lastWeightKg)   // stored unit: cm or kg
problemOf(step, answers, year)            // '' or a sentence
withAnswer(step, answers, patch)          // applies the mock-up's rules: "none" and the others exclude each other, 'm' removes preg ...
without(step, answers)                    // that page's answers removed
answered(step, answers)                   // boolean
summaryOf(step, answers, { t, year, own }) // one line for the check page, '' when not answered; own: "On my feet", else "On their feet"
missingForDiet(answers)                   // ['age','sex','height','weight','daily activity'] that are missing
careOf(answers)                           // labels of the conditions that stop suggested numbers
```
`lib/coaching/diet-maker.js` (same file in both): the arithmetic and meal choice of `diet-page-by-page.html`, unchanged results.
```js
newDiet(answers, previousContent)      // setup state: { goal, set:{}, diet, leaveOut:[], groups:[], useOften:[], allergies:[], meals:[], picks:{} }, plain JSON so it can be a draft
canSuggest(answers)                    // not missing anything, no care condition
recommend(answers, state)              // { rest, use, calories, protein, fat, fibre, carbs }
targetsOf(answers, state)              // { calories, protein, carbs, fat, fibre }
limitsOf(answers, state), changeTarget(answers, state, key, step), resetTarget(state, key), typeTarget(state, key, text)
allowedFood(foods, state, foodId), searchFoods(foods, state, text, { onlyAllowed })
offersFor(foods, answers, state, slot), planOf(foods, answers, state)   // [{ slot, name, time, items, nutrition }]
pickOffer, changeCount, addFood                                       // return a new state
shareOf(state)                         // calories part of each chosen meal
toContent(foods, answers, state, name) // diet content above, old fields filled in too: item.name 'Idli', item.portion '3 idli (114 g)'
fromContent(content)                   // the state again, for changing a diet that was made here; null for a typed diet
```

## Tasks

### Task 1: Server (branch `cd-server`)
Files: `api/coaching/migrations/014_client_details.sql`, `api/coaching/details.js`, `routes.js`, `workspaces.js`, `diets.js`, `api/account.js`, `api/phone-words.js`, `api/push-phones.js`, `api/legal.js`, `api/server.js` for wiring; tests `api/test/coaching-details.test.js`, `api/test/coaching-diet-content.test.js`.
- [ ] Tables `own_details(user_id PK, content_json, version, updated_at)` and `client_details(relationship_id PK, content_json, filled_by, version, asked_at, updated_at)`.
- [ ] Routes above. A client who saves shared answers also updates their own row; a trainer never touches the own row and learns nothing about it.
- [ ] After coaching has ended the trainer gets 404, the client can still read. Another trainer, another client, somebody signed out: 404 or 401 as elsewhere. A repeated mutationId is no second save and no second message, and a replay checks the right again.
- [ ] Messages in all 11 languages of phone-words and for browsers: client sends for the first time -> trainer "Asha filled in their details"; trainer asks -> client "Rahul needs a few details" (at most once in 24 hours; the second ask answers with the old askedAt). No health words in a message. A tap opens the details page.
- [ ] Diet content: keep the old rules, add the optional fields, refuse unknown foodId and wrong numbers, compute `nutrition` on the server from foods.json and grams. Never store health answers in a diet.
- [ ] Deleting an account removes both tables' rows. Privacy policy names the new answers, why, who sees them, how to remove them; its version moves on so people are asked once.
- [ ] Old diets, old requests and every existing test still pass.

### Task 2: Shared rules (branch `cd-logic`)
Files: `frontend/src/lib/coaching/details.js`, `diet-maker.js` with `.test.js` beside each.
- [ ] details.js: tests for each rule of the mock-up, for wheels (cm, feet with inches, kg in 0.5, lb) and that changing the unit back and forth without scrolling never changes the stored value.
- [ ] diet-maker.js: tests compare with numbers taken from the mock-up (run its script); over 300 combinations of diet kind, allergy, left out, sex, goal and meals there is never a forbidden food, never fewer calories than at rest, never an exception; `fromContent(toContent(x))` gives the same day.
- [ ] A goal of 'fit' or 'keep' means "Stay the same" in the diet.
- [ ] Fix the known weakness: more vegetarian meals with much protein (soya, paneer, dal, chickpeas, curd, from the food list), so that veg and veg + egg days are short of protein (< 90 %) in at most 1 of 9 typical cases each. Keep Kerala meals first.

### Task 3: Website, details (branch `cd-web-details`)
- [ ] One flow used in four ways: after joining, after making a profile without a trainer, from Settings "Your details", by the trainer for a client. Routes `/details`, `/coaching/:relationshipId/details`, `/studio/clients/:relationshipId/details`.
- [ ] After joining: own answers exist -> "Share these with Rahul?"; none -> start page with Start and Later. After making a profile without an invitation: "Your profile is ready". Never shown again by itself. Existing people find it in Settings; a client whose `detailsFilled` is false sees the card "Rahul needs a few details" on Home and on the coaching page.
- [ ] In an active coaching with shared answers, Settings opens the shared ones, so there is one truth.
- [ ] Wheel component: scroll, click, arrow keys, Page Up/Down, spoken value, less motion respected.
- [ ] Trainer: "Details" on the client's page with what is missing, warnings, Ask again, Fill them in; "Filled in by" line. Client sees when the trainer filled it in.
- [ ] The coach's intake form starts with the goal from the own answers. Nothing else, and no health answer, goes there.
- [ ] Version conflict: reload and say that somebody else changed it; answers typed so far are not lost.
- [ ] Words in 11 languages. Browser test `e2e/18-client-details.mjs`.

### Task 4: Website, diet (branch `cd-web-diet`)
- [ ] `/studio/clients/:relationshipId/diet` becomes the five pages; draft kept on this device per client as today's diet editor does; "Send to Asha?" with the existing publish call.
- [ ] A typed diet that exists already, copying a diet and templates stay reachable: "Type a diet yourself" opens today's editor. A diet made here opens in the five pages with its choices.
- [ ] Page 1 tiles change the client's shared answers through the details pages of Task 3 (`/studio/clients/:id/details?edit=<step>&back=diet`).
- [ ] The client's diet page shows targets and each meal's calories when there are any, marked as estimates; typed diets look as today.
- [ ] Browser test `e2e/19-diet-maker.mjs`.

### Task 5: App, details (branch `cd-app-details`)
Same as Task 3 with app routes; wheel with a light tick, adjustable for screen readers. Copies the shared files and the translations from the website.

### Task 6: App, diet (branch `cd-app-diet`)
Same as Task 4 in the app.

### Task 7: Check
Two people who wrote none of it: one for server and website, one for the app. Every line of Global Constraints and Review Focus is tried on the running thing.

## Review Focus
- Trainer and client save at the same moment: nobody's answers vanish without a word.
- An invitation is accepted by somebody who has own answers and presses "Not now": the trainer sees "Not filled in yet" and nothing more.
- Allergy or diet kind changes after a diet was sent: the trainer is warned that the sent diet holds a food that no longer fits.
- An empty choice: every meal switched off, everything left out, nothing suggested for a meal.
- App version 7 opens a diet made here and shows names and portions properly.
