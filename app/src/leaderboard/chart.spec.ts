import { test, expect } from '@jest/globals';
import { SlimAthlete } from '../strava.js';
import { AthleteSummary, createAthleteSummaryId } from './athlete-summary.js';
import { PeriodSummary as AthletePeriodSummary } from './period-summary.js';
import { addAthlete, create, createYearContainer, createYearContainerId } from './summary.js';
import { buildChartsData, chartsDataAsJson, ChartDefinition, ChartSeries, ChartsData } from './chart.js';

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

test('sum metrics also emit per-week increments for the tooltip', () => {
  const data = buildChartsData(year);

  expect(seriesFor(data, 'distance', 'Alice Smith').weeklyValues?.slice(0, 3)).toEqual([30.0, 24.0, 0]);
  expect(seriesFor(data, 'distance', 'Bob Brown').weeklyValues?.slice(0, 3)).toEqual([20.0, 25.0, 0]);
  // Carol joins in week 2: a week with no rides increments by zero.
  expect(seriesFor(data, 'distance', 'Carol Clark').weeklyValues?.slice(0, 3)).toEqual([0, 10.0, 0]);

  expect(seriesFor(data, 'elevation', 'Alice Smith').weeklyValues?.slice(0, 3)).toEqual([2000, 1500, 0]);
  expect(seriesFor(data, 'movingTime', 'Alice Smith').weeklyValues?.slice(0, 3)).toEqual([1.0, 1.11, 0]);
  expect(seriesFor(data, 'movingTime', 'Carol Clark').weeklyValues?.slice(0, 3)).toEqual([0, 0.56, 0]);
  expect(seriesFor(data, 'activityCount', 'Alice Smith').weeklyValues?.slice(0, 3)).toEqual([2, 3, 0]);
  expect(seriesFor(data, 'activeDayCount', 'Alice Smith').weeklyValues?.slice(0, 3)).toEqual([2, 2, 0]);

  expect(seriesFor(data, 'totalPoints', 'Alice Smith').weeklyValues?.slice(0, 3)).toEqual([4, 3, 0]);
  expect(seriesFor(data, 'totalPoints', 'Bob Brown').weeklyValues?.slice(0, 3)).toEqual([2, 3, 0]);
  expect(seriesFor(data, 'totalPoints', 'Carol Clark').weeklyValues?.slice(0, 3)).toEqual([0, 0, 0]);
});

test('speed and record charts do not emit weekly values', () => {
  const data = buildChartsData(year);
  expect(seriesFor(data, 'averageSpeed', 'Alice Smith').weeklyValues).toBeUndefined();
  expect(seriesFor(data, 'longestRide', 'Alice Smith').weeklyValues).toBeUndefined();
  expect(seriesFor(data, 'fastestRide', 'Bob Brown').weeklyValues).toBeUndefined();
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