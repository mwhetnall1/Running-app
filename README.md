# Tuned

A training log and plan builder for running, rowing and other cardio. It is a plain website: no build step and nothing to pay for. Accounts are optional, and are the only part that uses a library.

**Goals:** 5K, 10K, half marathon, marathon, 2k, 5k, 6k and 10k row, on the erg or on the water. For cycling, a weekly riding time and an optional longest ride, tracked beside any plan. Swimming and other activities can be logged and count towards fitness.

## Run it

Download the repository and open `index.html` in a browser. Nothing to install. Your data stays in that browser, so use **Log > More > Back up** now and then.

To use it on a phone, host the folder on any static host (for example GitHub Pages: Settings > Pages > Deploy from a branch). It can then be added to the home screen and works offline.
Published as a Claude artifact, it also syncs to a private database for each signed-in person. On your own site, people can sync with an account instead: see [Accounts](#accounts).

**Training styles:** Balanced (default), Polarised and Threshold. They change which hard sessions you do. Volume growth, long sessions, lighter weeks, taper and health easing are the same in all three.

## Screens

| Screen | Shows |
|---|---|
| Home | Today's session, this week, the plan, the race estimate and every week. Drag a session to another day, or open it and change its date |
| Log | Activities by month, with search. Importing, Strava and backup are under **More** |
| Progress | Fitness trend, training time, effort and race predictions |
| Health | What you can do today, injuries, illness, conditions and history |

## Start later

**Set a goal** asks in how many days you want to start. 0 starts today. With a later start, Home counts down and nothing is planned, or counted as missed, until then. Change it under **Home > Manage plan > Change goal or rebuild**.

## Cycling goal

**Home > Manage plan > Add a cycling goal**, or the link in **Set a goal**. Choose a weekly riding time and, if you like, a longest ride with a date. Every ride logged or imported counts. Home shows this week and Progress shows recent weeks. It never changes a running or rowing plan, and gives no cycling plan, predicted times or power zones.

**Cycling pace**, under Progress, compares the same route ridden hard again and again. Log a time trial of 10 to 40 km with a route name, and tick that it was in light wind, on the same bike and not behind others. The first try is practice, the second is the baseline, and later ones are compared with it. A change needs two tests in a row to be firm. Anything not ticked is listed but not compared.

## Matching activities to the plan

An activity completes a planned session on the same day in the same sport, or in the sport offered instead while you are injured. If it clearly differs, such as a short easy run on an interval day, the app asks when you log it. Imports that differ stay unlinked: open the activity, or the session, to link it. **Unlink** undoes a match. Changing an activity's day or sport drops its link.

## Import workouts

All routes are free. The app shows the steps under **Log > More > Import files**.

| From | File |
|---|---|
| Apple Watch, Apple Fitness | `export.zip` from the iPhone Health app. Read on your device; only workouts, average resting heart rate and age are kept |
| Apple Watch, new workouts | An iPhone Shortcut that opens `#add=...` when a workout ends. See below |
| Strava, regular top-ups | **Log > More > Sync from Strava**: copy your My Activities page and paste it. No heart rate, since that page does not show it |
| Strava, full history | The archive zip Strava emails you, or its `activities.csv` |
| Garmin, Coros, Polar, Suunto and others | TCX or GPX |

Strava has required a paid subscription for any use of its API since June 2026, so automatic syncing is not offered.

Importing again skips workouts already in the log. A website cannot read Apple Health live: Apple only allows that for apps installed from the App Store. **Home > Manage plan > Add to calendar** puts sessions on an iPhone and Apple Watch calendar.

### iPhone Shortcut

Needs the app at its own web address, such as GitHub Pages. Steps are under **Log > More > Apple Watch Shortcut**.

The Shortcut opens `https://<address>/#add=` followed by URL-encoded text, one workout per line:

```
type | start | duration | distance | heart rate
Outdoor Run | 2026-06-03T07:12:00+01:00 | 45:12 | 8.02 km | 148
Running | 2026-06-03T07:12:00+01:00 | 2026-06-03T07:58:00+01:00 | 8.02 km | 148
```

The second form gives the end time in place of the duration. It needs only the actions built into Shortcuts, so it works without iOS 26 or extra apps; distance is read on foot only.

Complete workouts are saved with an Undo. If a unit or detail is missing, the form opens to check first. `#add=test` checks the link without adding anything. The part after `#` stays on the phone and is never sent to the web server.

## Accounts

Optional sign-in with email and password, so the profile, plan, activities and health log are the same on every device. Off until `js/config.js` names a Firebase project. Firebase's free plan needs no payment card.

### Turn them on

1. At [console.firebase.google.com](https://console.firebase.google.com), create a project. Google Analytics is not needed.
2. **Authentication > Get started > Email/Password > Enable**. Leave "Email link" off.
3. **Firestore Database > Create database**. Choose the region nearest your users: it cannot be changed later. Start in **production mode**.
4. **Firestore Database > Rules**: replace everything with the contents of `firestore.rules`, then **Publish**. Without this step nobody can sync.
5. **Project settings > General > Your apps > Web (`</>`)**: register an app, without Hosting. Copy `apiKey`, `authDomain`, `projectId` and `appId` into `js/config.js`, and fill in `region` and `contact` for the privacy notice.

The values in `js/config.js` are public by design. The rules are what protects the data. To turn accounts off again, set `firebase` to `null`.

### How it behaves

| When | What happens |
|---|---|
| First sign-in on a browser with a log | The two are combined. The same workout under two IDs is kept once. A copy from before is kept until sign-out |
| The same record changed on two devices | The app asks which to keep. The whole plan is one record |
| Offline | Everything works, and changes are sent on reconnecting |
| Another device made a change | It arrives within about 30 seconds while the app is on screen |
| Signing out | The log is removed from that browser, after a warning if anything is unsent |
| Deleting the account | Every record is deleted, then the sign-in |

Nothing is sent before the email address is confirmed. Records are encrypted in transit and at rest but not end to end, so whoever owns the Firebase project can read them. If you open this to other people, you are responsible for their health data under privacy law.

## Tests

Needs Node 20 or later; only for changing the code.

```bash
node --test test/*.test.js
```

Accounts are also tested in real browsers against Firebase's local emulators, with nothing sent to Google. Needs Java 21 or later:

```bash
cd test/accounts && npm install && npx playwright install chromium && npm test
```

`npm run build` in that folder rebuilds `lib/firebase.js` from `lib/firebase-entry.mjs`.

## Files

| File | Purpose |
|---|---|
| `js/engine.js` | All training science. `outlook()` is the one source of every prediction and target pace; also zones, load, plan builder. No page access |
| `js/health.js` | Injuries, illness and conditions, and how they ease the plan |
| `js/checks.js` | Whether saved data, backups and entries are well formed and possible |
| `js/importers.js` | Apple Health, Strava export, TCX and GPX |
| `js/store.js` | Saving, and syncing with an account or when hosted as an artifact |
| `js/account.js`, `js/config.js` | Sign-in screens and the link to Firebase; which project to use |
| `firestore.rules` | Who can read and write what in the database |
| `lib/firebase.js` | Firebase's own library, loaded only when accounts are used |
| `js/tour.js` | First-time tour on sample data, and the setup checklist |
| `js/app.js`, `css/app.css` | Interface |

## Where the numbers come from

| Feature | Basis |
|---|---|
| Running fitness and race times | Daniels & Gilbert VDOT equations, tested against published VDOT 50 values |
| Training paces | Easy 62-72% of VDOT, threshold 88%, intervals 97.5%, repetitions at mile pace |
| Marathon prediction | Slowed for low mileage. Standard formulas were at least 10 min too fast for half of recreational runners ([Vickers & Vertosick 2016](https://consensus.app/papers/details/w:fd801e6e-5c9b-4c72-9c2a-a2f6355513ac/?utm_source=claude_desktop)). The size of the correction (10% at 25 km a week, none at 80) is a **rule of thumb** |
| Weekly distance for the marathon | Your six-week average. Until six weeks are logged, the higher of the log and the distance entered with the goal |
| Which results count | Races, time trials and dated best times from the last 120 days; nearly all-out workouts set a minimum, and easy or planned training does not count. A later, slower race shares the estimate with an older, faster one in proportion to recency, and every result fades out over its last 30 days. The weights are a **judgement** |
| Goal check | Uses the same estimate and range as the race estimate, so the two agree |
| Race estimate range | One standard deviation either side of the estimate: running 2% up to 10K and 3% beyond, rowing 1%, from published race-to-race variation. Widening it when the source race is a different distance is a **judgement** |
| Session-length limit | One rule for every planned run, hard ones included, and for the warnings: at most 10% beyond the longest run of the previous 30 days ([Frandsen et al. 2025](https://consensus.app/papers/details/w:2232269e-aa05-4cef-a210-10570472259c/?utm_source=claude_desktop)). That study found no link with week-to-week ratios, so no acute:chronic score is shown. Up to 5 km, 10% is too small a change to schedule, so runs may grow by 0.5 km instead: a **rule of thumb**. Rowing uses 15%, or 5 min on short sessions |
| Long session needed for a goal | 5 km for a 5K, 6 km for a 10K, 14 km for a half, 24 km for a marathon; 40 min for a 2k row, 45 min for a 5k or 6k, 60 min for a 10k. The goal form warns when a plan cannot reach it. **Rule of thumb** |
| Restart after a break | A week or more with nothing logged offers one button that rebuilds from today, at 80% of the earlier weekly amount, 65% after two weeks and 50% after four. **Rule of thumb** |
| What sets targets and estimates | Races, time trials and results you enter. A workout logged at 9 or 10 of 10 sets a minimum, unless it was a planned session. Easy and long sessions never count: until there is a result, targets go by effort |
| Rowing power | Concept2: watts = 2.80 / pace³ |
| Rowing predictions | Paul's law: 5 s/500 m slower per doubling of distance |
| Rowing zones | UT2, UT1, AT, TR and AN as shares of 2k power. **Coaching convention**; club definitions vary |
| Rowing on the water | Time, stroke rate and effort, with no splits or predicted times. Distance pieces become the time they take at 2:00 per 500 m. Results out there never change erg splits. **Judgement** |
| Weekly cycling goal in time, not distance or speed | Wind, hills and drafting change speed for the same effort. **Judgement** |
| Cycling pace on a repeated route | Eight moderately trained men repeating a flat 36 km outdoors, in very light wind (0.8 m/s), varied by 1.4% in time, and by 1.1% on a 1.4 km climb ([Tan et al. 2005](https://pmc.ncbi.nlm.nih.gov/articles/PMC3887331/)). Same route, bike, clothing and time of day follow that study |
| What counts as a real change in cycling pace | Recreational cyclists in a laboratory needed about 4% less time over 10 or 20 km after one practice, and 5 to 7.5% without it ([Borg et al. 2018](https://doi.org/10.1016/j.jsams.2018.01.004)). Only five or six cyclists did each distance. So the first test is practice; the 5% margin allows for weather, and one test past it is only "possibly" until a second agrees. Both are a **judgement**. In simulated riders with no real change, that gave a wrong firm verdict within six tests to under 1% at 1.4% variation, about 6% at 2.2% and 16% at 3% |
| Weekly amount shown beside the cycling goal | World Health Organization: 150-300 min moderate or 75-150 min vigorous activity a week for adults, all sports together; an average of 60 min a day for ages 5 to 17 ([Bull et al. 2020](https://doi.org/10.1136/bjsports-2020-102955)). Shown for reference; the target is the person's own |
| Health benefit of cycling | About 100 min a week went with 10% lower risk of death in seven cohort studies, with most of the gain at the lowest amounts ([Kelly et al. 2014](https://doi.org/10.1186/s12966-014-0132-x)). Observational, so not proof of cause. Not shown in the app |
| Setting and tracking a goal | Goal setting raised physical activity in pooled controlled trials ([McEwan et al. 2015](https://doi.org/10.1080/17437199.2015.1104258)). Monitoring progress helped people reach goals of many kinds: a small to medium effect, smaller after allowing for publication bias ([Harkin et al. 2016](https://doi.org/10.1037/bul0000025)). Neither studied cyclists as such |
| Reminder when a cycling target is a big jump | The WHO advises starting small and building up. We found no study that sets a safe rate of increase for cyclists, and the 10% running rule is not applied. The cut-off, half as much again and at least an hour more, is a **judgement** |
| Why no cycling plan or power zones | They need a power meter. The 20-minute threshold test is repeatable, but should not be swapped for laboratory markers, and evidence is limited, mostly on trained men ([Mackey & Horner 2021](https://doi.org/10.1080/02640414.2021.1955515)) |
| Longer rowing goals | 6k and 10k peak with 2 km and 3 km pieces at race split. Race stroke rates are **coaching convention** |
| Already training a lot | Volume above the usual ceiling is kept, not cut, with longer easy days. A peak you set is approached by the same weekly growth. The long run can reach a quarter of the week. **Judgement** |
| Marathon long runs | Once the longest is reached, the next are 75% and 88% of it, and the last full week is long. **Coaching convention** |
| Your own sessions and zones | Zones you type replace the worked-out ones. An edited session is typed by its hardest part and checked against the length limit |
| Maximum heart rate | 208 - 0.7 x age, unless you enter a measured one |
| Heart-rate zones | Share of heart-rate reserve, or of maximum if resting rate is unknown |
| Weekly check-in | Two or more warning signs, or half the sessions missed, suggest easing by about a fifth. Progress adds easy distance only, up to 10% a week below 30 km and 7% above. The cut-offs are a **judgement** |
| Tune-up races | Two easy days before; two, three or seven after, by distance. **Coaching convention** |
| Strength | One or two short sessions, never before a hard or long day. Reviews found strength training usually improves running economy and time trials ([Blagrove et al. 2018](https://doi.org/10.1007/s40279-017-0835-7)), with a small effect on rowing performance ([Thiele et al. 2020](https://doi.org/10.1080/02640414.2020.1745502)). The exercises are lighter than most of those studied, so expect less |
| How hard you train | Threshold and steady work is moderate; intervals and races are hard; warm-ups and rests are easy. The shares are a **rule of thumb** |
| Training load | Banister TRIMP from average heart rate, otherwise session RPE x minutes; scaled so an hour at threshold is 100 |
| Injury traffic light | Worst pain 0-3 train, 4-5 easy and shorter, 6+ stop; worse next day moves up a level. Follows the pain-monitoring approach in [Silbernagel et al. 2007](https://consensus.app/papers/details/w:4da49c5f-c08e-489d-abe1-d3dd02e57aac/?utm_source=claude_desktop), a small trial in Achilles tendinopathy. Published cut-offs vary, so the exact bands are **convention** |
| Suspected stress fracture | Holds every session in the sports it affects, for the whole plan and the calendar, until a clinician clears it. Then any pain stops it again |
| Illness | The "neck check": **convention** |
| Coming back from injury | Short and easy, then normal easy, then hard. The order follows return-to-running reviews ([George et al. 2024](https://consensus.app/papers/details/w:44bd7be3-06ed-4f61-9c35-9a72f6911c0e/?utm_source=claude_desktop), tibial bone stress, mostly expert opinion). The length of each step, a quarter then half of the time affected, is a **judgement** |
| How fast someone can improve | Gains level off over a block, with a 16-week constant. The shape is well known; the rates and the constant are a **judgement** |
| Training styles | Session menus are **coaching convention**. Sub-threshold pace is 82-86% of VDOT. Running weeks are kept within 2 km of Balanced; 4-day Polarised plans starting from very low mileage can be lighter |
| Weekly growth, lighter fourth week, goal realism, taper size | **Coaching convention** |

This is general guidance, not medical advice. The health log cannot diagnose.
