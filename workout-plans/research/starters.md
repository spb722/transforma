# Plans for new people and beginners: what we found

"Read by API" means: PubMed's page turns programs away, so the summary was read through PubMed's own public interface. All other addresses were opened.

## What the sources say

- **Days:** strength work for all big muscles on 2 or more days a week [1]. The 2009 ACSM paper gives 2 to 3 days for people new to lifting [2]; the 2026 one says 2 or more sessions a week help strength [3].
- **Full body or split:** makes no difference when the weekly sets are the same: 14 studies, 392 people [4]. In 50 untrained women, 2 full body days and 4 upper/lower days gave the same results [5].
- **Sets:** 2 to 3 for each exercise help strength; 10 or more a week help muscle size; going until nothing is left is not needed, 2 to 3 reps left is enough [3].
- **Reps:** 8 to 12 for new people, then 2 to 10% more weight when 1 to 2 extra reps are possible [2]. Heavier sets are better for strength, not for size [6].
- **Machines or free weights:** no difference in muscle or overall strength; you get best at what you practise (13 studies) [7].
- **Rest:** more than 60 seconds helps size a little, more than 90 adds nothing clear [8]. Barbell programs give 2 to 3 minutes for heavy sets of 5 [9, 10].
- **Push-ups** fitted to a person's strength worked the chest like a light bench press over 8 weeks [11]. Weak proof: 18 men. The paper calls them "untrained" in one place and says "at least 1 year" of training in another.

## Honest results

- **First weeks:** strength rises mostly because nerves drive the muscles better, not because of new muscle [12].
- **12 weeks, untrained women, 3 sets, 2 full body or 4 split days:** 26 to 30% more on bench press, pulldown and leg press, and 1.7 to 1.9% more muscle (about 0.9 kg) [5].
- **Men:** 1.5 kg more muscle on average over 111 studies of different lengths [13]. A small study of untrained men found 1.0 to 1.5 kg lean weight in 8 weeks [14].
- **Women and men** gain about the same share of muscle; women gain a bigger share of upper body strength [15].
- **People differ very much:** after 12 weeks of arm training (585 people) size changed from -2 to +59% [16]. So the plans say "on average" and "some less, some more".
- **Fat:** strength training alone took off about 0.55 kg more fat than doing nothing [17]. Programs with food and exercise took off 5 to 6 kg more weight than exercise alone [18].

## The plans

| Plan | Days | Minutes | Weeks | Push / pull / front of legs / hips and back of legs, sets a week |
|---|---|---|---|---|
| new-gym-full-body-2 | 2 | 40 | 8 | 8 / 8 / 4 / 4 |
| new-gym-full-body-3 | 3 | 35 | 8 | 9 / 9 / 6 / 6 |
| new-none-body-weight-3 | 3 | 30 | 8 | 6 / 6 / 6 / 6 |
| new-dumbbells-full-body-3 | 3 | 35 | 8 | 9 / 9 / 6 / 6 |
| beginner-gym-full-body-3 | 3 | 45 | 12 | 9 / 9 / 9 / 7.5 |
| beginner-gym-push-pull-legs-3 | 3 | 50 | 12 | 10 / 10 / 7 / 6 |
| beginner-gym-upper-lower-4 | 4 | 45 | 12 | 10 / 10 / 9 / 8 |
| beginner-dumbbells-full-body-3 | 3 | 45 | 12 | 9 / 9 / 9 / 9 |

Arm, side and rear shoulder, calf and middle exercises come on top. For A/B plans it is the average of two weeks.

**Minutes:** 4 seconds for a rep (our guess), twice that when each side works alone, plus the rest after every set, plus 5 minutes of warm-up (8 with a barbell in a beginner plan). The longest day, rounded up to 5.

**Our own choices, not from a study:** 8 and 12 weeks; no planned lighter week, because the plans start easy and the app lowers the weight after 3 bad workouts; sets of 5 for squat, bench press and deadlift, as in the known programs [9, 10], although [2] says 8 to 12.

## Changes to today's ready-made plan (starter.js)

- Same three days, same main lifts. Its days had 17 to 20 sets; ours have 16, plus 2 easy ones for the middle on push day.
- `0251` chest dip is out: too hard for many beginners. `2330` is out: see below.
- New: rear shoulders, a row that spares the lower back.
- Each muscle still gets only one day a week. The plan says so. StrengthLog also sends beginners to full body or upper/lower first [19]. **Offer full body first.**

## Watch out in the app

- Pictures that do not fit the name: `2330` "lat pulldown" shows a standing move with two cables; `0603` "shoulder press" shows a squat with a bar fixed to the floor. We use `0198` and `0587`.
- The list has no plain front plank (only `2135` with a plate on the back), and `0463` from the rules does not exist. So these plans have no timed exercise.
- The automatic weight always aims at 2 reps left (`SPARE` in auto-weight.js). New people should keep 3 or more, so it would choose a little too heavy for them.
- For moves without weight the app adds a rep every time, without end. The plan text says when to choose a harder version.

## Sources

1. WHO, physical activity recommendations. https://www.who.int/initiatives/behealthy/physical-activity
2. ACSM, Progression models in resistance training, 2009. https://pubmed.ncbi.nlm.nih.gov/19204579/ (read by API)
3. Currier et al., ACSM position stand, 2026. https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/
4. Ramos-Campo et al., Split versus full-body, 2024. https://pubmed.ncbi.nlm.nih.gov/38595233/ (read by API)
5. Split-body versus full-body in untrained women, 2022. https://pmc.ncbi.nlm.nih.gov/articles/PMC9107721/
6. Lopez et al., Load effects, 2021. https://pmc.ncbi.nlm.nih.gov/articles/PMC8126497/
7. Haugen et al., Free weights and machines, 2023. https://pmc.ncbi.nlm.nih.gov/articles/PMC10426227/
8. Singer et al., Give it a rest, 2024. https://pmc.ncbi.nlm.nih.gov/articles/PMC11349676/
9. The Fitness Wiki, Basic Beginner Routine. https://thefitness.wiki/routines/r-fitness-basic-beginner-routine/
10. StrongLifts, 5×5 workout program. https://stronglifts.com/stronglifts-5x5/workout-program/
11. Kikuchi and Nakazato, Bench press and push-up, 2017. https://pmc.ncbi.nlm.nih.gov/articles/PMC5812864/
12. Del Vecchio et al., Muscle force after 4 weeks, 2019. https://pmc.ncbi.nlm.nih.gov/articles/PMC6441907/
13. Benito et al., Whole-body muscle growth in men, 2020. https://pmc.ncbi.nlm.nih.gov/articles/PMC7068252/
14. Franco et al., Untrained men, 2021. https://pubmed.ncbi.nlm.nih.gov/31009427/ (read by API)
15. Roberts et al., Sex differences, 2020. https://pubmed.ncbi.nlm.nih.gov/32218059/ (read by API)
16. Hubal et al., Variability in gains, 2005. https://pubmed.ncbi.nlm.nih.gov/15947721/ (read by API)
17. Wewege et al., Training and body fat, 2022. https://pubmed.ncbi.nlm.nih.gov/34536199/ (read by API)
18. Johns et al., Diet, exercise or both, 2014. https://pmc.ncbi.nlm.nih.gov/articles/PMC4180002/
19. StrengthLog, Push pull legs split. https://www.strengthlog.com/push-pull-legs/

The two home plans also follow the order of StrengthLog's dumbbell program (https://www.strengthlog.com/beginner-dumbbell-program/) and an open textbook of the City University of New York (https://pressbooks.cuny.edu/homefitness/chapter/four-week-bodyweight-workout-plan/).
