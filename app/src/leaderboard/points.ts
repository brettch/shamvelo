import { format, getISOWeek } from 'date-fns';
import { AthleteScore, PeriodContainer, PeriodPoints, PeriodSummary, YearContainer } from './summary.js';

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

export function pointsWonInPeriod(summary: PeriodSummary): PeriodPointsWon[] {
  const winsByAthlete = new Map<number, PeriodPointsWon>();

  for (const metric of SCORING_METRICS) {
    const rankings = summary[metric];
    if (rankings.length === 0) {
      continue;
    }
    // The same rule summary.ts uses to compute stored yearly points: the
    // index-0 entry of each category list is the period's winner.
    const winner = rankings[0];
    const existing = winsByAthlete.get(winner.athlete.id);
    if (existing) {
      existing.points += 1;
      existing.categoriesWon.push(metric);
    } else {
      winsByAthlete.set(winner.athlete.id, {
        athleteId: winner.athlete.id,
        athleteName: winner.athlete.name,
        points: 1,
        categoriesWon: [metric],
      });
    }
  }

  return Array.from(winsByAthlete.values()).sort(
    (a, b) => b.points - a.points || a.athleteName.localeCompare(b.athleteName)
  );
}

export interface PointsGridColumn {
  label: string,
  url?: string,
}

export interface PointsGridRow {
  athleteName: string,
  pointsByPeriod: (number | null)[],
  total: number,
}

export interface PointsGrid {
  columns: PointsGridColumn[],
  rows: PointsGridRow[],
}

function buildPointsGrid(
  points: PeriodPoints,
  periodKeys: number[],
  containerFor: (key: number) => PeriodContainer | undefined,
  labelFor: (key: number) => string,
  urlFor: (key: number) => string,
): PointsGrid {
  const columns = periodKeys.map(key => {
    const column: PointsGridColumn = { label: labelFor(key) };
    if (containerFor(key)) {
      column.url = urlFor(key);
    }
    return column;
  });

  const rows = points.total.map(entry => ({
    athleteName: entry.athlete.name,
    pointsByPeriod: periodKeys.map(key => {
      const container = containerFor(key);
      if (!container) {
        return null;
      }
      return pointsWonInPeriod(container.summary).find(pw => pw.athleteId === entry.athlete.id)?.points ?? 0;
    }),
    total: entry.value,
  }));

  return { columns, rows };
}

export function buildMonthlyPointsGrid(yearContainer: YearContainer): PointsGrid {
  const year = yearContainer.id.year;
  return buildPointsGrid(
    yearContainer.points.month,
    Array.from({ length: 12 }, (_, month) => month),
    month => yearContainer.month[month],
    month => format(new Date(year, month, 1), 'MMM'),
    month => `./${year}/month/${month}`,
  );
}

export function buildWeeklyPointsGrid(yearContainer: YearContainer): PointsGrid {
  const year = yearContainer.id.year;
  // December 28th always falls in the last ISO week of its year.
  const weekCount = getISOWeek(new Date(year, 11, 28));
  return buildPointsGrid(
    yearContainer.points.week,
    Array.from({ length: weekCount }, (_, index) => index + 1),
    week => yearContainer.week[week],
    week => `W${week}`,
    week => `./${year}/week/${week}`,
  );
}

export interface PointsBreakdownCardRow {
  athleteName: string,
  value: number,
}

export interface PointsBreakdownCard {
  title: string,
  note?: string,
  rows: PointsBreakdownCardRow[],
}

const NON_SCORING_METRICS = ['movingTime', 'activityCount', 'eddingtonNumber'] as const;

export function buildPointsBreakdownCards(points: PeriodPoints): PointsBreakdownCard[] {
  const rowsFor = (scores: AthleteScore[]): PointsBreakdownCardRow[] =>
    scores.map(score => ({ athleteName: score.athlete.name, value: score.value }));

  return [
    { title: 'Total', rows: rowsFor(points.total) },
    ...SCORING_METRICS.map(metric => ({
      title: METRIC_LABELS[metric],
      rows: rowsFor(points[metric]),
    })),
    ...NON_SCORING_METRICS.map(metric => ({
      title: METRIC_LABELS[metric],
      note: 'excluded from total',
      rows: rowsFor(points[metric]),
    })),
  ];
}