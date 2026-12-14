import { test, expect } from '@jest/globals';
import { pickActivityFields } from './strava.js';
import { SummaryActivity } from './strava/index.js';

const baseActivity: SummaryActivity = {
  id: 1,
  athlete: { id: 1234 },
  distance: 10000,
  movingTime: 1200,
  name: 'test activity',
  startDate: new Date('2026-09-15T21:56:28Z'),
  totalElevationGain: 0,
  type: 'Ride',
};

test('pickActivityFields keeps the trainer flag when present', () => {
  const slim = pickActivityFields({ ...baseActivity, trainer: true });
  expect(slim.trainer).toBe(true);
});

test('pickActivityFields defaults the trainer flag to false', () => {
  const slim = pickActivityFields(baseActivity);
  expect(slim.trainer).toBe(false);
});
