# Season Progress Charts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add per-metric cumulative line charts to the Shamvelo year leaderboard so the group can see how each athlete's season progressed and when the lead changed hands.

**Architecture:** A new server-side builder (`leaderboard/chart.ts`) derives chart series exclusively from the year container's existing weekly summaries; `getYearView` embeds them as escaped JSON in `year.handlebars`; icon buttons open a shared Bootstrap modal that `static/js/charts.js` renders with Chart.js (jsdelivr, pinned version, loaded only on the year page).

**Tech Stack:** TypeScript (ESM) on Express 5 + Handlebars SSR, Jest (runs compiled `dist/`), Chart.js 4.6.4 UMD from jsdelivr, Bootstrap 5.3.3 (already present).

**Spec:** `docs/superpowers/specs/2026-12-27-season-progress-charts-design.md`

## Global Constraints

- ESM: every relative import in `app/src` needs the `.js` extension.
- All npm commands run from `app/`; git commands from the repo root (`shamvelo/shamvelo`).
- Always `npm run build` before jest — tests run from `dist/`.
- Charts derive only from data the year page already loads: `yearContainer.week` summaries plus `pointsWonInPeriod`. No raw `activities` collection queries, no new Firestore collections/fields, no backfill, no changes to leaderboard calculation.
- No Eddington chart, no month/week page charts, no dedicated chart routes (spec non-goals).
- Chart.js pinned: `https://cdn.jsdelivr.net/npm/chart.js@4.6.4/dist/chart.umd.min.js`, loaded only when the view context passes `charts: true`.
- Unit conversion happens server-side: km, m, hours, counts, km/h, points.
- Do not edit generated dirs: `src/strava/`, `openapi/`, `dist/`.

## Review Focus

- An athlete absent for one or more weeks (injury, break) must have a flat line at their last total — never reset to zero, never end early. → Pinned by the sum-metrics carry-forward test in Task 1.
- An athlete who joins mid-season must start at 0 (sums) / `null` (speed, records) and appear in every chart's series. → Pinned by the Carol (week-2-only) expectations in Task 1.
- The x-axis must span exactly the ISO weeks of the year — 53 for 2020, 52 for 2025, including a completely empty year container. → Pinned by the week-range and empty-year tests in Task 1.
- Cumulative average speed before an athlete's first moving time must be `null`, never `NaN`/`Infinity`. → Pinned by the speed test in Task 1.
- Athlete names are Strava-controlled strings embedded in a `<script>` tag; `chartsDataAsJson` must escape `<` so a name like `</script>` cannot break the page. → Pinned by the JSON test in Task 1.

---

### Task 1: Chart data builder

**Files:**
- Create: `app/src/leaderboard/chart.ts`
- Test: `app/src/leaderboard/chart.spec.ts`

**Interfaces:**
- Consumes: `YearContainer`, `createYearContainer`, `createYearContainerId`, `createPeriodContainer` from `./summary.js`; `pointsWonInPeriod` from `./points.js`; `getISOWeek` from `date-fns`.
- Produces (Task 2 and Task 3 rely on these exact names):
  - `interface ChartSeries { athleteId: number, athleteName: string, values: (number | null)[] }`
  - `interface ChartDefinition { metric: string, label: string, unit: string, stepped: boolean, series: ChartSeries[] }`
  - `interface ChartsData { labels: string[], charts: ChartDefinition[] }`
  - `buildChartsData(yearContainer: YearContainer): ChartsData`
  - `chartsDataAsJson(data: ChartsData): string`

- [ ] **Step 1: Write the failing test**

Create `app/src/leaderboard/chart.spec.ts`. Copy the fixture block from `app/src/leaderboard/points.spec.ts` verbatim — `leaderboardCode`, `alice`, `bob`, `aliceJanuary`, `aliceFebruary`, `bobJanuary`, `bobFebruary`, `aliceSummary`, `bobSummary` (the reconciliation test there pins those exact numbers) — then add Carol, who rides only in week 2:

```ts
import { test, expect } from '@jest/globals';
import { SlimAthlete } from '../strava.js';
import { AthleteSummary, createAthleteSummaryId } from './athlete-summary.js';
import { PeriodSummary as AthletePeriodSummary } from './period-summary.js';
import { addAthlete, create, createYearContainer, createYearContainerId } from './summary.js';
import { buildChartsData, chartsDataAsJson, ChartsData } from './chart.js';

const carol: SlimAthlete = { id: 3, firstname: 'Carol', lastname: 'Clark' };

const carolFebruary: AthletePeriodSummary = {
  distance: 10000,
  elevation: 500,
  movingTime: 2000,
  activityCount: 1,
  averageSpeed: 18,
  activeDays: {},
  activeDayCount: 1,
  eddingtonNumber: 1,
  longestRide: [{ id: 201, name: 'carol-long-feb', value: 30000 }],
  fastestRide: [{ id: 202, name: 'carol-fast-feb', value: 22 }],
};

const carolSummary: AthleteSummary = {
  id: createAthleteSummaryId(carol.id, leaderboardCode),
  year: {
    '2020': {
      summary: carolFebruary,
      month: { '1': { summary: carolFebruary } },
      week: { '2': { summary: carolFebruary } },
    },
  },
};

const leaderboard = [
  { athlete: alice, summary: aliceSummary },
  { athlete: bob, summary: bobSummary },
  { athlete: carol, summary: carolSummary },
].reduce((merged, { athlete, summary }) => addAthlete(merged, summary, athlete), create(leaderboardCode));

const year = leaderboard.year['2020'];

function chartFor(data: ChartsData, metric: string): ChartDefinition {
  const chart = data.charts.find(c => c.metric === metric);
  expect(chart).toBeDefined();
  return chart!;
}

function seriesFor(data: ChartsData, metric: string, athleteName: string): ChartSeries {
  const series = chartFor(data, metric).series.find(s => s.athleteName === athleteName);
  expect(series).toBeDefined();
  return series!;
}
```

(Also import `ChartDefinition` and `ChartSeries` types from `./chart.js`.)

Carol must not win any category in week 2 — all her values sit below February's winners (her `activeDayCount: 1` can only tie Bob's, and Bob is merged first, so a stable sort keeps him the winner). If adding her changes the week-2 win counts, lower her fixture values until they don't.

Tests (each pinned to a Review Focus item):

```ts
test('covers the nine chartable metrics in page order with units and stepped flags', () => {
  const data = buildChartsData(year);
  expect(data.charts.map(c => c.metric)).toEqual([
    'distance', 'elevation', 'movingTime', 'activityCount', 'activeDayCount',
    'averageSpeed', 'longestRide', 'fastestRide', 'totalPoints',
  ]);
  expect(data.charts.map(c => [c.label, c.unit, c.stepped])).toEqual([
    ['Distance', 'km', false],
    ['Elevation', 'm', false],
    ['Moving Time', 'hours', false],
    ['Activity Count', 'count', false],
    ['Active Day Count', 'count', false],
    ['Average Speed', 'km/h', false],
    ['Longest Ride', 'km', true],
    ['Fastest Ride', 'km/h', true],
    ['Total Points', 'points', false],
  ]);
});

test('x-axis spans all ISO weeks of the year (53 in 2020)', () => {
  const data = buildChartsData(year);
  expect(data.labels).toHaveLength(53);
  expect(data.labels[0]).toBe('W1');
  expect(data.labels[52]).toBe('W53');
  for (const chart of data.charts) {
    for (const series of chart.series) {
      expect(series.values).toHaveLength(53);
    }
  }
});

test('sum metrics accumulate and carry forward; mid-season athletes start at zero', () => {
  const data = buildChartsData(year);

  expect(seriesFor(data, 'distance', 'Alice Smith').values.slice(0, 3)).toEqual([30.0, 54.0, 54.0]);
  expect(seriesFor(data, 'distance', 'Bob Brown').values.slice(0, 3)).toEqual([20.0, 45.0, 45.0]);
  // Carol rides only from week 2: zero before, 10 km from week 2 on.
  expect(seriesFor(data, 'distance', 'Carol Clark').values.slice(0, 3)).toEqual([0, 10.0, 10.0]);

  // Week-2 spot checks for the other sum metrics.
  expect(seriesFor(data, 'elevation', 'Alice Smith').values[1]).toBe(3500);
  expect(seriesFor(data, 'elevation', 'Bob Brown').values[1]).toBe(2400);
  expect(seriesFor(data, 'movingTime', 'Alice Smith').values[1]).toBe(2.11);
  expect(seriesFor(data, 'movingTime', 'Bob Brown').values[1]).toBe(3.39);
  expect(seriesFor(data, 'movingTime', 'Carol Clark').values[1]).toBe(0.56);
  expect(seriesFor(data, 'activityCount', 'Alice Smith').values[1]).toBe(5);
  expect(seriesFor(data, 'activityCount', 'Bob Brown').values[1]).toBe(5);
  expect(seriesFor(data, 'activityCount', 'Carol Clark').values[1]).toBe(1);
  expect(seriesFor(data, 'activeDayCount', 'Alice Smith').values[1]).toBe(4);
  expect(seriesFor(data, 'activeDayCount', 'Carol Clark').values[1]).toBe(1);
});

test('average speed is cumulative distance over cumulative time, null until first moving time', () => {
  const data = buildChartsData(year);
  // Alice: 30000/3600*3.6 = 30.0, then 54000/7600*3.6 = 25.6.
  expect(seriesFor(data, 'averageSpeed', 'Alice Smith').values.slice(0, 3)).toEqual([30.0, 25.6, 25.6]);
  // Bob: 20000/7200*3.6 = 10.0, then 45000/12200*3.6 = 13.3.
  expect(seriesFor(data, 'averageSpeed', 'Bob Brown').values.slice(0, 3)).toEqual([10.0, 13.3, 13.3]);
  // Carol: null in week 1 (no moving time yet), 10000/2000*3.6 = 18.0 from week 2.
  expect(seriesFor(data, 'averageSpeed', 'Carol Clark').values.slice(0, 3)).toEqual([null, 18.0, 18.0]);
});

test('ride records are running maxima, null before the first record', () => {
  const data = buildChartsData(year);
  expect(seriesFor(data, 'longestRide', 'Alice Smith').values.slice(0, 3)).toEqual([50.0, 50.0, 50.0]);
  expect(seriesFor(data, 'longestRide', 'Bob Brown').values.slice(0, 3)).toEqual([40.0, 45.0, 45.0]);
  expect(seriesFor(data, 'longestRide', 'Carol Clark').values.slice(0, 3)).toEqual([null, 30.0, 30.0]);
  // fastestRide values are m/s * 3.6; Bob's week-2 ride (23) does not beat his week-1 ride (25).
  expect(seriesFor(data, 'fastestRide', 'Alice Smith').values.slice(0, 3)).toEqual([86.4, 93.6, 93.6]);
  expect(seriesFor(data, 'fastestRide', 'Bob Brown').values.slice(0, 3)).toEqual([90.0, 90.0, 90.0]);
  expect(seriesFor(data, 'fastestRide', 'Carol Clark').values.slice(0, 3)).toEqual([null, 79.2, 79.2]);
});

test('total points accumulate the weekly category wins', () => {
  const data = buildChartsData(year);
  // Week 1: Alice 4, Bob 2. Week 2: Alice 3, Bob 3, Carol 0 (pinned by points.spec.ts).
  expect(seriesFor(data, 'totalPoints', 'Alice Smith').values.slice(0, 3)).toEqual([4, 7, 7]);
  expect(seriesFor(data, 'totalPoints', 'Bob Brown').values.slice(0, 3)).toEqual([2, 5, 5]);
  expect(seriesFor(data, 'totalPoints', 'Carol Clark').values.slice(0, 3)).toEqual([0, 0, 0]);
});

test('athletes are the union across weeks, sorted by name', () => {
  const data = buildChartsData(year);
  const expected = ['Alice Smith', 'Bob Brown', 'Carol Clark'];
  for (const chart of data.charts) {
    expect(chart.series.map(s => s.athleteName)).toEqual(expected);
  }
});

test('empty year container: full week labels for 2025 (52 weeks), no series', () => {
  const data = buildChartsData(createYearContainer(createYearContainerId(2025, leaderboardCode)));
  expect(data.labels).toHaveLength(52);
  expect(data.charts).toHaveLength(9);
  for (const chart of data.charts) {
    expect(chart.series).toEqual([]);
  }
});

test('json output escapes angle brackets and round-trips', () => {
  const data: ChartsData = {
    labels: ['W1'],
    charts: [{
      metric: 'distance', label: 'Distance', unit: 'km', stepped: false,
      series: [{ athleteId: 1, athleteName: 'Evil </script><script>alert(1)</script>', values: [1] }],
    }],
  };
  const json = chartsDataAsJson(data);
  expect(json).not.toContain('<');
  expect(JSON.parse(json)).toEqual(data);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run (from `app/`): `npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/leaderboard/chart.spec.js`
Expected: FAIL — `npm run build` fails with `TS2307: Cannot find module './chart.js'` (the spec imports the not-yet-existing builder).

- [ ] **Step 3: Implement `chart.ts`**

Create `app/src/leaderboard/chart.ts` exporting the five interfaces/functions from the Interfaces block above, plus:

```ts
export function chartsDataAsJson(data: ChartsData): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
```

`buildChartsData` algorithm:

1. `weekCount = getISOWeek(new Date(yearContainer.id.year, 11, 28))` (same as `buildWeeklyPointsGrid`); `labels` = `'W1'`..`'W{weekCount}'`.
2. Athlete set: union of `{ id, name }` across **every existing** `yearContainer.week[w].summary` — all nine metric lists (`distance`, `elevation`, `movingTime`, `activityCount`, `activeDayCount`, `averageSpeed`, `eddingtonNumber`, `longestRide`, `fastestRide`) — sorted by `athleteName`.
3. Accumulate raw (unconverted) values in maps keyed by athlete id, carried across weeks. For each week `w` in `1..weekCount`, use `yearContainer.week[w]?.summary ?? createPeriodContainer().summary` as that week's summary (missing weeks contribute nothing):
   - Sum metrics (`distance`, `elevation`, `movingTime`, `activityCount`, `activeDayCount`): for each `AthleteScore` entry, `totals[metric][id] += value`.
   - Speed: accumulate `distTotals[id] += value` from `summary.distance` and `timeTotals[id] += value` from `summary.movingTime`.
   - Records (`longestRide`, `fastestRide`): for each `RideScore` entry, `best[id] = Math.max(best[id] ?? -Infinity, value)`.
   - Points: `pointsWonInPeriod(summary)` — for each result, `running[id] += pointsWon.points`.
4. Emit per week, over the sorted athlete list (one `ChartSeries` value per athlete per week):
   - Sum metrics: convert(totals[id] ?? 0).
   - Speed: `timeTotals[id] > 0 ? convert(distTotals[id] / timeTotals[id] * 3.6) : null`.
   - Records: `best.has(id) ? convert(best[id]) : null`.
   - Points: `running[id] ?? 0`.
5. Conversion table (round with `Number(x.toFixed(dp))`; accumulate raw, convert only at emit time):

| metric | label | unit | stepped | conversion |
|---|---|---|---|---|
| `distance` | Distance | km | false | metres / 1000, 1 dp |
| `elevation` | Elevation | m | false | as-is, 0 dp |
| `movingTime` | Moving Time | hours | false | seconds / 3600, 2 dp |
| `activityCount` | Activity Count | count | false | integer |
| `activeDayCount` | Active Day Count | count | false | integer |
| `averageSpeed` | Average Speed | km/h | false | m/s * 3.6, 1 dp |
| `longestRide` | Longest Ride | km | true | metres / 1000, 1 dp |
| `fastestRide` | Fastest Ride | km/h | true | m/s * 3.6, 1 dp |
| `totalPoints` | Total Points | points | false | integer |

Charts appear in `charts` in exactly the table order above.

- [ ] **Step 4: Run the test to verify it passes**

Run (from `app/`): `npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/leaderboard/chart.spec.js`
Expected: PASS — all 9 tests green.

- [ ] **Step 5: Full suite and lint**

Run (from `app/`): `npm test && npm run lint`
Expected: both green (no regressions in existing specs).

- [ ] **Step 6: Commit**

```bash
git add app/src/leaderboard/chart.ts app/src/leaderboard/chart.spec.ts
git commit -m "Add chart data builder for season progress charts"
```

---

### Task 2: Wire chart data and UI hook points into the year page

**Files:**
- Modify: `app/src/leaderboard/view.ts`
- Modify: `app/src/server.ts`
- Modify: `app/views/layouts/main.handlebars`
- Modify: `app/views/year.handlebars`

**Interfaces:**
- Consumes: Task 1's `buildChartsData(yearContainer)` and `chartsDataAsJson(data)`.
- Produces (Task 3's `charts.js` relies on this exact DOM contract):
  - `YearView.chartsJson: string` — escaped `ChartsData` JSON, rendered into `<script id="chart-data" type="application/json">`.
  - Render context flag `charts: true` on the year route only → layout loads Chart.js + `/static/js/charts.js`.
  - Trigger buttons `<button data-chart="<metric>">` (metric keys exactly as Task 1's chart table), sharing modal `#chartModal` with `#chartModalTitle` (h5) and `#chartCanvas` (canvas).

- [ ] **Step 1: Expose `chartsJson` from the year view**

In `app/src/leaderboard/view.ts`: add `import { buildChartsData, chartsDataAsJson } from './chart.js';`, add `chartsJson: string;` to `interface YearView`, and add to the object returned by `getYearView`:

```ts
chartsJson: chartsDataAsJson(buildChartsData(yearContainer)),
```

- [ ] **Step 2: Pass the `charts` flag on the year route only**

In `app/src/server.ts`, the `/leaderboard/:code/year/:year` handler's render call becomes:

```ts
.then(yearView => res.render('year.handlebars', { ...yearView, title: `Leaderboard: ${yearView.displayName}`, showLogout: true, charts: true }))
```

No other route passes `charts`.

- [ ] **Step 3: Load Chart.js and charts.js only when `charts` is set**

In `app/views/layouts/main.handlebars`, immediately after the existing Bootstrap bundle `<script>` tag (line 51), add:

```html
  {{#if charts}}
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.6.4/dist/chart.umd.min.js"></script>
  <script src="/static/js/charts.js"></script>
  {{/if}}
```

- [ ] **Step 4: Add icons, modal, and embedded data to `year.handlebars`**

a. Replace the Weekly Points heading (`<h2 id="weekly-points" ...>Weekly Points — Light Green</h2>`) with:

```html
<div class="d-flex align-items-center mb-3">
  <h2 id="weekly-points" class="mb-0 me-auto"><i class="bi bi-calendar-week me-2"></i>Weekly Points — Light Green</h2>
  <button type="button" class="btn btn-sm btn-outline-secondary" data-chart="totalPoints" data-bs-toggle="modal" data-bs-target="#chartModal" title="Cumulative points over the season" aria-label="Show cumulative points chart"><i class="bi bi-graph-up"></i></button>
</div>
```

b. In each of the eight chartable Details cards, wrap the existing header content in a flex row and append the icon button. The Distance card becomes:

```html
<div class="card-header d-flex justify-content-between align-items-center">
  <span>{{#with (jerseyDot 'distance')}}<span class="jersey-dot" style="background:{{color}}{{#if borderColor}};border-color:{{borderColor}}{{/if}}"></span>{{/with}}Distance</span>
  <button type="button" class="btn btn-sm btn-outline-secondary py-0 px-1" data-chart="distance" data-bs-toggle="modal" data-bs-target="#chartModal" title="Distance over the season" aria-label="Show distance chart"><i class="bi bi-graph-up"></i></button>
</div>
```

Apply the same transformation to the other seven cards; `data-chart` and the title/aria text per card:

| Card header text | `data-chart` |
|---|---|
| Elevation | `elevation` |
| Moving Time | `movingTime` |
| Activity Count | `activityCount` |
| Active Day Count | `activeDayCount` |
| Average Speed | `averageSpeed` |
| Longest Ride | `longestRide` |
| Fastest Ride | `fastestRide` |

The Moving Time and Activity Count headers have no jersey dot — keep their plain text inside the `<span>`. **Leave the Eddington Number card untouched** (spec non-goal).

c. Append at the end of `year.handlebars` (after the closing nav-links div):

```html
<div class="modal fade" id="chartModal" tabindex="-1" aria-labelledby="chartModalTitle" aria-hidden="true">
  <div class="modal-dialog modal-lg modal-dialog-centered">
    <div class="modal-content">
      <div class="modal-header">
        <h5 class="modal-title" id="chartModalTitle"></h5>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <div style="height: 420px;"><canvas id="chartCanvas"></canvas></div>
      </div>
    </div>
  </div>
</div>
<script id="chart-data" type="application/json">{{{chartsJson}}}</script>
```

Note the triple-brace `{{{chartsJson}}}` — raw output is required; the payload is already escaped by `chartsDataAsJson`.

- [ ] **Step 5: Verify**

Run (from `app/`): `npm run build && npm run lint && npm test`
Expected: all green. (Rendering is verified in the browser in Task 3; this step guards types, lint, and regressions.)

- [ ] **Step 6: Commit**

```bash
git add app/src/leaderboard/view.ts app/src/server.ts app/views/layouts/main.handlebars app/views/year.handlebars
git commit -m "Serve chart data and modal hook points on the year page"
```

---

### Task 3: Client-side chart rendering

**Files:**
- Create: `app/static/js/charts.js`
- Modify: `app/eslint.config.js`

**Interfaces:**
- Consumes: Task 2's DOM contract — `#chart-data` (JSON of Task 1's `ChartsData`: `labels`, `charts[].{metric,label,unit,stepped,series[].{athleteName,values}}`), `[data-chart]` buttons, `#chartModal`, `#chartModalTitle`, `#chartCanvas`; global `Chart` from the CDN script.
- Produces: nothing downstream — final task.

- [ ] **Step 1: Exclude browser JS from type-checked linting**

The ESLint config uses `recommendedTypeChecked` with `projectService`, which errors on files outside the TypeScript project. In `app/eslint.config.js`, add `'static/js'` to the `ignores` array (with a brief comment: plain browser JS, not part of the TS project).

- [ ] **Step 2: Write `static/js/charts.js`**

Create `app/static/js/charts.js` with exactly this behaviour (no build step; served as-is at `/static/js/charts.js`):

```js
(() => {
  const dataElement = document.getElementById('chart-data');
  if (!dataElement) {
    return;
  }
  const data = JSON.parse(dataElement.textContent);
  const chartsByMetric = new Map(data.charts.map(chart => [chart.metric, chart]));
  const palette = [
    '#0d6efd', '#6610f2', '#6f42c1', '#d63384', '#dc3545',
    '#fd7e14', '#ffc107', '#198754', '#20c997', '#0dcaf0',
  ];

  let activeMetric = null;
  let chart = null;

  document.querySelectorAll('[data-chart]').forEach(button => {
    button.addEventListener('click', () => {
      activeMetric = button.dataset.chart;
    });
  });

  document.getElementById('chartModal').addEventListener('shown.bs.modal', () => {
    const definition = chartsByMetric.get(activeMetric);
    if (!definition) {
      return;
    }
    document.getElementById('chartModalTitle').textContent =
      `${definition.label} — season to date (${definition.unit})`;

    if (chart) {
      chart.destroy();
      chart = null;
    }

    chart = new Chart(document.getElementById('chartCanvas'), {
      type: 'line',
      data: {
        labels: data.labels,
        datasets: definition.series.map((series, index) => ({
          label: series.athleteName,
          data: series.values,
          borderColor: palette[index % palette.length],
          backgroundColor: palette[index % palette.length],
          stepped: definition.stepped,
          spanGaps: false,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          y: {
            beginAtZero: definition.metric !== 'averageSpeed',
            title: { display: true, text: definition.unit },
          },
        },
        plugins: {
          tooltip: {
            callbacks: {
              label: context => `${context.dataset.label}: ${context.parsed.y} ${definition.unit}`,
            },
          },
        },
      },
    });
  });
})();
```

Notes: `spanGaps: false` makes lines start at each athlete's first non-null value (records/speed) or at zero (sums). The previous chart is destroyed before each render, so reopening with a different icon never leaves a stale chart. `averageSpeed` uses a non-zero baseline so speed differences stay visible.

- [ ] **Step 3: Verify build and lint**

Run (from `app/`): `npm run build && npm run lint && npm test`
Expected: all green.

- [ ] **Step 4: Manual browser verification**

Run the app locally (from `app/`): `npm start` (uses `app/.env`, development Firestore), sign in, and open a year leaderboard (`/leaderboard/<code>/year/<year>`). Checklist:

1. Chart icons appear on the eight Details cards and beside the Weekly Points heading; the Eddington card has no icon.
2. Clicking each icon opens the modal with the right title (metric + unit) and one line per athlete across `W1`..`W{N}`.
3. Sum lines (distance, elevation, moving time, counts, points) start at 0; speed and record lines start at their first value, not zero; Longest/Fastest Ride lines are stepped.
4. Open one chart, close it, open a different one — no stale chart, correct resizing.
5. DevTools → Network: `chart.umd.min.js` and `charts.js` load only on the year page — not on home, athlete, month, or week pages.

If you cannot sign in locally (Firebase credentials), note the checklist as deferred to Brett for verification after deploy; do not block the commit on it.

- [ ] **Step 5: Commit**

```bash
git add app/static/js/charts.js app/eslint.config.js
git commit -m "Render season progress charts in the year page modal"
```