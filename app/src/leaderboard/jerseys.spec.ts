import { test, expect } from '@jest/globals';
import { SlimAthlete } from '../strava.js';
import { AthleteSummary, createAthleteSummaryId } from './athlete-summary.js';
import { PeriodSummary as AthletePeriodSummary } from './period-summary.js';
import { addAthlete, create, createYearContainer, createYearContainerId } from './summary.js';
import { buildMonthlyPointsGrid } from './points.js';
import { buildJerseyLeaders, JERSEYS, jerseyForMetric } from './jerseys.js';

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

// Leader-rows fixture: one shared period ('0' = week '1') plus distinct
// year summaries. Ride values are metres/second, as period-summary.ts stores
// them (fastestRide value = distance / movingTime).

const aliceJanuary: AthletePeriodSummary = {
  distance: 30000,
  elevation: 2000,
  movingTime: 1200,
  activityCount: 2,
  averageSpeed: 25,
  activeDays: {},
  activeDayCount: 3,
  eddingtonNumber: 1,
  longestRide: [{ id: 103, name: 'alice-long-jan', value: 30000 }],
  fastestRide: [{ id: 104, name: 'alice-fast-jan', value: 7.0 }],
};

const bobJanuary: AthletePeriodSummary = {
  distance: 20000,
  elevation: 1000,
  movingTime: 2400,
  activityCount: 3,
  averageSpeed: 26,
  activeDays: {},
  activeDayCount: 2,
  eddingtonNumber: 2,
  longestRide: [{ id: 107, name: 'bob-long-jan', value: 25000 }],
  fastestRide: [{ id: 108, name: 'bob-fast-jan', value: 7.2 }],
};

const aliceYear: AthletePeriodSummary = {
  distance: 54000,
  elevation: 3500,
  movingTime: 7600,
  activityCount: 5,
  averageSpeed: 54000 / 7600,
  activeDays: {},
  activeDayCount: 4,
  eddingtonNumber: 3,
  longestRide: [{ id: 101, name: 'alice-long-year', value: 50000 }],
  fastestRide: [{ id: 102, name: 'alice-fast-year', value: 8 }],
};

const bobYear: AthletePeriodSummary = {
  distance: 45000,
  elevation: 2400,
  movingTime: 12200,
  activityCount: 6,
  averageSpeed: 45000 / 12200,
  activeDays: {},
  activeDayCount: 5,
  eddingtonNumber: 2,
  longestRide: [{ id: 105, name: 'bob-long-year', value: 45000 }],
  fastestRide: [{ id: 106, name: 'bob-fast-year', value: 7.5 }],
};

const alicePeriod = { summary: aliceJanuary };
const bobPeriod = { summary: bobJanuary };

const aliceSummary: AthleteSummary = {
  id: createAthleteSummaryId(1, 'myCode'),
  year: {
    '2020': {
      summary: aliceYear,
      month: { '0': alicePeriod },
      week: { '1': alicePeriod },
    },
  },
};

const bobSummary: AthleteSummary = {
  id: createAthleteSummaryId(2, 'myCode'),
  year: {
    '2020': {
      summary: bobYear,
      month: { '0': bobPeriod },
      week: { '1': bobPeriod },
    },
  },
};

const year = [
  { athlete: { id: 1, firstname: 'Alice', lastname: 'Smith' } as SlimAthlete, summary: aliceSummary },
  { athlete: { id: 2, firstname: 'Bob', lastname: 'Brown' } as SlimAthlete, summary: bobSummary },
].reduce((merged, { athlete, summary }) => addAthlete(merged, summary, athlete), create('myCode')).year['2020'];

test('builds the nine leader rows in display order', () => {
  const leaders = buildJerseyLeaders(year);
  expect(leaders.map(row => row.jerseyName)).toEqual([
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
  expect(leaders[0]).toMatchObject({ leaderName: 'Alice Smith', resultText: '54.0 km' });
  expect(leaders[1]).toMatchObject({ leaderName: 'Alice Smith', resultText: '4 pts', anchor: '#monthly-points' });
  expect(leaders[2]).toMatchObject({ leaderName: 'Alice Smith', resultText: '4 pts', anchor: '#weekly-points' });
  expect(leaders[3]).toMatchObject({ leaderName: 'Alice Smith', resultText: '3500 m' });
  expect(leaders[4]).toMatchObject({
    leaderName: 'Alice Smith',
    resultText: '50.0 km',
    rideUrl: 'https://www.strava.com/activities/101',
  });
  // Alley Cat: year averageSpeed 54000/7600 m/s = 25.6 km/h.
  expect(leaders[5]).toMatchObject({ leaderName: 'Alice Smith', resultText: '25.6 km/h' });
  // VO2 Max: year fastestRide 8 m/s = 28.8 km/h.
  expect(leaders[6]).toMatchObject({
    leaderName: 'Alice Smith',
    resultText: '28.8 km/h',
    rideUrl: 'https://www.strava.com/activities/102',
  });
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