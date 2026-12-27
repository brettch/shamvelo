import { getISOWeek } from 'date-fns';
import { pointsWonInPeriod } from './points.js';
import { createPeriodContainer, PeriodSummary, YearContainer } from './summary.js';

export interface ChartSeries {
  athleteId: number,
  athleteName: string,
  values: (number | null)[],
  // Per-week increments for sum metrics (zero for weeks with no rides);
  // absent for speed and record charts. Powers the "this week" tooltip line.
  weeklyValues?: number[],
}

export interface ChartDefinition {
  metric: string,
  label: string,
  unit: string,
  stepped: boolean,
  series: ChartSeries[],
}

export interface ChartsData {
  labels: string[],
  charts: ChartDefinition[],
}

// Sum metrics are accumulated as raw values across weeks and carried forward
// for athletes who are absent in later weeks.
const SUM_METRICS = ['distance', 'elevation', 'movingTime', 'activityCount', 'activeDayCount'] as const;
type SumMetric = typeof SUM_METRICS[number];

// The chartable metrics in page order. Raw values stay in their source units
// (metres, seconds, m/s) until converted at emit time.
const CHART_METRICS = [
  { metric: 'distance', label: 'Distance', unit: 'km', stepped: false },
  { metric: 'elevation', label: 'Elevation', unit: 'm', stepped: false },
  { metric: 'movingTime', label: 'Moving Time', unit: 'hours', stepped: false },
  { metric: 'activityCount', label: 'Activity Count', unit: 'count', stepped: false },
  { metric: 'activeDayCount', label: 'Active Day Count', unit: 'count', stepped: false },
  { metric: 'averageSpeed', label: 'Average Speed', unit: 'km/h', stepped: false },
  { metric: 'longestRide', label: 'Longest Ride', unit: 'km', stepped: true },
  { metric: 'fastestRide', label: 'Fastest Ride', unit: 'km/h', stepped: true },
  { metric: 'totalPoints', label: 'Total Points', unit: 'points', stepped: false },
] as const;

type ChartMetric = typeof CHART_METRICS[number]['metric'];

// Every metric list in a week summary, used to collect the athlete union.
const ALL_SUMMARY_FIELDS = [
  'distance', 'elevation', 'movingTime', 'activityCount', 'activeDayCount',
  'averageSpeed', 'eddingtonNumber', 'longestRide', 'fastestRide',
] as const;

interface RawTotals {
  sumTotals: Record<SumMetric, Map<number, number>>,
  distanceTotals: Map<number, number>,
  movingTimeTotals: Map<number, number>,
  longestBest: Map<number, number>,
  fastestBest: Map<number, number>,
  pointTotals: Map<number, number>,
}

interface ChartAthlete {
  athleteId: number,
  athleteName: string,
}

interface WeekIncrements {
  sumIncrements: Record<SumMetric, Map<number, number>>,
  pointIncrements: Map<number, number>,
}

interface BuildingSeries {
  metric: ChartMetric,
  weekly: 'sum' | 'points' | undefined,
  series: ChartSeries,
}

// Sum metrics (plus total points) carry per-week increments for the tooltip;
// speed and record charts do not.
function weeklyIncrementKind(metric: ChartMetric): 'sum' | 'points' | undefined {
  if (metric === 'totalPoints') {
    return 'points';
  }
  return (SUM_METRICS as readonly string[]).includes(metric) ? 'sum' : undefined;
}

export function buildChartsData(yearContainer: YearContainer): ChartsData {
  // December 28th always falls in the last ISO week of its year.
  const weekCount = getISOWeek(new Date(yearContainer.id.year, 11, 28));
  const labels = Array.from({ length: weekCount }, (_, index) => `W${index + 1}`);

  const athletes = collectAthletes(yearContainer, weekCount);
  const totals = createRawTotals();

  // One ChartSeries per metric per athlete; every week appends one value to
  // each as the raw accumulators advance.
  const building: BuildingSeries[] = [];
  for (const { metric } of CHART_METRICS) {
    const weekly = weeklyIncrementKind(metric);
    for (const { athleteId, athleteName } of athletes) {
      const series: ChartSeries = { athleteId, athleteName, values: [] };
      if (weekly) {
        series.weeklyValues = [];
      }
      building.push({ metric, weekly, series });
    }
  }

  for (let week = 1; week <= weekCount; week++) {
    const summary = yearContainer.week[week]?.summary ?? createPeriodContainer().summary;
    const increments = accumulateWeek(totals, summary);

    for (const { metric, weekly, series } of building) {
      series.values.push(emitValue(metric, totals, series.athleteId));
      if (weekly && series.weeklyValues) {
        const rawIncrement = weekly === 'points'
          ? (increments.pointIncrements.get(series.athleteId) ?? 0)
          // weekly === 'sum' means the metric is one of SUM_METRICS.
          : (increments.sumIncrements[metric as SumMetric].get(series.athleteId) ?? 0);
        series.weeklyValues.push(convert(metric, rawIncrement));
      }
    }
  }

  const charts: ChartDefinition[] = CHART_METRICS.map(({ metric, label, unit, stepped }) => ({
    metric,
    label,
    unit,
    stepped,
    series: building.filter(entry => entry.metric === metric).map(entry => entry.series),
  }));

  return { labels, charts };
}

// Athletes whose names may be embedded in a <script> tag must not be able to
// terminate it, so angle brackets are escaped as unicode sequences.
export function chartsDataAsJson(data: ChartsData): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function collectAthletes(yearContainer: YearContainer, weekCount: number): ChartAthlete[] {
  const athletes = new Map<number, string>();
  for (let week = 1; week <= weekCount; week++) {
    const summary = yearContainer.week[week]?.summary;
    if (!summary) {
      continue;
    }
    for (const field of ALL_SUMMARY_FIELDS) {
      for (const score of summary[field]) {
        athletes.set(score.athlete.id, score.athlete.name);
      }
    }
  }
  return Array
    .from(athletes, ([athleteId, athleteName]) => ({ athleteId, athleteName }))
    .sort((a, b) => a.athleteName.localeCompare(b.athleteName));
}

function createRawTotals(): RawTotals {
  return {
    sumTotals: {
      distance: new Map(),
      elevation: new Map(),
      movingTime: new Map(),
      activityCount: new Map(),
      activeDayCount: new Map(),
    },
    distanceTotals: new Map(),
    movingTimeTotals: new Map(),
    longestBest: new Map(),
    fastestBest: new Map(),
    pointTotals: new Map(),
  };
}

function accumulateWeek(totals: RawTotals, summary: PeriodSummary): WeekIncrements {
  const increments: WeekIncrements = {
    sumIncrements: {
      distance: new Map(),
      elevation: new Map(),
      movingTime: new Map(),
      activityCount: new Map(),
      activeDayCount: new Map(),
    },
    pointIncrements: new Map(),
  };

  for (const metric of SUM_METRICS) {
    const weekTotals = totals.sumTotals[metric];
    const weekIncrements = increments.sumIncrements[metric];
    for (const score of summary[metric]) {
      weekTotals.set(score.athlete.id, (weekTotals.get(score.athlete.id) ?? 0) + score.value);
      weekIncrements.set(score.athlete.id, (weekIncrements.get(score.athlete.id) ?? 0) + score.value);
    }
  }

  // Cumulative average speed: keep raw distance and time separately so the
  // ratio can be recomputed over the whole season.
  for (const score of summary.distance) {
    totals.distanceTotals.set(score.athlete.id, (totals.distanceTotals.get(score.athlete.id) ?? 0) + score.value);
  }
  for (const score of summary.movingTime) {
    totals.movingTimeTotals.set(score.athlete.id, (totals.movingTimeTotals.get(score.athlete.id) ?? 0) + score.value);
  }

  // Ride records are running maxima.
  for (const ride of summary.longestRide) {
    totals.longestBest.set(ride.athlete.id, Math.max(totals.longestBest.get(ride.athlete.id) ?? -Infinity, ride.value));
  }
  for (const ride of summary.fastestRide) {
    totals.fastestBest.set(ride.athlete.id, Math.max(totals.fastestBest.get(ride.athlete.id) ?? -Infinity, ride.value));
  }

  for (const won of pointsWonInPeriod(summary)) {
    totals.pointTotals.set(won.athleteId, (totals.pointTotals.get(won.athleteId) ?? 0) + won.points);
    increments.pointIncrements.set(won.athleteId, (increments.pointIncrements.get(won.athleteId) ?? 0) + won.points);
  }

  return increments;
}

function emitValue(metric: ChartMetric, totals: RawTotals, athleteId: number): number | null {
  switch (metric) {
    case 'averageSpeed': {
      const movingTime = totals.movingTimeTotals.get(athleteId) ?? 0;
      if (movingTime <= 0) {
        return null;
      }
      return convert('averageSpeed', (totals.distanceTotals.get(athleteId) ?? 0) / movingTime);
    }
    case 'longestRide': {
      const best = totals.longestBest.get(athleteId);
      return best === undefined ? null : convert('longestRide', best);
    }
    case 'fastestRide': {
      const best = totals.fastestBest.get(athleteId);
      return best === undefined ? null : convert('fastestRide', best);
    }
    case 'totalPoints':
      return convert('totalPoints', totals.pointTotals.get(athleteId) ?? 0);
    default:
      return convert(metric, totals.sumTotals[metric].get(athleteId) ?? 0);
  }
}

function convert(metric: ChartMetric, raw: number): number {
  switch (metric) {
    case 'distance':
    case 'longestRide':
      return round(raw / 1000, 1);
    case 'elevation':
      return round(raw, 0);
    case 'movingTime':
      return round(raw / 3600, 2);
    case 'averageSpeed':
    case 'fastestRide':
      return round(raw * 3.6, 1);
    case 'activityCount':
    case 'activeDayCount':
    case 'totalPoints':
      return round(raw, 0);
  }
}

function round(value: number, decimalPlaces: number): number {
  return Number(value.toFixed(decimalPlaces));
}