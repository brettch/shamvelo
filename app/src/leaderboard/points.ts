import { PeriodSummary } from './summary.js';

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