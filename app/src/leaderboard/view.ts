import { createLeaderboardPersist } from "../db/leaderboard.js";
import { createFirestore } from "../db/persist.js";
import { PeriodSummary, YearPoints, createPeriodContainer, createYearContainer, createYearContainerId } from "./summary.js";
import { buildJerseyLeaders, JerseyLeaderRow } from "./jerseys.js";
import { buildMonthlyPointsGrid, buildPointsBreakdownCards, buildWeeklyPointsGrid, METRIC_LABELS, PointsBreakdownCard, PointsGrid, pointsWonInPeriod, SCORING_METRICS } from "./points.js";
import { addWeeks, format, isThisISOWeek, setISOWeek } from 'date-fns';
import { buildChartsData, chartsDataAsJson } from './chart.js';

const firestore = createFirestore();
const leaderboardPersist = createLeaderboardPersist(firestore);

interface YearView {
  year: number;
  isActive: boolean;
  displayName: string;
  summary: PeriodSummary;
  points: YearPoints;
  monthlyPoints: PointsGrid;
  weeklyPoints: PointsGrid;
  monthlyBreakdown: PointsBreakdownCard[];
  weeklyBreakdown: PointsBreakdownCard[];
  jerseyLeaders: JerseyLeaderRow[];
  next: number | undefined;
  previous: number | undefined;
  chartsJson: string;
}

export async function getLatestYearId(): Promise<number> {
  return (await leaderboardPersist.getLatest()).id.year;
}

export async function getYearView(leaderboardCode: string, year: number): Promise<YearView> {
  const yearContainer = (
    await leaderboardPersist.getIfExists(createYearContainerId(year, leaderboardCode))) ||
    createYearContainer(createYearContainerId(year, leaderboardCode));
  const now = new Date();
  const isActive = year === now.getFullYear();

  return {
    year,
    isActive,
    displayName: year.toString(),
    summary: yearContainer.summary,
    points: yearContainer.points,
    monthlyPoints: buildMonthlyPointsGrid(yearContainer),
    weeklyPoints: buildWeeklyPointsGrid(yearContainer),
    monthlyBreakdown: buildPointsBreakdownCards(yearContainer.points.month),
    weeklyBreakdown: buildPointsBreakdownCards(yearContainer.points.week),
    jerseyLeaders: buildJerseyLeaders(yearContainer),
    next: isActive ? undefined : year + 1,
    previous: year - 1,
    chartsJson: chartsDataAsJson(buildChartsData(yearContainer)),
  }
}

interface PeriodPointsWonView {
  athleteName: string;
  points: number;
  categoriesWon: string[];
}

export interface PeriodView {
  year: number;
  periodIndex: number;
  isActive: boolean;
  displayName: string;
  periodKind: 'month' | 'week';
  summary: PeriodSummary;
  pointsWon: PeriodPointsWonView[];
  categoryWinners: Record<string, number>;
  next: number | undefined;
  previous: number | undefined;
}

function toPointsWonView(summary: PeriodSummary): PeriodPointsWonView[] {
  return pointsWonInPeriod(summary).map(pointsWon => ({
    athleteName: pointsWon.athleteName,
    points: pointsWon.points,
    categoriesWon: pointsWon.categoriesWon.map(metric => METRIC_LABELS[metric]),
  }));
}

function toCategoryWinners(summary: PeriodSummary): Record<string, number> {
  const winners: Record<string, number> = {};
  for (const metric of SCORING_METRICS) {
    const rankings = summary[metric];
    if (rankings.length > 0) {
      winners[metric] = rankings[0].athlete.id;
    }
  }
  return winners;
}

export async function getMonthView(leaderboardCode: string, year: number, month: number): Promise<PeriodView> {
  const yearContainer =
    await leaderboardPersist.getIfExists(createYearContainerId(year, leaderboardCode)) ||
    createYearContainer(createYearContainerId(year, leaderboardCode));

  const now = new Date();
  const isActive = now.getFullYear() === year && now.getMonth() === month;

  const summary = (yearContainer.month[month] || createPeriodContainer()).summary;

  return {
    year,
    periodIndex: month,
    isActive,
    displayName: format(new Date(year, month, 15), "yyyy, MMMM"),
    periodKind: 'month',
    summary,
    pointsWon: toPointsWonView(summary),
    categoryWinners: toCategoryWinners(summary),
    next: (!isActive && month < 11) ? month + 1 : undefined,
    previous: (month > 0) ? month - 1 : undefined,
  };
}

export async function getWeekView(leaderboardCode: string, year: number, week: number): Promise<PeriodView> {
  const yearContainer =
    await leaderboardPersist.getIfExists(createYearContainerId(year, leaderboardCode)) ||
    createYearContainer(createYearContainerId(year, leaderboardCode));

  const startOfWeek = setISOWeek(new Date(year, 6, 1), week);
  const isActive = isThisISOWeek(startOfWeek);
  const moreWeeksAvailable = !isActive && addWeeks(startOfWeek, 1).getFullYear() === year;

  const summary = (yearContainer.week[week] || createPeriodContainer()).summary;

  return {
    year,
    periodIndex: week,
    isActive,
    displayName: `${format(startOfWeek, 'yyyy')}, week of ${format(startOfWeek, "MMMM do")}`,
    periodKind: 'week',
    summary,
    pointsWon: toPointsWonView(summary),
    categoryWinners: toCategoryWinners(summary),
    next: (moreWeeksAvailable) ? week + 1 : undefined,
    previous: (week > 1) ? week - 1 : undefined,
  };
}