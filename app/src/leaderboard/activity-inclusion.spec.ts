import { test, expect, describe } from '@jest/globals';
import { isRealRide, isVirtualRide, isAnyRide } from './activity-inclusion.js';
import { SlimActivity } from '../strava.js';

function activity(overrides: Partial<SlimActivity> = {}): SlimActivity {
  return {
    id: 1,
    athlete: { id: 1234 },
    distance: 10000,
    movingTime: 1200,
    name: 'test activity',
    startDate: new Date('2026-09-15T21:56:28Z'),
    totalElevationGain: 0,
    type: 'Ride',
    ...overrides,
  };
}

describe('isVirtualRide', () => {
  test('includes VirtualRide activities', () => {
    expect(isVirtualRide(activity({ type: 'VirtualRide' }))).toBe(true);
  });

  test('includes rides recorded on an indoor trainer', () => {
    expect(isVirtualRide(activity({ trainer: true }))).toBe(true);
  });

  test('excludes plain rides', () => {
    expect(isVirtualRide(activity())).toBe(false);
  });

  test('excludes rides without the trainer field (legacy activities)', () => {
    expect(isVirtualRide(activity({ trainer: undefined }))).toBe(false);
  });

  test('excludes non-ride activities even when flagged as trainer', () => {
    // The trainer flag reclassifies rides as virtual; it must not pull gym
    // sessions (WeightTraining, Workout, ...) onto the cycling leaderboards.
    expect(isVirtualRide(activity({ type: 'WeightTraining', trainer: true }))).toBe(false);
    expect(isVirtualRide(activity({ type: 'Workout', trainer: true }))).toBe(false);
  });
});

describe('isRealRide', () => {
  test('includes rides not recorded on a trainer', () => {
    expect(isRealRide(activity())).toBe(true);
  });

  test('includes rides without the trainer field (legacy activities)', () => {
    expect(isRealRide(activity({ trainer: undefined }))).toBe(true);
  });

  test('excludes rides recorded on an indoor trainer', () => {
    expect(isRealRide(activity({ trainer: true }))).toBe(false);
  });

  test('excludes VirtualRide activities', () => {
    expect(isRealRide(activity({ type: 'VirtualRide' }))).toBe(false);
  });
});

describe('isAnyRide', () => {
  test('includes rides', () => {
    expect(isAnyRide(activity())).toBe(true);
  });

  test('includes VirtualRide activities', () => {
    expect(isAnyRide(activity({ type: 'VirtualRide' }))).toBe(true);
  });

  test('includes rides recorded on an indoor trainer', () => {
    expect(isAnyRide(activity({ trainer: true }))).toBe(true);
  });

  test('excludes other activity types', () => {
    expect(isAnyRide(activity({ type: 'Run' }))).toBe(false);
  });
});
