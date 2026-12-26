import { PeriodSummary } from './summary.js';

export interface JerseyInfo {
  code: string,
  name: string,
  dotColor: string,
  dotBorderColor?: string,
  metricKey?: keyof PeriodSummary,
  pointsBasis?: 'month' | 'week',
}

export const JERSEYS: JerseyInfo[] = [
  { code: 'yellow', name: 'Yellow', dotColor: '#f5c518', metricKey: 'distance' },
  { code: 'dark-green', name: 'Dark Green (Monthly Points)', dotColor: '#1b6b2e', pointsBasis: 'month' },
  { code: 'light-green', name: 'Light Green (Weekly Points)', dotColor: '#4caf50', pointsBasis: 'week' },
  { code: 'polka-dot', name: 'Polka Dot', dotColor: '#fff', dotBorderColor: '#ccc', metricKey: 'elevation' },
  { code: 'ironman', name: 'Ironman (Longest Ride)', dotColor: '#6c757d', metricKey: 'longestRide' },
  { code: 'alley-cat', name: 'Alley Cat (Fastest Average)', dotColor: '#0d6efd', metricKey: 'averageSpeed' },
  { code: 'vo2-max', name: 'VO2 Max (Fastest Average For Single Ride Over 10km)', dotColor: '#dc3545', metricKey: 'fastestRide' },
  { code: 'green-warrior', name: 'Green Warrior (Most Number Of Days Ridden)', dotColor: '#2d8a4e', metricKey: 'activeDayCount' },
  { code: 'astrophysicist', name: 'Astrophysicist (Highest Eddington Number)', dotColor: '#6f42c1', metricKey: 'eddingtonNumber' },
];

export function jerseyForMetric(metricKey: string): JerseyInfo | undefined {
  return JERSEYS.find(jersey => jersey.metricKey === metricKey);
}