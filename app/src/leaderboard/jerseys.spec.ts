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