(() => {
  const dataElement = document.getElementById('chart-data');
  if (!dataElement) {
    return;
  }
  const data = JSON.parse(dataElement.textContent);
  const chartsByMetric = new Map(data.charts.map(chart => [chart.metric, chart]));
  const palette = [
    '#0d6efd', '#6610f2', '#6f42c1', '#d63384', '#dc3545',
    '#fd7e14', '#ffc107', '#198754', '#20c997', '#0dcaf0',
  ];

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
              label: context => `${context.dataset.label}: ${context.parsed.y} ${definition.unit}`,
            },
          },
        },
      },
    });
  });
})();
