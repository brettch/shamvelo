import { test, expect } from '@jest/globals';
import { SlimAthlete } from '../strava.js';
import { AthleteSummary, createAthleteSummaryId } from './athlete-summary.js';
import { PeriodSummary as AthletePeriodSummary } from './period-summary.js';
import { addAthlete, create, createYearContainer, createYearContainerId, PeriodSummary } from './summary.js';
import { buildMonthlyPointsGrid, buildPointsBreakdownCards, buildWeeklyPointsGrid, pointsWonInPeriod, SCORING_METRICS } from './points.js';

const leaderboardCode = 'myCode';

const alice: SlimAthlete = { id: 1, firstname: 'Alice', lastname: 'Smith' };
const bob: SlimAthlete = { id: 2, firstname: 'Bob', lastname: 'Brown' };

const aliceJanuary: AthletePeriodSummary = {
  distance: 30000,
  elevation: 2000,
  movingTime: 3600,
  activityCount: 2,
  averageSpeed: 25,
  activeDays: {},
  activeDayCount: 2,
  eddingtonNumber: 1,
  longestRide: [{ id: 101, name: 'alice-long-jan', value: 50000 }],
  fastestRide: [{ id: 102, name: 'alice-fast-jan', value: 24 }],
};

const aliceFebruary: AthletePeriodSummary = {
  distance: 24000,
  elevation: 1500,
  movingTime: 4000,
  activityCount: 3,
  averageSpeed: 27,
  activeDays: {},
  activeDayCount: 2,
  eddingtonNumber: 2,
  longestRide: [{ id: 105, name: 'alice-long-feb', value: 44000 }],
  fastestRide: [{ id: 106, name: 'alice-fast-feb', value: 26 }],
};

const bobJanuary: AthletePeriodSummary = {
  distance: 20000,
  elevation: 1000,
  movingTime: 7200,
  activityCount: 3,
  averageSpeed: 26,
  activeDays: {},
  activeDayCount: 1,
  eddingtonNumber: 2,
  longestRide: [{ id: 103, name: 'bob-long-jan', value: 40000 }],
  fastestRide: [{ id: 104, name: 'bob-fast-jan', value: 25 }],
};

const bobFebruary: AthletePeriodSummary = {
  distance: 25000,
  elevation: 1400,
  movingTime: 5000,
  activityCount: 2,
  averageSpeed: 24,
  activeDays: {},
  activeDayCount: 3,
  eddingtonNumber: 1,
  longestRide: [{ id: 107, name: 'bob-long-feb', value: 45000 }],
  fastestRide: [{ id: 108, name: 'bob-fast-feb', value: 23 }],
};

const aliceSummary: AthleteSummary = {
  id: createAthleteSummaryId(alice.id, leaderboardCode),
  year: {
    '2020': {
      summary: aliceFebruary,
      month: { '0': { summary: aliceJanuary }, '1': { summary: aliceFebruary } },
      week: { '1': { summary: aliceJanuary }, '2': { summary: aliceFebruary } },
    },
  },
};

const bobSummary: AthleteSummary = {
  id: createAthleteSummaryId(bob.id, leaderboardCode),
  year: {
    '2020': {
      summary: bobFebruary,
      month: { '0': { summary: bobJanuary }, '1': { summary: bobFebruary } },
      week: { '1': { summary: bobJanuary }, '2': { summary: bobFebruary } },
    },
  },
};

const leaderboard = [
  { athlete: alice, summary: aliceSummary },
  { athlete: bob, summary: bobSummary },
].reduce((merged, { athlete, summary }) => addAthlete(merged, summary, athlete), create(leaderboardCode));

const year = leaderboard.year['2020'];

// A leaderboard summary in which one athlete leads all nine categories.
const soloRider: PeriodSummary = {
  distance: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' } }],
  elevation: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' } }],
  movingTime: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' } }],
  activityCount: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' } }],
  activeDayCount: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' } }],
  eddingtonNumber: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' } }],
  averageSpeed: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' } }],
  longestRide: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' }, ride: { id: 1, name: 'solo ride' } }],
  fastestRide: [{ value: 1, athlete: { id: 3, name: 'Solo Rider' }, ride: { id: 1, name: 'solo ride' } }],
};

test('awards one point per scoring category won, sorted by points then name', () => {
  // January winners: distance Alice, elevation Alice, activeDayCount Alice,
  // longestRide Alice; averageSpeed Bob, fastestRide Bob.
  // (Bob also leads movingTime/activityCount/eddingtonNumber — non-scoring.)
  expect(pointsWonInPeriod(year.month['0'].summary)).toEqual([
    {
      athleteId: 1,
      athleteName: 'Alice Smith',
      points: 4,
      categoriesWon: ['distance', 'elevation', 'activeDayCount', 'longestRide'],
    },
    {
      athleteId: 2,
      athleteName: 'Bob Brown',
      points: 2,
      categoriesWon: ['averageSpeed', 'fastestRide'],
    },
  ]);
});

test('ignores the three non-scoring categories', () => {
  const won = pointsWonInPeriod(soloRider);
  expect(won.map(pw => pw.points)).toEqual([6]);
  expect(won[0].categoriesWon).toEqual(
    ['distance', 'elevation', 'activeDayCount', 'averageSpeed', 'longestRide', 'fastestRide']);
});

test('returns an empty array for an empty summary', () => {
  const empty: PeriodSummary = {
    activityCount: [],
    activeDayCount: [],
    averageSpeed: [],
    distance: [],
    eddingtonNumber: [],
    elevation: [],
    fastestRide: [],
    longestRide: [],
    movingTime: [],
  };
  expect(pointsWonInPeriod(empty)).toEqual([]);
});

test('sorts equal point totals by athlete name', () => {
  // February: Alice wins elevation/averageSpeed/fastestRide,
  // Bob wins distance/activeDayCount/longestRide — 3 points each.
  expect(pointsWonInPeriod(year.month['1'].summary).map(pw => pw.athleteName))
    .toEqual(['Alice Smith', 'Bob Brown']);
});

test('reconciles derived per-period points with stored yearly points', () => {
  const dimensions = [
    { periods: [year.month['0'].summary, year.month['1'].summary], points: year.points.month },
    { periods: [year.week['1'].summary, year.week['2'].summary], points: year.points.week },
  ];

  for (const { periods, points } of dimensions) {
    const derived = periods.map(summary => pointsWonInPeriod(summary));

    // 1. Per athlete: the sum of per-period points equals the stored total
    //    (Alice 7, Bob 5).
    for (const athlete of [alice, bob]) {
      const derivedTotal = derived
        .map(period => period.find(pw => pw.athleteId === athlete.id)?.points ?? 0)
        .reduce((sum, n) => sum + n, 0);
      expect(points.total.find(t => t.athlete.id === athlete.id)?.value ?? 0).toBe(derivedTotal);
    }
    expect(points.total.find(t => t.athlete.id === alice.id)?.value).toBe(7);
    expect(points.total.find(t => t.athlete.id === bob.id)?.value).toBe(5);

    // 2. Per scoring metric: the number of periods won equals the stored
    //    per-category value (e.g. elevation: Alice 2, Bob 0).
    for (const metric of SCORING_METRICS) {
      for (const athlete of [alice, bob]) {
        const derivedWins = derived.filter(period =>
          period.some(pw => pw.athleteId === athlete.id && pw.categoriesWon.includes(metric))).length;
        expect(points[metric].find(t => t.athlete.id === athlete.id)?.value ?? 0).toBe(derivedWins);
      }
    }
  }
});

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