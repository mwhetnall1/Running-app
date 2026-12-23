# Lane One

A training log and plan builder for running, rowing and other cardio. It is a plain website: no build step, no accounts, no dependencies.

**Goals:** 5K, 10K, half marathon, marathon, 2k row, 5k row. Cycling, swimming and other activities can be logged and count towards fitness.

## Run it

Download the repository and open `index.html` in a browser. Nothing to install. Your data stays in that browser, so use **Log > Back up** now and then.

To use it on a phone, host the folder on any static host (for example GitHub Pages: Settings > Pages > Deploy from a branch). It can then be added to the home screen and works offline.
Published as a Claude artifact, it also syncs to a private database for each signed-in person.

## Tests

Needs Node 20 or later; only for changing the code.

```bash
node --test test/*.test.js
```

## Files

| File | Purpose |
|---|---|
| `js/engine.js` | All training science: predictions, zones, load, plan builder. No page access |
| `js/importers.js` | TCX, GPX and Strava `activities.csv` |
| `js/store.js` | Saving, and syncing when hosted as an artifact |
| `js/app.js`, `css/app.css` | Interface |

## Where the numbers come from

| Feature | Basis |
|---|---|
| Running fitness and race times | Daniels & Gilbert VDOT equations, tested against published VDOT 50 values |
| Training paces | Easy 62-72% of VDOT, threshold 88%, intervals 97.5%, repetitions at mile pace |
| Marathon prediction | Slowed for low mileage. Standard formulas were at least 10 min too fast for half of recreational runners ([Vickers & Vertosick 2016](https://consensus.app/papers/details/w:fd801e6e-5c9b-4c72-9c2a-a2f6355513ac/?utm_source=claude_desktop)). The size of the correction (10% at 25 km a week, none at 80) is a **rule of thumb** |
| Long-run limit | At most 10% beyond the longest run of the previous 30 days ([Frandsen et al. 2025](https://consensus.app/papers/details/w:2232269e-aa05-4cef-a210-10570472259c/?utm_source=claude_desktop)). That study found no link with week-to-week ratios, so no acute:chronic score is shown |
| Rowing power | Concept2: watts = 2.80 / pace³ |
| Rowing predictions | Paul's law: 5 s/500 m slower per doubling of distance |
| Rowing zones | UT2, UT1, AT, TR and AN as shares of 2k power. **Coaching convention**; club definitions vary |
| Maximum heart rate | 208 - 0.7 x age, unless you enter a measured one |
| Heart-rate zones | Share of heart-rate reserve, or of maximum if resting rate is unknown |
| Training load | Banister TRIMP from average heart rate, otherwise session RPE x minutes; scaled so an hour at threshold is 100 |
| Weekly growth, lighter fourth week, goal realism, taper size | **Coaching convention** |

This is general guidance, not medical advice.
