(() => {
  const dataElement = document.getElementById('chart-data');
  if (!dataElement) {
    return;
  }
  const data = JSON.parse(dataElement.textContent);
  const chartsByMetric = new Map(data.charts.map(chart => [chart.metric, chart]));
  // Categorical palette (d3 category10 / matplotlib tab10): strong separation
  // between neighbours — one purple, one red, pink at a clearly different lightness.
  const palette = [
    '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd',
    '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf',
  ];
  // Tooltip nouns where the unit word reads awkwardly as prose (the y-axis
  // title keeps the unit).
  const metricNouns = {
    activityCount: 'activities',
    activeDayCount: 'active days',
  };

  let activeMetric = null;
  let chart = null;

  document.querySelectorAll('[data-chart]').forEach(button => {
    button.addEventListener('click', () => {
      activeMetric = button.dataset.chart;
    });
  });

  document.getElementById('chartModal').addEventListener('shown.bs.modal', () => {
    const definition = chartsByMetric.get(activeMetric);
    if (!definition) {
      return;
    }
    document.getElementById('chartModalTitle').textContent =
      `${definition.label} — season to date (${definition.unit})`;

    if (chart) {
      chart.destroy();
      chart = null;
    }

    chart = new Chart(document.getElementById('chartCanvas'), {
      type: 'line',
      data: {
        labels: data.labels,
        datasets: definition.series.map((series, index) => ({
          label: series.athleteName,
          data: series.values,
          weeklyData: series.weeklyValues,
          borderColor: palette[index % palette.length],
          backgroundColor: palette[index % palette.length],
          stepped: definition.stepped,
          spanGaps: false,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          y: {
            beginAtZero: definition.metric !== 'averageSpeed',
            title: { display: true, text: definition.unit },
          },
        },
        plugins: {
          tooltip: {
            callbacks: {
              label: context => {
                // Sum-metric charts also carry the week's increment, showing
                // how much that week changed the result.
                const noun = metricNouns[definition.metric] ?? definition.unit;
                const weekly = context.dataset.weeklyData?.[context.dataIndex];
                if (weekly === undefined || weekly === null) {
                  return `${context.dataset.label}: ${context.parsed.y} ${noun}`;
                }
                return `${context.dataset.label}: +${weekly} ${noun} this week (${context.parsed.y} ${noun} total)`;
              },
            },
          },
        },
      },
    });
  });

  // Clear the canvas when the modal closes, so reopening a chart never shows
  // the previous chart during the fade transition.
  document.getElementById('chartModal').addEventListener('hidden.bs.modal', () => {
    if (chart) {
      chart.destroy();
      chart = null;
    }
  });
})();
