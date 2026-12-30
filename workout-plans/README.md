# Ready-made workout plans

28 plans for people who train without a trainer. `plans/` has one file for each plan, `research/` has the studies behind them. `node workout-plans/check.mjs` checks every plan and prints the sets for each muscle; run it after each change.

**No certified coach and no doctor has checked these plans.** Machines (AI agents) did the research, the design and the check. Let a coach read them before people use them.

| Name | Level | Place | Days a week | Minutes | Weeks | Good for |
|---|---|---|---|---|---|---|
| [First steps in the gym](plans/new-gym-full-body-2.json) | new | gym | 2 | 40 | 8 | the very first weeks in a gym |
| [Learn the gym, 3 days](plans/new-gym-full-body-3.json) | new | gym | 3 | 35 | 8 | learning machines and first free weights |
| [First dumbbells at home](plans/new-dumbbells-full-body-3.json) | new | dumbbells | 3 | 35 | 8 | first weeks at home with a pair of dumbbells |
| [Strong and steady, 50 and older](plans/new-dumbbells-gentle-3.json) | new | dumbbells | 3 | 35 | 12 | staying strong and steady from about 50 |
| [Start at home](plans/new-none-body-weight-3.json) | new | no equipment | 3 | 30 | 8 | starting without buying anything; needs a rail |
| [Short on time, 2 days](plans/beginner-gym-short-2.json) | beginner | gym | 2 | 30 | 8 | little time, in the gym |
| [Barbell basics, 3 days](plans/beginner-gym-full-body-3.json) | beginner | gym | 3 | 45 | 12 | learning the big barbell lifts |
| [Lose fat, 3 days](plans/beginner-gym-lose-fat-3.json) | beginner | gym | 3 | 60 | 10 | eating less and keeping muscle |
| [Push, pull, legs for beginners](plans/beginner-gym-push-pull-legs-3.json) | beginner | gym | 3 | 50 | 12 | one clear topic a day; full body is the better first choice |
| [Upper and lower for beginners](plans/beginner-gym-upper-lower-4.json) | beginner | gym | 4 | 45 | 12 | four shorter days |
| [Dumbbells at home, 3 days](plans/beginner-dumbbells-full-body-3.json) | beginner | dumbbells | 3 | 45 | 12 | whole body at home, with a bench |
| [25 minutes with dumbbells](plans/beginner-dumbbells-short-3.json) | beginner | dumbbells | 3 | 25 | 8 | little time, at home |
| [At home, no weights](plans/beginner-none-body-weight-3.json) | beginner | no equipment | 3 | 35 | 8 | home or park; needs a rail |
| [Push, pull, legs, 3 days](plans/intermediate-gym-push-pull-legs-3.json) | intermediate | gym | 3 | 75 | 12 | muscle in three longer days |
| [Lose fat, 4 days](plans/intermediate-gym-lose-fat-4.json) | intermediate | gym | 4 | 65 | 10 | eating less and keeping muscle |
| [Push and pull, 4 days](plans/intermediate-gym-push-pull-4.json) | intermediate | gym | 4 | 70 | 12 | muscle, legs on every day |
| [Strength, 4 days](plans/intermediate-gym-strength-4.json) | intermediate | gym | 4 | 70 | 10 | getting stronger in four big lifts |
| [Upper and lower body, 4 days](plans/intermediate-gym-upper-lower-4.json) | intermediate | gym | 4 | 65 | 12 | muscle; the best first choice at this level |
| [Push, pull, legs, upper, lower](plans/intermediate-gym-push-pull-legs-5.json) | intermediate | gym | 5 | 60 | 12 | muscle, likes five days |
| [Push, pull, legs, 6 days](plans/intermediate-gym-push-pull-legs-6.json) | intermediate | gym | 6 | 60 | 10 | muscle, likes to train often |
| [Dumbbells at home, 4 days](plans/intermediate-dumbbells-upper-lower-4.json) | intermediate | dumbbells | 4 | 60 | 12 | muscle at home; bench that tilts |
| [Body weight at home, 4 days](plans/intermediate-none-body-weight-4.json) | intermediate | no equipment | 4 | 50 | 10 | home or park; needs a pull-up bar and a low bar |
| [Heavy strength, 4 days](plans/advanced-gym-strength-4.json) | advanced | gym | 4 | 75 | 12 | strength, one big lift a day |
| [Heavy and light days, 4 days](plans/advanced-gym-upper-lower-4.json) | advanced | gym | 4 | 75 | 12 | strength and muscle in four days |
| [One body part a day, 5 days](plans/advanced-gym-body-parts-5.json) | advanced | gym | 5 | 70 | 12 | muscle, one body part a day |
| [Strength and muscle, 5 days](plans/advanced-gym-strength-muscle-5.json) | advanced | gym | 5 | 70 | 12 | strength and muscle together |
| [Push, pull, legs, 6 hard days](plans/advanced-gym-push-pull-legs-6.json) | advanced | gym | 6 | 70 | 10 | muscle, six days |
| [Body weight, harder moves](plans/advanced-none-body-weight-4.json) | advanced | no equipment | 4 | 70 | 12 | pull-ups and dips; needs both bars and a backpack |

## How a plan is built
- `week` says which workout (`routines`) falls on which day (1 is Monday). `alternate` is the order when two workouts take turns: one row for each week, then from the start again.
- `reps` is the top number, `repsMin` the low one, `left` how many more you could still do. Two exercises with the same `sg` are a pair: one set of each, then the rest of the second one.
- `phases` say what changes in which weeks. Their `sets` are added to the main exercises: those with `restSec` of 180 or more. `lighter` weeks have about half the sets.
- `minutes` is the longest day, counted by one rule for all plans. The rule stands in `check.mjs`.

## How the app uses them
- `node workout-plans/build.mjs` writes all plans into one file, for the website (`frontend/src/lib/ready-plans.json`) and the server (`api/state/ready-plans.json`). Run it after each change and commit both; a test fails when they are old. It raises the version, so the phone app takes the new plans from `GET /api/ready-plans`.
- A plan somebody has started is a copy and never changes. `frontend/src/lib/ready-plans.js` has the rules for its weeks, days and sets. The server has the same file.

## What the app cannot do
- Show balance moves, a normal walk or a plain front plank: the list has none. They are only text in the plans.

## Before you build the page
- "Without equipment" is not true for everybody: all four plans need something to pull on. Show `needs` before the start, and ask "Do you have a rail or a bar?"
- Say once for all plans who asks a doctor first (`research/evidence.md`, part 6), and offer full body before push, pull, legs to beginners.
- Some exercises show another move than their steps say. `check.mjs` lists them and stops a plan that uses one. The pictures in the app should be repaired.
