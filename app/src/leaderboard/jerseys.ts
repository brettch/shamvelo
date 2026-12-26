import { metresAsKilometres, metresAsMetres, metresPerSecondAsKmh } from '../format.js';
import { PeriodSummary, YearContainer } from './summary.js';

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

export interface JerseyLeaderRow {
  jerseyName: string,
  dotColor: string,
  dotBorderColor?: string,
  leaderName: string,
  resultText: string,
  rideUrl?: string,
  anchor?: string,
}

function buildLeaderRow(
  jersey: JerseyInfo,
  source: { value: number; athlete: { name: string } } | undefined,
  resultText: (value: number) => string,
  ride?: { id: number },
): JerseyLeaderRow {
  const row: JerseyLeaderRow = {
    jerseyName: jersey.name,
    dotColor: jersey.dotColor,
    leaderName: source?.athlete.name ?? '',
    resultText: source ? resultText(source.value) : '',
  };
  if (jersey.dotBorderColor) {
    row.dotBorderColor = jersey.dotBorderColor;
  }
  if (jersey.pointsBasis) {
    row.anchor = jersey.pointsBasis === 'month' ? '#monthly-points' : '#weekly-points';
  }
  if (ride) {
    row.rideUrl = `https://www.strava.com/activities/${ride.id}`;
  }
  return row;
}

export function buildJerseyLeaders(yearContainer: YearContainer): JerseyLeaderRow[] {
  const { summary, points } = yearContainer;

  const jerseyFor = (code: string): JerseyInfo => {
    const jersey = JERSEYS.find(candidate => candidate.code === code);
    if (!jersey) {
      throw new Error(`Unknown jersey code: ${code}`);
    }
    return jersey;
  };

  const longestRide = summary.longestRide[0];
  const fastestRide = summary.fastestRide[0];

  return [
    buildLeaderRow(jerseyFor('yellow'), summary.distance[0], value => `${metresAsKilometres(value)} km`),
    buildLeaderRow(jerseyFor('dark-green'), points.month.total[0], value => `${value} pts`),
    buildLeaderRow(jerseyFor('light-green'), points.week.total[0], value => `${value} pts`),
    buildLeaderRow(jerseyFor('polka-dot'), summary.elevation[0], value => `${metresAsMetres(value)} m`),
    buildLeaderRow(jerseyFor('ironman'), longestRide, value => `${metresAsKilometres(value)} km`, longestRide?.ride),
    buildLeaderRow(jerseyFor('alley-cat'), summary.averageSpeed[0], value => `${metresPerSecondAsKmh(value)} km/h`),
    buildLeaderRow(jerseyFor('vo2-max'), fastestRide, value => `${metresPerSecondAsKmh(value)} km/h`, fastestRide?.ride),
    buildLeaderRow(jerseyFor('green-warrior'), summary.activeDayCount[0], value => `${value} days`),
    buildLeaderRow(jerseyFor('astrophysicist'), summary.eddingtonNumber[0], value => `${value}`),
  ];
}