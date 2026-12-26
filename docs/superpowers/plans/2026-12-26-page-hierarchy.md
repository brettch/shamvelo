# Shamvelo Page Hierarchy Redesign — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure the shamvelo leaderboard pages so the jersey ↔ detail-table relationship is visible (jersey dots everywhere) and the points jerseys (Dark Green / Light Green) get season accumulation grids on the year page plus derived per-period points tables on month/week pages.

**Architecture:** All derivation lives in pure functions — a new `jerseys.ts` config (identity + leader rows) and a new `points.ts` (per-period points, grids, breakdown cards) — that build view models from the existing Firestore `YearContainer`; `view.ts` wires them into `YearView`/`PeriodView` and templates become declarative loops. No schema change and no change to points rules: per-period points are derived with the same index-0 rule `summary.ts` uses to compute stored yearly points, and tests prove the two reconcile.

**Tech Stack:** TypeScript (ESM, `.js` import extensions), Express 5, express-handlebars 10, Bootstrap 5.3.3 (CDN), Firestore (unchanged), Jest 30 (ESM, runs from `dist/`), date-fns 4.

**Spec:** `/home/brett/.opencode/plan/2026-12-26-shamvelo-page-hierarchy-design.md` (approved 2026-12-26). The binding decisions are embedded below as Global Constraints, so this plan is self-contained.

## Global Constraints

- Points rules are UNCHANGED. Six scoring categories, canonical order: `distance`, `elevation`, `activeDayCount`, `averageSpeed`, `longestRide`, `fastestRide`. Each period's category winner gets 1 point. `movingTime`, `activityCount`, `eddingtonNumber` are computed but excluded from totals.
- Derivation rule: a period's category winner is the index-0 entry of that category's list in the period summary (same rule as `summary.ts` `calculatePointsForField`). Do not modify `summary.ts` or any calculation code.
- No colour or style literals in `.handlebars` files. Jersey identity comes only from `app/src/leaderboard/jerseys.ts`, reaching templates via the view model or the `jerseyDot` helper.
- Jersey colours/names exactly as today's `year.handlebars`: Yellow `#f5c518`, Dark Green `#1b6b2e`, Light Green `#4caf50`, Polka Dot `#fff` + border `#ccc`, Ironman `#6c757d`, Alley Cat `#0d6efd`, VO2 Max `#dc3545`, Green Warrior `#2d8a4e`, Astrophysicist `#6f42c1`; display names as in the current Jersey Leaders table.
- Firestore schema unchanged; no new queries. `getYearView` already loads the whole `YearContainer` — the new view-model builders are pure functions over it.
- Period keys: months `0`–`11` (`Date.getMonth()`), weeks = ISO week numbers `1`–`53`. ISO week count of a year = `getISOWeek(new Date(year, 11, 28))` (2020 → 53, 2025 → 52).
- New pure modules (`jerseys.ts`, `points.ts`, `format.ts`) must not import Firestore or config — they are unit-tested without env.
- ESM: imports need `.js` extensions. TypeScript strict; eslint is type-checked (`recommendedTypeChecked`).
- Tests: `npm run build` before jest (Jest reads `dist/`). `npm test` does both. Single file: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/<name>.spec.js`.
- Commit messages: imperative, sentence case, no prefix, no period, no Co-Authored-By trailer. Stage explicit paths only — the repo has untracked files (`jobs/`, `CLAUDE.md`, `prompts.md`, `firebase-config.js`) that must never be committed.
- Do not edit `app/src/strava/` or `app/openapi/` (generated).
- Removed in this change: `GET /leaderboard/:code/year/:year/month` and `GET /leaderboard/:code/year/:year/week` (unnumbered redirect routes) plus `getLatestMonthId`/`getLatestWeekId` in `view.ts`. Kept: numbered month/week routes, the latest-year redirect route, home and athlete pages.

## Review Focus

Most-likely-to-bite inputs, each pinned to a test in its owning task:

1. **Reconciliation drift:** grid totals and per-period points must equal the stored `points.month`/`points.week` totals, or the grids contradict the Jersey Leaders rows. → Task 2 reconciliation test (per athlete total and per scoring category, months and weeks, against points computed by `addAthlete`).
2. **Non-scoring winners:** the leader of Moving Time / Activity Count / Eddington Number must NOT earn points or appear in `categoriesWon`. → Task 2 test: one athlete leading all nine categories scores exactly 6.
3. **ISO week count:** 52- vs 53-week years; a wrong count drops or mislabels the last week columns. → Task 3 weekly grid test (2020 → 53 columns, 2025 → 52).
4. **Empty periods:** future months/weeks, empty summaries, a year with no points — grids must render blank cells / no links / empty rows without crashing, and pages show a muted empty-state message. → Task 3 grid tests (null cells, no urls, empty rows) + Tasks 6–7 empty-state steps.
5. **Template runtime errors** (this codebase has no render tests): colour literals creeping back, the Yearly Points block surviving on period pages, wrong anchor ids. → grep verification steps in Tasks 6–7; every value templates iterate is produced by a unit-tested builder (Tasks 2–4).

---

### Task 1: Jersey configuration and shared display formatters

**Files:**
- Create: `app/src/leaderboard/jerseys.ts`
- Create: `app/src/format.ts`
- Create: `app/src/leaderboard/jerseys.spec.ts`
- Modify: `app/src/server.ts` (helper registration only)

**Interfaces:**
- Produces: `JerseyInfo`, `JERSEYS`, `jerseyForMetric(metricKey: string): JerseyInfo | undefined`; `metresAsKilometres`, `metresAsMetres`, `secondsAsHours`, `metresPerSecondAsKmh` (bodies identical to today's server.ts helpers, now importable).
- Consumes: nothing earlier.

- [ ] **Step 1: Write the failing test** in `app/src/leaderboard/jerseys.spec.ts`:

```ts
import { test, expect } from '@jest/globals';
import { JERSEYS, jerseyForMetric } from './jerseys.js';

test('maps each scoring metric to its jersey', () => {
  expect(jerseyForMetric('distance')?.name).toBe('Yellow');
  expect(jerseyForMetric('elevation')?.name).toBe('Polka Dot');
  expect(jerseyForMetric('activeDayCount')?.name).toBe('Green Warrior (Most Number Of Days Ridden)');
  expect(jerseyForMetric('averageSpeed')?.name).toBe('Alley Cat (Fastest Average)');
  expect(jerseyForMetric('longestRide')?.name).toBe('Ironman (Longest Ride)');
  expect(jerseyForMetric('fastestRide')?.name).toBe('VO2 Max (Fastest Average For Single Ride Over 10km)');
  expect(jerseyForMetric('eddingtonNumber')?.name).toBe('Astrophysicist (Highest Eddington Number)');
});

test('metrics that feed no jersey map to nothing', () => {
  expect(jerseyForMetric('movingTime')).toBeUndefined();
  expect(jerseyForMetric('activityCount')).toBeUndefined();
});

test('contains the nine jerseys in Jersey Leaders display order with exact colours', () => {
  expect(JERSEYS.map(j => j.name)).toEqual([
    'Yellow',
    'Dark Green (Monthly Points)',
    'Light Green (Weekly Points)',
    'Polka Dot',
    'Ironman (Longest Ride)',
    'Alley Cat (Fastest Average)',
    'VO2 Max (Fastest Average For Single Ride Over 10km)',
    'Green Warrior (Most Number Of Days Ridden)',
    'Astrophysicist (Highest Eddington Number)',
  ]);
  expect(JERSEYS.map(j => j.dotColor)).toEqual([
    '#f5c518', '#1b6b2e', '#4caf50', '#fff', '#6c757d', '#0d6efd', '#dc3545', '#2d8a4e', '#6f42c1',
  ]);
  expect(JERSEYS.find(j => j.code === 'polka-dot')?.dotBorderColor).toBe('#ccc');
  expect(JERSEYS.filter(j => j.pointsBasis).map(j => j.pointsBasis)).toEqual(['month', 'week']);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/jerseys.spec.js`
Expected: FAIL — build error, module `./jerseys.js` not found.

- [ ] **Step 3: Create `app/src/leaderboard/jerseys.ts`**

```ts
import { PeriodSummary } from './summary.js';

export interface JerseyInfo {
  code: string,
  name: string,
  dotColor: string,
  dotBorderColor?: string,
  metricKey?: keyof PeriodSummary,
  pointsBasis?: 'month' | 'week',
}
```

`JERSEYS: JerseyInfo[]` — the nine entries in the order asserted by the test. Values: the colours and names exactly as the current `year.handlebars` Jersey Leaders rows; `metricKey` per the mapping asserted in the test; `pointsBasis: 'month'` for dark-green, `'week'` for light-green; `dotBorderColor: '#ccc'` for polka-dot only. Codes: `yellow`, `dark-green`, `light-green`, `polka-dot`, `ironman`, `alley-cat`, `vo2-max`, `green-warrior`, `astrophysicist`.

```ts
export function jerseyForMetric(metricKey: string): JerseyInfo | undefined {
  return JERSEYS.find(jersey => jersey.metricKey === metricKey);
}
```

- [ ] **Step 4: Create `app/src/format.ts`** with the four formatters, bodies byte-identical to the current inline helpers in `server.ts` (`metresAsKilometres`, `metresAsMetres`, `secondsAsHours`, `metresPerSecondAsKmh`, all `(value: number) => string`).

- [ ] **Step 5: Update `app/src/server.ts` helper registration** — import the four formatters from `./format.js` and register them by name; delete the four inline arrow-function definitions. No other change to server.ts in this task.

- [ ] **Step 6: Run test to verify it passes**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/jerseys.spec.js`
Expected: PASS (3 tests)

- [ ] **Step 7: Full verification**

Run: `cd app && npm run lint && npm test`
Expected: lint clean; whole suite green (helper behaviour unchanged, so existing tests pass).

- [ ] **Step 8: Commit**

```bash
git add app/src/leaderboard/jerseys.ts app/src/leaderboard/jerseys.spec.ts app/src/format.ts app/src/server.ts
git commit -m "Add jersey configuration and shared display formatters"
```

---

### Task 2: Per-period points derivation

**Files:**
- Create: `app/src/leaderboard/points.ts`
- Create: `app/src/leaderboard/points.spec.ts`

**Interfaces:**
- Produces: `SCORING_METRICS` (readonly tuple, canonical order), `ScoringMetric` type, `METRIC_LABELS: Record<string, string>`, `PeriodPointsWon { athleteId: number; athleteName: string; points: number; categoriesWon: ScoringMetric[] }`, `pointsWonInPeriod(summary: PeriodSummary): PeriodPointsWon[]`.
- Consumes: `PeriodSummary`, `AthleteScore`, `RideScore` types from `./summary.js` (existing).

- [ ] **Step 1: Write the failing tests** in `app/src/leaderboard/points.spec.ts`.

Fixture (also reused by Task 3 — define once at module level): two athletes, months `'0'` (January) and `'1'` (February), weeks `'1'`/`'2'` reusing the same month container objects, built as `AthleteSummary` objects exactly like `summary.spec.ts` does, then merged with `addAthlete(create('myCode'), summary, athlete)`. Define each athlete's period summaries as module-level constants (e.g. `aliceJanuary`, `bobFebruary`) so every test in the file shares them:

```ts
// Alice Smith (id 1)                          Bob Brown (id 2)
// month '0' (January):                        month '0' (January):
//   distance 30000, elevation 2000,           distance 20000, elevation 1000,
//   activeDayCount 2, averageSpeed 25,        activeDayCount 1, averageSpeed 26,
//   longestRide [{id:101,value:50000}],       longestRide [{id:103,value:40000}],
//   fastestRide [{id:102,value:24}],          fastestRide [{id:104,value:25}],
//   movingTime 3600, activityCount 2,         movingTime 7200, activityCount 3,
//   eddingtonNumber 1, activeDays {}          eddingtonNumber 2, activeDays {}
// month '1' (February):                       month '1' (February):
//   distance 24000, elevation 1500,           distance 25000, elevation 1400,
//   activeDayCount 2, averageSpeed 27,        activeDayCount 3, averageSpeed 24,
//   longestRide [{id:105,value:44000}],       longestRide [{id:107,value:45000}],
//   fastestRide [{id:106,value:26}],          fastestRide [{id:108,value:23}],
//   movingTime 4000, activityCount 3,         movingTime 5000, activityCount 2,
//   eddingtonNumber 2, activeDays {}          eddingtonNumber 1, activeDays {}
// year summary for each athlete: any valid PeriodSummary, e.g. February's values.
```

Tests:

```ts
test('awards one point per scoring category won, sorted by points then name', () => {
  const january = pointsWonInPeriod(fixtures.januarySummary);
  // January winners: distance Alice, elevation Alice, activeDayCount Alice,
  // longestRide Alice; averageSpeed Bob, fastestRide Bob.
  // (Bob also leads movingTime/activityCount/eddingtonNumber — non-scoring.)
  expect(january).toEqual([
    { athleteId: 1, athleteName: 'Alice Smith', points: 4,
      categoriesWon: ['distance', 'elevation', 'activeDayCount', 'longestRide'] },
    { athleteId: 2, athleteName: 'Bob Brown', points: 2,
      categoriesWon: ['averageSpeed', 'fastestRide'] },
  ]);
});

test('ignores the three non-scoring categories', () => {
  // One athlete leading ALL nine categories:
  expect(pointsWonInPeriod(allNineSummary).map(pw => pw.points)).toEqual([6]);
  expect(pointsWonInPeriod(allNineSummary)[0].categoriesWon).toEqual(
    ['distance', 'elevation', 'activeDayCount', 'averageSpeed', 'longestRide', 'fastestRide']);
});

test('returns an empty array for an empty summary', () => {
  const empty: PeriodSummary = { activityCount: [], activeDayCount: [], averageSpeed: [],
    distance: [], eddingtonNumber: [], elevation: [], fastestRide: [], longestRide: [], movingTime: [] };
  expect(pointsWonInPeriod(empty)).toEqual([]);
});

test('sorts equal point totals by athlete name', () => {
  // February fixture: Alice wins elevation/averageSpeed/fastestRide,
  // Bob wins distance/activeDayCount/longestRide — 3 points each.
  expect(pointsWonInPeriod(februarySummary).map(pw => pw.athleteName))
    .toEqual(['Alice Smith', 'Bob Brown']);
});

test('reconciles derived per-period points with stored yearly points', () => {
  const year = /* fixture's merged leaderboard, year 2020 */;
  // Assert the same two properties for the month dimension (keys '0','1')
  // against points.month, and the week dimension (keys '1','2') against
  // points.week:
  // 1. Per athlete: the sum of pointsWonInPeriod(...).points across the two
  //    periods equals that athlete's value in points.<dim>.total
  //    (Alice 7, Bob 5).
  // 2. Per scoring metric: the number of periods in which an athlete's
  //    categoriesWon includes the metric equals that athlete's value in
  //    points.<dim>[metric] (each athlete wins each scoring metric exactly
  //    once across the year).
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/points.spec.js`
Expected: FAIL — module `./points.js` not found.

- [ ] **Step 3: Implement `app/src/leaderboard/points.ts`**

```ts
export const SCORING_METRICS = ['distance', 'elevation', 'activeDayCount', 'averageSpeed', 'longestRide', 'fastestRide'] as const;
export type ScoringMetric = typeof SCORING_METRICS[number];

export const METRIC_LABELS: Record<string, string> = {
  distance: 'Distance',
  elevation: 'Elevation',
  movingTime: 'Moving Time',
  activityCount: 'Activity Count',
  activeDayCount: 'Active Day Count',
  eddingtonNumber: 'Eddington Number',
  averageSpeed: 'Average Speed',
  longestRide: 'Longest Ride',
  fastestRide: 'Fastest Ride',
};

export interface PeriodPointsWon {
  athleteId: number,
  athleteName: string,
  points: number,
  categoriesWon: ScoringMetric[],
}
```

`pointsWonInPeriod(summary)`: for each `SCORING_METRICS` entry, if `summary[metric].length > 0`, take index 0 as that period's winner; group wins by `athlete.id`; `points` = number of categories won; `categoriesWon` = the won metrics in `SCORING_METRICS` order; result sorted by `points` descending, then `athleteName` ascending. Empty lists contribute no winner.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/points.spec.js`
Expected: PASS (5 tests, including reconciliation against `addAthlete`-computed points).

- [ ] **Step 5: Full verification and commit**

Run: `cd app && npm run lint && npm test` — expected: clean and green.

```bash
git add app/src/leaderboard/points.ts app/src/leaderboard/points.spec.ts
git commit -m "Derive per-period points from period summaries"
```

---

### Task 3: Monthly and weekly points grids

**Files:**
- Modify: `app/src/leaderboard/points.ts`
- Modify: `app/src/leaderboard/points.spec.ts`

**Interfaces:**
- Produces: `PointsGridColumn { label: string; url?: string }`, `PointsGridRow { athleteName: string; pointsByPeriod: (number | null)[]; total: number }`, `PointsGrid { columns: PointsGridColumn[]; rows: PointsGridRow[] }`, `buildMonthlyPointsGrid(yearContainer: YearContainer): PointsGrid`, `buildWeeklyPointsGrid(yearContainer: YearContainer): PointsGrid`.
- Consumes: `pointsWonInPeriod` (Task 2), `YearContainer`/`PeriodPoints` types from `./summary.js`, date-fns `format` and `getISOWeek`.

- [ ] **Step 1: Write the failing tests** (append to `points.spec.ts`, reusing the Task 2 fixture — merged leaderboard year `2020`, month containers `'0'`/`'1'`, week containers `'1'`/`'2'`):

```ts
test('monthly grid: twelve columns, month labels, links only where data exists', () => {
  const grid = buildMonthlyPointsGrid(year);
  expect(grid.columns).toHaveLength(12);
  expect(grid.columns[0]).toEqual({ label: 'Jan', url: './2020/month/0' });
  expect(grid.columns[1]).toEqual({ label: 'Feb', url: './2020/month/1' });
  expect(grid.columns[2].url).toBeUndefined();
  expect(grid.columns[11].label).toBe('Dec');
});

test('monthly grid: rows follow stored total order with per-month points', () => {
  const grid = buildMonthlyPointsGrid(year);
  expect(grid.rows).toEqual([
    { athleteName: 'Alice Smith', pointsByPeriod: [4, 3, null, null, null, null, null, null, null, null, null, null], total: 7 },
    { athleteName: 'Bob Brown', pointsByPeriod: [2, 3, null, null, null, null, null, null, null, null, null, null], total: 5 },
  ]);
});

test('weekly grid: one column per ISO week of the year (53 in 2020)', () => {
  const grid = buildWeeklyPointsGrid(year);
  expect(grid.columns).toHaveLength(53);
  expect(grid.columns[0]).toEqual({ label: 'W1', url: './2020/week/1' });
  expect(grid.columns[1]).toEqual({ label: 'W2', url: './2020/week/2' });
  expect(grid.columns[2].url).toBeUndefined();
  expect(grid.columns[52].label).toBe('W53');
  expect(grid.rows).toHaveLength(2); // same athletes/points as the monthly grid
});

test('empty year container: full columns, no links, no rows', () => {
  const grid = buildWeeklyPointsGrid(createYearContainer(createYearContainerId(2025, 'myCode')));
  expect(grid.columns).toHaveLength(52); // 2025 has 52 ISO weeks
  expect(grid.columns.every(column => column.url === undefined)).toBe(true);
  expect(grid.rows).toEqual([]);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/points.spec.js`
Expected: FAIL — `buildMonthlyPointsGrid` / `buildWeeklyPointsGrid` not exported.

- [ ] **Step 3: Implement both builders in `points.ts`**

Both take only the `YearContainer` (year comes from `yearContainer.id.year`).

- `buildMonthlyPointsGrid`: columns for months `0`–`11`; `label` = `format(new Date(year, m, 1), 'MMM')`; `url` = `./${year}/month/${m}` when `yearContainer.month[m]` exists, else omitted. Rows: iterate `yearContainer.points.month.total` in stored order (already sorted desc); for each entry, `pointsByPeriod[m]` = the athlete's `points` from `pointsWonInPeriod(container.summary)` when that month's container exists, `null` when it does not, `0` when the container exists but the athlete won nothing; `total` = the stored value.
- `buildWeeklyPointsGrid`: identical shape, with `w` = `1`..`getISOWeek(new Date(year, 11, 28))`; `label` = `` `W${w}` ``; `url` = `./${year}/week/${w}` when `yearContainer.week[w]` exists; cells/rows from `yearContainer.points.week` and the week containers.

Note: `Record<number, PeriodContainer>` is indexed with numeric keys exactly as `view.ts`/`summary.ts` already do.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/points.spec.js`
Expected: PASS (9 tests total in the file).

- [ ] **Step 5: Full verification and commit**

Run: `cd app && npm run lint && npm test` — expected: clean and green.

```bash
git add app/src/leaderboard/points.ts app/src/leaderboard/points.spec.ts
git commit -m "Build monthly and weekly points grids"
```

---

### Task 4: Points breakdown cards and jersey leader rows

**Files:**
- Modify: `app/src/leaderboard/points.ts` (breakdown cards)
- Modify: `app/src/leaderboard/jerseys.ts` (leader rows)
- Modify: `app/src/leaderboard/points.spec.ts`, `app/src/leaderboard/jerseys.spec.ts`

**Interfaces:**
- Produces: `PointsBreakdownCardRow { athleteName: string; value: number }`, `PointsBreakdownCard { title: string; note?: string; rows: PointsBreakdownCardRow[] }`, `buildPointsBreakdownCards(points: PeriodPoints): PointsBreakdownCard[]` (in `points.ts`); `JerseyLeaderRow { jerseyName: string; dotColor: string; dotBorderColor?: string; leaderName: string; resultText: string; rideUrl?: string; anchor?: string }`, `buildJerseyLeaders(yearContainer: YearContainer): JerseyLeaderRow[]` (in `jerseys.ts`).
- Consumes: `SCORING_METRICS`, `METRIC_LABELS` (Task 2); `JERSEYS` (Task 1); formatters from `../format.js`; `YearContainer`/`PeriodPoints` types.

- [ ] **Step 1: Write the failing tests.**

In `points.spec.ts` (fixture: Task 2 merged year; `year.points.month` has Alice total 7, Bob total 5; each scoring metric has Alice 1 and Bob 1):

```ts
test('breakdown cards: order, notes and rows', () => {
  const cards = buildPointsBreakdownCards(year.points.month);
  expect(cards.map(card => card.title)).toEqual([
    'Total', 'Distance', 'Elevation', 'Active Day Count', 'Average Speed',
    'Longest Ride', 'Fastest Ride', 'Moving Time', 'Activity Count', 'Eddington Number',
  ]);
  expect(cards.slice(7).map(card => card.note)).toEqual(
    ['excluded from total', 'excluded from total', 'excluded from total']);
  expect(cards[0].rows).toEqual([
    { athleteName: 'Alice Smith', value: 7 },
    { athleteName: 'Bob Brown', value: 5 },
  ]);
  expect(cards[1].rows).toEqual([ // Distance: each won it once
    { athleteName: 'Alice Smith', value: 1 },
    { athleteName: 'Bob Brown', value: 1 },
  ]);
});
```

In `jerseys.spec.ts`, a new fixture: single year `2020`, single athlete pair, month `'0'` and week `'1'` sharing one container:

```ts
// Alice Smith (id 1)                          Bob Brown (id 2)
// year summary:                               year summary:
//   distance 54000, elevation 3500,           distance 45000, elevation 2400,
//   movingTime 7600, activityCount 5,         movingTime 12200, activityCount 6,
//   averageSpeed 54000/7600, activeDayCount 4,  averageSpeed 45000/12200, activeDayCount 5,
//   eddingtonNumber 3,                        eddingtonNumber 2,
//   longestRide [{id:101,value:50000}],       longestRide [{id:105,value:45000}],
//   fastestRide [{id:102,value:26}],          fastestRide [{id:106,value:25}]
// month '0' = week '1' (shared container):
//   Alice: distance 30000, elevation 2000, activeDayCount 3, averageSpeed 25,
//          longestRide [{id:103,value:30000}], fastestRide [{id:104,value:24}],
//          movingTime 1200, activityCount 2, eddingtonNumber 1
//   Bob:   distance 20000, elevation 1000, activeDayCount 2, averageSpeed 26,
//          longestRide [{id:107,value:25000}], fastestRide [{id:108,value:25}],
//          movingTime 2400, activityCount 3, eddingtonNumber 2
```

(Period winners in `'0'`: Alice distance/elevation/activeDayCount/longestRide = 4 points; Bob averageSpeed/fastestRide = 2 points. Both month and week dimensions therefore give Alice 4, Bob 2.)

```ts
test('builds the nine leader rows in display order', () => {
  const leaders = buildJerseyLeaders(year);
  expect(leaders.map(row => row.jerseyName)).toEqual([ /* the nine names in JERSEYS order */ ]);
  expect(leaders[0]).toMatchObject({ leaderName: 'Alice Smith', resultText: '54.0 km' });
  expect(leaders[1]).toMatchObject({ leaderName: 'Alice Smith', resultText: '4 pts', anchor: '#monthly-points' });
  expect(leaders[2]).toMatchObject({ leaderName: 'Alice Smith', resultText: '4 pts', anchor: '#weekly-points' });
  expect(leaders[3]).toMatchObject({ leaderName: 'Alice Smith', resultText: '3500 m' });
  expect(leaders[4]).toMatchObject({ leaderName: 'Alice Smith', resultText: '50.0 km',
    rideUrl: 'https://www.strava.com/activities/101' });
  expect(leaders[5]).toMatchObject({ leaderName: 'Alice Smith', resultText: '25.6 km/h' });
  expect(leaders[6]).toMatchObject({ leaderName: 'Alice Smith', resultText: '26.0 km/h',
    rideUrl: 'https://www.strava.com/activities/102' });
  expect(leaders[7]).toMatchObject({ leaderName: 'Bob Brown', resultText: '5 days' });
  expect(leaders[8]).toMatchObject({ leaderName: 'Alice Smith', resultText: '3' });
});

test('empty container yields blank rows but keeps the points-jersey anchors', () => {
  const leaders = buildJerseyLeaders(createYearContainer(createYearContainerId(2020, 'myCode')));
  expect(leaders).toHaveLength(9);
  expect(leaders.every(row => row.leaderName === '' && row.resultText === '')).toBe(true);
  expect(leaders[1].anchor).toBe('#monthly-points');
  expect(leaders.every(row => row.rideUrl === undefined)).toBe(true);
});

test('grid totals reconcile with the jersey leader rows', () => {
  const grid = buildMonthlyPointsGrid(year);
  const leaders = buildJerseyLeaders(year);
  expect(grid.rows[0].athleteName).toBe(leaders[1].leaderName);
  expect(parseInt(leaders[1].resultText, 10)).toBe(grid.rows[0].total);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/jerseys.spec.js dist/src/leaderboard/points.spec.js`
Expected: FAIL — `buildPointsBreakdownCards` / `buildJerseyLeaders` not exported.

- [ ] **Step 3: Implement `buildPointsBreakdownCards(points: PeriodPoints)`** in `points.ts`: card order = `Total` first (title `'Total'`, no note), then the six `SCORING_METRICS` in canonical order titled via `METRIC_LABELS`, then `movingTime`, `activityCount`, `eddingtonNumber` (labels via `METRIC_LABELS`) each with `note: 'excluded from total'`. `rows` = `points[field].map(entry => ({ athleteName: entry.athlete.name, value: entry.value }))`, preserving stored order.

- [ ] **Step 4: Implement `buildJerseyLeaders(yearContainer: YearContainer)`** in `jerseys.ts`, importing formatters from `../format.js`. Nine rows in `JERSEYS` order; each row takes `jerseyName`/`dotColor`/`dotBorderColor` from the matching `JERSEYS` entry. Source and `resultText` per row:

| Row | Source (year container) | resultText | Extras |
|---|---|---|---|
| Yellow | `summary.distance[0]` | `` `${metresAsKilometres(v)} km` `` | |
| Dark Green | `points.month.total[0]` | `` `${v} pts` `` | `anchor: '#monthly-points'` |
| Light Green | `points.week.total[0]` | `` `${v} pts` `` | `anchor: '#weekly-points'` |
| Polka Dot | `summary.elevation[0]` | `` `${metresAsMetres(v)} m` `` | |
| Ironman | `summary.longestRide[0]` | `` `${metresAsKilometres(v)} km` `` | `rideUrl: https://www.strava.com/activities/<ride.id>` |
| Alley Cat | `summary.averageSpeed[0]` | `` `${metresPerSecondAsKmh(v)} km/h` `` | |
| VO2 Max | `summary.fastestRide[0]` | `` `${metresPerSecondAsKmh(v)} km/h` `` | `rideUrl` as Ironman |
| Green Warrior | `summary.activeDayCount[0]` | `` `${v} days` `` | |
| Astrophysicist | `summary.eddingtonNumber[0]` | `` `${v}` `` | |

When the source entry is absent: `leaderName: ''`, `resultText: ''`, no `rideUrl` (anchors are static and always present).

- [ ] **Step 5: Run tests to verify they pass**

Run: `cd app && npm run build && node --experimental-vm-modules ./node_modules/.bin/jest dist/src/leaderboard/jerseys.spec.js dist/src/leaderboard/points.spec.js`
Expected: PASS.

- [ ] **Step 6: Full verification and commit**

Run: `cd app && npm run lint && npm test` — expected: clean and green.

```bash
git add app/src/leaderboard/points.ts app/src/leaderboard/jerseys.ts app/src/leaderboard/points.spec.ts app/src/leaderboard/jerseys.spec.ts
git commit -m "Build points breakdown cards and jersey leader rows"
```

---

### Task 5: Wire view models and remove dead redirect routes

**Files:**
- Modify: `app/src/leaderboard/view.ts`
- Modify: `app/src/server.ts`

**Interfaces:**
- Produces (consumed by Tasks 6–7 templates):
  - `YearView` += `monthlyPoints: PointsGrid`, `weeklyPoints: PointsGrid`, `monthlyBreakdown: PointsBreakdownCard[]`, `weeklyBreakdown: PointsBreakdownCard[]`, `jerseyLeaders: JerseyLeaderRow[]` (existing fields `year`, `isActive`, `displayName`, `summary`, `points`, `next`, `previous` unchanged).
  - `PeriodView` loses `points`; gains `periodKind: 'month' | 'week'`, `pointsWon: { athleteName: string; points: number; categoriesWon: string[] }[]` (label strings), `categoryWinners: Record<string, number>` (scoring metric key → winning athlete id, only for categories with a winner).
  - `server.ts` helpers gain `eq` and `jerseyDot`.
- Consumes: Tasks 1–4 builders; `jerseyForMetric` from `./leaderboard/jerseys.js`.
- No new unit tests: the wiring is mechanical and every builder is already tested (Tasks 2–4); `view.ts`/`server.ts` pull in Firestore/env at import time and have no test precedent. Verification is build + full suite + lint + greps below.

- [ ] **Step 1: `view.ts` — extend `getYearView`** to populate the five new `YearView` fields from the already-loaded `yearContainer` (including the `createYearContainer` fallback path): `buildMonthlyPointsGrid(yearContainer)`, `buildWeeklyPointsGrid(yearContainer)`, `buildPointsBreakdownCards(yearContainer.points.month)`, `buildPointsBreakdownCards(yearContainer.points.week)`, `buildJerseyLeaders(yearContainer)`.

- [ ] **Step 2: `view.ts` — rework `getMonthView`/`getWeekView`.** From the period's `summary`: `periodKind` (`'month'`/`'week'`); `pointsWon` = `pointsWonInPeriod(summary)` mapped to `{ athleteName, points, categoriesWon: categoriesWon.map(metric => METRIC_LABELS[metric]) }`; `categoryWinners` = for each `SCORING_METRICS` entry whose summary list is non-empty, `{ [metric]: summary[metric][0].athlete.id }`. Delete the `points` field from `PeriodView` and both getters. Delete `getLatestMonthId` and `getLatestWeekId` entirely.

- [ ] **Step 3: `server.ts` — remove the dead routes.** Delete the `app.get('/leaderboard/:code/year/:year/month', ...)` and `app.get('/leaderboard/:code/year/:year/week', ...)` handlers and drop `getLatestMonthId`/`getLatestWeekId` from the `./leaderboard/view.js` import (keep `getLatestYearId`). Numbered month/week routes and the latest-year route are untouched.

- [ ] **Step 4: `server.ts` — add the two new helpers** to the `helpers` block:

```ts
eq: (a: unknown, b: unknown): boolean => a === b,
jerseyDot: (metricKey: string): { color: string; borderColor?: string } | undefined => {
  const jersey = jerseyForMetric(metricKey);
  return jersey ? { color: jersey.dotColor, borderColor: jersey.dotBorderColor } : undefined;
},
```

with `import { jerseyForMetric } from './leaderboard/jerseys.js';`.

- [ ] **Step 5: Verify**

Run: `cd app && npm run lint && npm test`
Expected: clean and green.

Run: `grep -rn "getLatestMonthId\|getLatestWeekId" app/src` → Expected: no matches.
Run: `grep -c "year/:year/month'" app/src/server.ts` → Expected: `0` (the numbered route contains `year/:year/month/:month`, so this pattern matches only the removed route).
Run: `grep -c "year/:year/week'" app/src/server.ts` → Expected: `0`.

- [ ] **Step 6: Commit**

```bash
git add app/src/leaderboard/view.ts app/src/server.ts
git commit -m "Wire view models and remove dead redirect routes"
```

---

### Task 6: Year page — points grids, breakdowns, jersey dots

**Files:**
- Modify: `app/views/year.handlebars`

**Interfaces:**
- Consumes: `YearView` fields from Task 5 (`jerseyLeaders`, `monthlyPoints`, `weeklyPoints`, `monthlyBreakdown`, `weeklyBreakdown`, plus existing `summary`, `points`, `displayName`, `next`, `previous`); `jerseyDot` helper; existing format helpers.

Restructure the page into these sections, top to bottom (page header with `displayName` + previous/next year links unchanged; bottom previous/next year nav unchanged):

- [ ] **Step 1: Jersey Leaders card — loop the rows.** Replace the nine hard-coded `<tr>` blocks with:

```handlebars
{{#each jerseyLeaders}}
<tr>
  <td><span class="jersey-dot" style="background:{{dotColor}}{{#if dotBorderColor}};border-color:{{dotBorderColor}}{{/if}}"></span>{{jerseyName}}{{#if anchor}} <a href="{{anchor}}"><i class="bi bi-chevron-down"></i></a>{{/if}}</td>
  <td>{{leaderName}}</td>
  <td>{{resultText}}{{#if rideUrl}} (<a href="{{rideUrl}}">View on Strava</a>){{/if}}</td>
</tr>
{{/each}}
```

- [ ] **Step 2: Add the Monthly Points section** immediately after the Jersey Leaders card:

```handlebars
<h2 id="monthly-points"><i class="bi bi-calendar3 me-2"></i>Monthly Points — Dark Green</h2>
{{#if monthlyPoints.rows}}
<div class="card"><div class="card-body p-0">
  <table class="table table-sm mb-0">
    <thead><tr>
      <th>Athlete</th>
      {{#each monthlyPoints.columns}}<th>{{#if url}}<a href="{{url}}">{{label}}</a>{{else}}{{label}}{{/if}}</th>{{/each}}
      <th>Total</th>
    </tr></thead>
    <tbody>
      {{#each monthlyPoints.rows}}
      <tr>
        <td>{{athleteName}}</td>
        {{#each pointsByPeriod}}<td>{{this}}</td>{{/each}}
        <td><strong>{{total}}</strong></td>
      </tr>
      {{/each}}
    </tbody>
  </table>
</div></div>
{{else}}
<p class="text-muted">No points recorded this year yet.</p>
{{/if}}
<details class="mb-3">
  <summary>Where the points came from</summary>
  <div class="row g-3 mt-1">
    {{#each monthlyBreakdown}}
    <div class="col-md-4">
      <div class="card">
        <div class="card-header">{{title}}{{#if note}} <span class="text-muted fw-normal">({{note}})</span>{{/if}}</div>
        <div class="card-body p-0">
          <table class="table mb-0">
            <thead><tr><th>Athlete</th><th>Points</th></tr></thead>
            <tbody>{{#each rows}}<tr><td>{{athleteName}}</td><td>{{value}}</td></tr>{{/each}}</tbody>
          </table>
        </div>
      </div>
    </div>
    {{/each}}
  </div>
</details>
```

(`{{this}}` renders `null` cells as empty and `0` as `0`.)

- [ ] **Step 3: Add the Weekly Points section** after it — identical shape with `id="weekly-points"`, heading `<i class="bi bi-calendar-week me-2"></i>Weekly Points — Light Green`, data from `weeklyPoints`/`weeklyBreakdown`, empty-state message `No points recorded this year yet.`, and the grid table wrapped in `<div class="table-responsive">` for horizontal scroll.

- [ ] **Step 4: Details section — add jersey dots, keep order.** Keep the existing `Details` heading and the nine cards in their current order and markup, except each card header gains its dot via the helper (the exact span markup, only for the seven mapped metrics):

```handlebars
<div class="card-header">{{#with (jerseyDot 'distance')}}<span class="jersey-dot" style="background:{{color}}{{#if borderColor}};border-color:{{borderColor}}{{/if}}"></span>{{/with}}Distance</div>
```

Metric keys per card: Distance → `distance`, Elevation → `elevation`, Moving Time → none, Activity Count → none, Active Day Count → `activeDayCount`, Eddington Number → `eddingtonNumber`, Average Speed → `averageSpeed`, Longest Ride → `longestRide`, Fastest Ride → `fastestRide`. (`jerseyDot` returns undefined for Moving Time / Activity Count, so `{{#with}}` renders nothing.)

- [ ] **Step 5: Verify**

Run: `cd app && npm run lint && npm test` — expected: clean and green (templates are not compiled by tsc; these catch regressions elsewhere).
Run: `grep -c "background:#" app/views/year.handlebars` → Expected: `0` (no colour literals).
Run: `grep -c "jerseyDot" app/views/year.handlebars` → Expected: `7`.
Run: `grep -c 'id="monthly-points"\|id="weekly-points"' app/views/year.handlebars` → Expected: `2`.

- [ ] **Step 6: Commit**

```bash
git add app/views/year.handlebars
git commit -m "Show points grids and jersey dots on the year page"
```

---

### Task 7: Month and week pages — period points, jersey dots, winner markers

**Files:**
- Modify: `app/views/period.handlebars`

**Interfaces:**
- Consumes: `PeriodView` fields from Task 5 (`periodKind`, `pointsWon`, `categoryWinners`, `summary`, `displayName`, `next`, `previous`); `jerseyDot` and `eq` helpers.

- [ ] **Step 1: Remove the Yearly Points section.** Delete the entire `<h2 ...>Yearly Points</h2>` block including its `{{#with points}}` content. The page no longer receives `points`.

- [ ] **Step 2: Add the points section** where Yearly Points was (directly under the header nav):

```handlebars
<h2 class="mb-3"><i class="bi bi-trophy me-2"></i>Points this {{periodKind}}</h2>
{{#if pointsWon}}
<div class="card"><div class="card-body p-0">
  <table class="table mb-0">
    <thead><tr><th>Athlete</th><th>Points</th><th>Won</th></tr></thead>
    <tbody>
      {{#each pointsWon}}
      <tr>
        <td>{{athleteName}}</td>
        <td>{{points}}</td>
        <td>{{#each categoriesWon}}{{this}}{{#unless @last}} · {{/unless}}{{/each}}</td>
      </tr>
      {{/each}}
    </tbody>
  </table>
</div></div>
{{else}}
<p class="text-muted">No points recorded this {{periodKind}}.</p>
{{/if}}
```

- [ ] **Step 3: Rename the details heading** from `This Period` to `Details` (keep the `bi-bar-chart` icon and classes). Keep the nine summary tables in their current order and markup.

- [ ] **Step 4: Add jersey dots** to the seven mapped metric card headers exactly as in Task 6 Step 4 (`{{#with (jerseyDot '<metric>')}}…{{/with}}` before the title), and keep the existing `(excluded from points)` notes on Moving Time / Activity Count / Eddington Number.

- [ ] **Step 5: Mark scoring-category winners.** In the six scoring tables (Distance, Elevation, Active Day Count, Average Speed, Longest Ride, Fastest Ride), after `{{this.athlete.name}}` in the athlete cell add:

```handlebars
{{#if (eq this.athlete.id @root/categoryWinners.distance)}}<i class="bi bi-trophy-fill text-warning ms-1" title="Points winner this period"></i>{{/if}}
```

substituting the matching key (`distance`, `elevation`, `activeDayCount`, `averageSpeed`, `longestRide`, `fastestRide`) per table.

- [ ] **Step 6: Verify**

Run: `cd app && npm run lint && npm test` — expected: clean and green.
Run: `grep -c "Yearly Points" app/views/period.handlebars` → Expected: `0`.
Run: `grep -c "background:#" app/views/period.handlebars` → Expected: `0`.
Run: `grep -c "jerseyDot" app/views/period.handlebars` → Expected: `7`.
Run: `grep -c "categoryWinners" app/views/period.handlebars` → Expected: `6`.

- [ ] **Step 7: Commit**

```bash
git add app/views/period.handlebars
git commit -m "Show period points and jersey dots on month and week pages"
```

---

After Task 7: run `cd app && npm run lint && npm test` one final time. Visual confirmation happens when the site is run and logged into (pages require a Firebase session, so there is no curl-able smoke test); deploy via `just deploy` when the user is ready.