# Season progress charts on the year leaderboard — design

Date: 2026-12-27
Status: approved by Brett in conversation (approach + design)

## Intent and why

Let the group see the season as a race: one line per athlete per metric, so
overtakes and record-breaking moments are visible over time, not just the
final numbers in the tables.

## Goals

- A chart icon on each stat table on the year page; clicking it opens a
  Bootstrap modal containing a line chart for that metric.
- Charts cover: distance, elevation, moving time, activity count, active day
  count, average speed, longest ride (best-so-far), fastest ride
  (best-so-far), and cumulative total points (icon on the Weekly Points
  table).

## Non-goals

- No Eddington chart — computing a running Eddington requires raw activities,
  and all leaderboards are precomputed; Brett explicitly ruled this out.
- No charts on the month or week pages (single-period snapshots).
- No linkable/shareable chart pages.
- No new Firestore data, backfill, or changes to leaderboard calculation.

## Constraints

- Everything must derive from data the year page already loads:
  `yearContainer.week` summaries and `yearContainer.points.week`. No raw
  `activities` collection queries.
- Small client-side footprint: plain JS, no build step for frontend assets
  (the project compiles TypeScript server-side only).
- Follow existing patterns: Handlebars SSR, Bootstrap 5 + bootstrap-icons
  from jsdelivr CDN, `.spec.ts` tests alongside source.

## Approaches considered

1. **Modal on the year page with embedded chart data — chosen.** Keeps the
   tables as the primary view, needs no new routes, and matches Brett's
   "popup from a graph icon in each table" idea.
2. Dedicated chart page per metric — shareable URLs, but more routes and
   navigation; Brett said linkability isn't needed.
3. Server-rendered SVG — no JS dependency, but tooltips/hover interaction
   would be much weaker.

## Design

### Data (server side)

New module `app/src/leaderboard/chart.ts`:

- For each chartable metric, build one series per athlete across weeks
  1..N, where N is the ISO week count for the year (same calculation as
  `buildWeeklyPointsGrid`: `getISOWeek(new Date(year, 11, 28))`).
- Aggregation rules per metric:
  - Sums (distance, elevation, movingTime, activityCount, activeDayCount,
    total points): carry the previous value forward through weeks an athlete
    is absent from; start at 0.
  - Average speed: cumulative distance ÷ cumulative moving time; null until
    the athlete first has moving time (avoids division by zero).
  - Longest ride / fastest ride: running max, rendered as stepped lines
    ("best so far" — shows when a record fell).
  - Total points: cumulative sum of per-week points won (`pointsWonInPeriod`
    applied to each week's summary) — the same numbers as the Weekly Points
    grid. (`points.week.total` holds the year aggregate, not per-week values.)
- Athlete set: athletes appearing in the year's weekly summaries (and the
  year summary); every series covers the full week range so all lines share
  the x-axis.
- Values converted to display units server-side (km, m, hours, counts,
  km/h, points) so the client stays simple; x-axis labels `W1`..`WN`,
  matching the weekly points grid columns.

### View wiring

- `getYearView` (`app/src/leaderboard/view.ts`) includes the chart data in
  the `YearView`.
- `app/views/year.handlebars`:
  - Chart icon (`bi bi-graph-up`, bootstrap-icons already loaded) in the
    header of each chartable card and on the Weekly Points table.
  - One shared Bootstrap modal (canvas + title) at the end of the page.
  - Chart data embedded as JSON (e.g. `<script type="application/json">`).

### Client

- Chart.js loaded from jsdelivr (same CDN as Bootstrap/Bootstrap-icons —
  the modal itself already requires Bootstrap's JS from the CDN), only on
  the year page.
- New `app/static/js/charts.js` (small, plain JS): on icon click, fills the
  modal title and renders a Chart.js line chart (destroying any previous
  instance); stepped lines for the record metrics; per-metric y-axis/tooltip
  formatting.

## Left to the builder

- Exact athlete colour palette (Chart.js palette or a fixed list sized for
  the group).
- Tooltip formatting details.
- Whether the Monthly Points table also gets an icon (design decision: skip
  it — same data as the weekly table, coarser).
- Whether the Chart.js/script tags go in the layout behind a flag or at the
  end of `year.handlebars` (prefer whichever is simpler and doesn't load
  Chart.js on other pages).

## Testing

- Unit tests for `chart.ts` following the existing `.spec.ts` pattern:
  sums, carry-forward through absent weeks, running max, cumulative speed
  ratio (including null before first moving time), athlete set, week range,
  unit conversion.
- Client JS verified manually in the browser (no JS test infrastructure in
  the project).