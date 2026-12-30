# Advanced plans: what I found and what I built from it

Read on 2026-12-30. The PubMed and PMC web pages did not open for my tools, so I read the studies through Europe PMC, an official open library. "Full text" or "summary" says how much I read.

## What the sources say

**Sets and days**
- For muscle size, 10 or more sets a week for a muscle help. For strength: weights of 80% or more of your best, 2 to 3 sets, 2 or more days a week. Planned changes ("periodization"), the kind of equipment and going to the limit made no steady difference. Most people in these studies were new to training. [1, full text]
- More sets give more, but each extra set gives less, and for strength this levels off sooner. More days help strength; for size the number of days hardly matters. A helping muscle counts as half a set. [2, summary]
- One small study (18 trained men, 8 weeks) saw more growth in two of the measured muscles when each muscle was trained 5 days a week instead of once. [3, summary] So our body-part plan gives most muscles a second turn.
- Advice for people with years of training: 4 to 5 days, 1 to 12 reps, for strength mostly 1 to 6 reps with 3 to 5 minutes of rest. [4, summary]

**Heavy and light days, blocks**
- With the same amount of work, planned changes gave more strength than no changes (35 studies). For trained people, changing within the week or from day to day beat a slow straight line, but only narrowly in the numbers. Muscle size did not differ. [5, summary]

**How close to the limit**
- Strength grew about the same over a wide range of reps left. Muscle grew more when sets stopped closer to the limit. The authors ask for caution. [6, summary] So heavy sets stop with 2 reps left and lighter sets with 1.

**Rest**
- 21 trained men, 8 weeks: 3 minutes of rest gave more strength than 1 minute, and more growth in the front of the thigh. [7, summary]

**Lighter weeks: not proven, but common**
- 246 competing athletes took one about every 5.6 weeks (give or take 2.3) for about 6 days: fewer sets and reps, less weight, same exercises, same days. [8, summary] A group of coaches agreed on fewer sets. [9, full text]
- The one direct test I found (39 people, 9 weeks) stopped training for a whole week in the middle. Muscle grew the same, and leg strength grew a little less. [10, full text] So we never promise that lighter weeks make you grow more, and we keep training in them.

**What gains are honest**
- 21 experienced men, 8 weeks: squat up 12.1% and 11.5%, bench press up 7.7% and 9.7% in the two groups. [11, full text] In 21 other men with 2 years or more: squat up 4.4% and 6.4%, bench press 0.8% and 4.7%. [21, full text] The plans name both.
- 39 people with 3 to 4 years of training on average, 9 weeks of hard leg work: front thigh muscles 7 to 14% thicker (I worked this out from table 1). [10]
- 1,897 competing powerlifters: squat, bench press and deadlift together rose by about 44 kg a year (women) and 55 kg (men). The strongest quarter of the men gained about 37 kg, the weakest 77 kg. The spread is very wide, and these yearly numbers are stretched from daily ones. [12, full text]
- These studies are mostly with men and with 1 to 4 years of training. Somebody with 10 years should expect less.

**Body weight**
- 23 moderately trained men, 4 weeks: harder and harder push-ups raised the best bench press, but muscles did not get clearly thicker. [13, summary] I found nothing as good for legs or for people with many years of training, so the plan says that legs grow more slowly.

## Plans

The checker counted the sets again (`node workout-plans/check.mjs`): main muscle 1, helping muscle a half, normal weeks. Minutes: one rule for all plans, in the same file.

| Plan | Days | Min. | Weeks | Lighter | Push / pull | Chest | Back | Front of legs | Back of legs and hips |
|---|---|---|---|---|---|---|---|---|---|
| advanced-gym-push-pull-legs-6 | 6 | 70 | 10 | 5, 10 | 27 / 29 | 15.5 | 17 | 14 | 18.5 |
| advanced-gym-body-parts-5 | 5 | 70 | 12 | 6, 12 | 26 / 25 | 14.5 | 16 | 14 | 16.5 |
| advanced-gym-upper-lower-4 | 4 | 75 | 12 | 6, 12 | 20 / 20 | 12.5 | 14 | 14 | 18.5 |
| advanced-gym-strength-4 | 4 | 75 | 12 | 6, 12 | 18 / 17 | 11 | 11 | 13 | 18 |
| advanced-gym-strength-muscle-5 | 5 | 70 | 12 | 6, 12 | 26 / 28 | 14 | 16 | 14 | 18.5 |
| advanced-none-body-weight-4 | 4 | 70 | 12 | 6, 12 | 18 / 15 | 10.5 | 16.5 | 18 | 20 |

Structures come from public programs: push/pull/legs twice a week [14], five days [15], heavy and light upper/lower [16], two heavy days and three with more reps [17], one big lift a day [18], and pull-ups, dips, rows and push-ups made harder step by step [19, 20].

## Our own choices (no study gives these)
- The exact weeks of the lighter weeks, one set more in the second half, and the exact exercises.
- Chest-supported rows the day before squats or deadlifts, so the lower back is fresh.
- Heavy and light days use different exercises. The app looks up the last time an exercise was done on any day, so the same exercise with 5 and with 10 reps would confuse its next weight.

## For the app
- **Main exercise:** the shape does not say which exercises get the extra `sets` of a phase. In these six plans it is every exercise with `restSec` of 180 or more.
- **No waves:** `advanced-gym-strength-4` first had three blocks with other reps. The checker made it a plain "double" plan: 3 to 5 reps on the big lifts, 6 to 10 on their relatives. The proof for blocks is thin [1, 5], and heavy and lighter work within the week is still there.
- **Pictures that show another move:** `2330`, `0603`, `0606`, `0227`, `3562` and `0696` were in these plans and are replaced. For the back of the thighs without equipment the list has no good leg curl, so the body weight plan uses bridges.
- **Body weight:** without extra weight the app adds reps for ever. The plan tells people to add weight or take a harder move.

## Sources
Studies: `https://pubmed.ncbi.nlm.nih.gov/NUMBER/`
1. Currier and others, ACSM Position Stand: Resistance Training Prescription, 2026. 41843416
2. Pelland and others, The Resistance Training Dose Response, 2026. 41343037
3. Zaroni and others, High Resistance-Training Frequency Enhances Muscle Thickness, 2019. 31260419
4. ACSM Position Stand: Progression Models in Resistance Training, 2009. 19204579
5. Moesgaard and others, Effects of Periodization on Strength and Muscle Hypertrophy, 2022. 35044672
6. Robinson and others, Proximity to Failure, Strength Gain, and Muscle Hypertrophy, 2024. 38970765
7. Schoenfeld and others, Longer Interset Rest Periods, 2016. 26605807
8. Rogerson and others, Deloading Practices in Strength and Physique Sports, 2024. 38499934
9. Bell and others, Integrating Deloading (Delphi consensus), 2023. 37730925
10. Coleman and others, Gaining more from doing less?, 2024. 38274324
11. Johnsen and van den Tillaar, Effects of training frequency on muscular strength, 2021. 33643706
12. Latella and others, Long-Term Strength Adaptation, 2020. 32865942
13. Kotarsky and others, Progressive Calisthenic Push-up Training, 2018. 29466268
21. Baz-Valle and others, Exercise variation in resistance trained men, 2019. 31881066

Programs:
14. StrengthLog, Push Pull Legs. https://www.strengthlog.com/push-pull-legs/
15. StrengthLog, 5-day workout splits. https://www.strengthlog.com/5-day-workout-split/
16. StrengthLog, PHUL. https://www.strengthlog.com/phul-workout-routine/
17. Layne Norton, PHAT, 2016. https://biolayne.com/articles/training/phat-power-hypertrophy-adaptive-training/
18. GZCLP, as described by Liftosaur. https://www.liftosaur.com/programs/gzclp
19. Bodyweight Fitness community, Recommended Routine (copy). https://redditbwf.github.io/wiki/recommended_routine.html
20. StrengthLog, Calisthenics workout plan. https://www.strengthlog.com/calisthenics-workout-plan/
