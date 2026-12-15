/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo } from 'react';
import {
  EuiBasicTable,
  EuiCallOut,
  EuiFlexGrid,
  EuiFlexGroup,
  EuiFlexItem,
  EuiHealth,
  EuiHorizontalRule,
  EuiPanel,
  EuiSpacer,
  EuiText,
  EuiTitle,
  EuiToolTip,
  euiPaletteColorBlind,
} from '@elastic/eui';
import { useOpenSearchDashboards } from '../../../../../../src/plugins/opensearch_dashboards_react/public';
import { AppPluginStartDependencies } from '../../../types';
import { formatTook } from '../../../utils/took';
import { getBaseMetricName, getMetricTooltip } from './metrics_summary';
import { DISTRIBUTION_METRICS } from './metrics_distribution_chart';
import { buildQueryTimePoints, computeQueryTimeStats, QueryTimeInput } from './query_time_chart';

export interface ComparisonSeriesInput {
  /** Short name shown in legends and headers, e.g. the search configuration name. */
  label: string;
  queries: Array<
    QueryTimeInput & { metrics: { [metric: string]: number | string }; status?: string }
  >;
}

/** The current experiment (A) and the one it's compared with (B), with their chart colors. */
export interface ComparisonSeries extends ComparisonSeriesInput {
  key: 'A' | 'B';
  name: string;
  color: string;
}

export const toComparisonSeries = (
  a: ComparisonSeriesInput,
  b: ComparisonSeriesInput
): [ComparisonSeries, ComparisonSeries] => {
  const [colorA, colorB] = euiPaletteColorBlind();
  return [
    { ...a, key: 'A', name: `A: ${a.label}`, color: colorA },
    { ...b, key: 'B', name: `B: ${b.label}`, color: colorB },
  ];
};

const successfulMetrics = (series: ComparisonSeries) =>
  series.queries.filter((query) => (query.status ?? 'success') === 'success').map((q) => q.metrics);

const mean = (values: number[]) =>
  values.length === 0 ? undefined : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * The same metric in both experiments, matched by base name so NDCG@10 pairs with NDCG@8 when
 * the experiments used different cut-offs.
 */
export interface MetricPair {
  key: string;
  /** "NDCG@8", or "NDCG@10 vs @8" when the cut-offs differ. */
  label: string;
  /** The metric's name in each series; undefined when that series doesn't have it. */
  names: Array<string | undefined>;
}

const metricNamesOf = (series: ComparisonSeries): string[] => {
  const names: string[] = [];
  successfulMetrics(series).forEach((metrics) =>
    Object.keys(metrics).forEach((name) => {
      if (!names.includes(name)) names.push(name);
    })
  );
  return names;
};

/** Metrics across both experiments, in the order they first appear. */
export const comparisonMetricPairs = (series: ComparisonSeries[]): MetricPair[] => {
  const namesBySeries = series.map(metricNamesOf);
  const keys: string[] = [];
  namesBySeries.flat().forEach((name) => {
    const key = getBaseMetricName(name);
    if (!keys.includes(key)) keys.push(key);
  });
  return keys.map((key) => {
    const names = namesBySeries.map((names) =>
      names.find((name) => getBaseMetricName(name) === key)
    );
    const present = names.filter((name): name is string => Boolean(name));
    const label =
      present.length === 2 && present[0] !== present[1]
        ? `${present[0]} vs @${present[1].split('@')[1] ?? ''}`
        : present[0];
    return { key, label, names };
  });
};

export const metricMean = (
  series: ComparisonSeries,
  metric: string | undefined
): number | undefined =>
  metric === undefined
    ? undefined
    : mean(
        successfulMetrics(series)
          .map((metrics) => metrics[metric])
          .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
      );

export interface ComparisonRow {
  id: string;
  metric: string;
  tooltip: string;
  a?: number;
  b?: number;
  /** Relevance metrics improve upward; time improves downward. */
  higherIsBetter: boolean;
  format: (value: number) => string;
}

const formatScore = (value: number) => value.toFixed(2);

export const buildComparisonRows = ([a, b]: ComparisonSeries[]): ComparisonRow[] => {
  const metricRows: ComparisonRow[] = comparisonMetricPairs([a, b]).map((pair) => ({
    id: pair.key,
    metric: pair.label,
    tooltip: getMetricTooltip(pair.label),
    a: metricMean(a, pair.names[0]),
    b: metricMean(b, pair.names[1]),
    higherIsBetter: true,
    format: formatScore,
  }));
  const timeStats = [a, b].map((s) => computeQueryTimeStats(buildQueryTimePoints(s.queries)));
  if (!timeStats[0] && !timeStats[1]) {
    return metricRows;
  }
  return [
    ...metricRows,
    {
      id: 'medianTook',
      metric: 'Median time taken',
      tooltip: 'Middle query time: half the queries were faster, half slower.',
      a: timeStats[0]?.median,
      b: timeStats[1]?.median,
      higherIsBetter: false,
      format: formatTook,
    },
    {
      id: 'avgTook',
      metric: 'Avg. time taken',
      tooltip: 'Average query time. Slow warm-up queries pull it above the median.',
      a: timeStats[0]?.average,
      b: timeStats[1]?.average,
      higherIsBetter: false,
      format: formatTook,
    },
  ];
};

const renderDifference = (row: ComparisonRow) => {
  if (row.a === undefined || row.b === undefined) {
    return '—';
  }
  const diff = row.b - row.a;
  const sign = diff >= 0 ? '+' : '−';
  const percent = row.a !== 0 ? ` (${sign}${Math.abs((diff / row.a) * 100).toFixed(0)}%)` : '';
  const better = row.higherIsBetter ? diff > 0 : diff < 0;
  const color = Math.abs(diff) < 0.005 ? 'subdued' : better ? 'success' : 'danger';
  return (
    <EuiText size="s" color={color} data-test-subj={`difference-${row.id}`}>
      {sign}
      {row.format(Math.abs(diff))}
      {percent}
    </EuiText>
  );
};

const SeriesLegend: React.FC<{ series: ComparisonSeries[] }> = ({ series }) => (
  <EuiFlexGroup gutterSize="m" responsive={false} wrap>
    {series.map((s) => (
      <EuiFlexItem grow={false} key={s.key}>
        <EuiHealth color={s.color}>{s.name}</EuiHealth>
      </EuiFlexItem>
    ))}
  </EuiFlexGroup>
);

export const MetricsComparisonPanel: React.FC<{ series: ComparisonSeries[] }> = ({ series }) => {
  const rows = useMemo(() => buildComparisonRows(series), [series]);
  const valueColumn = (s: ComparisonSeries) => ({
    field: s.key.toLowerCase(),
    name: <EuiHealth color={s.color}>{s.name}</EuiHealth>,
    render: (value: number | undefined, row: ComparisonRow) =>
      value === undefined ? '—' : row.format(value),
  });

  return (
    <EuiPanel paddingSize="l" data-test-subj="metricsComparisonPanel">
      <EuiTitle size="s">
        <h3>Metrics Summary</h3>
      </EuiTitle>
      <EuiHorizontalRule margin="m" />
      <EuiBasicTable
        items={rows}
        rowProps={(row: ComparisonRow) => ({ 'data-test-subj': `comparisonRow-${row.id}` })}
        columns={[
          {
            field: 'metric',
            name: 'Metric',
            render: (metric: string, row: ComparisonRow) => (
              <EuiToolTip content={row.tooltip}>
                <span>{metric}</span>
              </EuiToolTip>
            ),
          },
          valueColumn(series[0]),
          valueColumn(series[1]),
          {
            field: 'id',
            name: 'Difference (B − A)',
            render: (_id: string, row: ComparisonRow) => renderDifference(row),
          },
        ]}
      />
    </EuiPanel>
  );
};

const colorEncoding = (series: ComparisonSeries[]) => ({
  field: 'experiment',
  type: 'nominal',
  scale: { domain: series.map((s) => s.name), range: series.map((s) => s.color) },
  legend: null,
});

export const buildDistributionComparisonSpec = (series: ComparisonSeries[], pair: MetricPair) => {
  const metric = pair.label;
  const values = series.flatMap((s, index) =>
    successfulMetrics(s)
      .map((metrics) => {
        const name = pair.names[index];
        return name === undefined ? undefined : metrics[name];
      })
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
      .map((value) => ({ experiment: s.name, value }))
  );
  const x = {
    field: 'value',
    type: 'quantitative',
    title: null,
    scale: { domain: [0, 1] },
  };
  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    description: `Distribution of per-query ${metric} for each experiment.`,
    autosize: { type: 'fit', contains: 'padding' },
    data: { values },
    layer: [
      {
        transform: [
          {
            density: 'value',
            groupby: ['experiment'],
            extent: [0, 1],
            steps: 100,
            as: ['value', 'density'],
          },
        ],
        mark: {
          type: 'area',
          interpolate: 'monotone',
          fillOpacity: 0.2,
          line: { strokeWidth: 2 },
        },
        encoding: {
          x,
          y: {
            field: 'density',
            type: 'quantitative',
            title: null,
            stack: null,
            axis: { labels: false, ticks: false, grid: false },
          },
          color: colorEncoding(series),
          tooltip: [
            { field: 'experiment', type: 'nominal', title: 'Experiment' },
            { field: 'value', type: 'quantitative', title: metric, format: '.2f' },
          ],
        },
      },
      {
        // Each experiment's mean, the number in the Metrics Summary.
        transform: [
          { aggregate: [{ op: 'mean', field: 'value', as: 'value' }], groupby: ['experiment'] },
        ],
        mark: { type: 'rule', strokeDash: [4, 3], strokeWidth: 1.5 },
        encoding: {
          x,
          color: colorEncoding(series),
          tooltip: [
            { field: 'experiment', type: 'nominal', title: 'Experiment' },
            { field: 'value', type: 'quantitative', title: `Mean ${metric}`, format: '.2f' },
          ],
        },
      },
    ],
    config: { kibana: { renderer: 'svg' }, view: { stroke: null } },
  };
};

const renderError = (message?: string | null) => (
  <EuiCallOut title="Unable to render the chart" color="danger" iconType="alert" size="s">
    <p>{message || 'The chart could not be rendered.'}</p>
  </EuiCallOut>
);

const useExpressionRenderer = () =>
  useOpenSearchDashboards<Pick<AppPluginStartDependencies, 'expressions'>>().services.expressions
    .ReactExpressionRenderer;

const toExpression = (spec: object) => `vega spec=${JSON.stringify(JSON.stringify(spec))}`;

export const MetricsDistributionComparison: React.FC<{ series: ComparisonSeries[] }> = ({
  series,
}) => {
  const ReactExpressionRenderer = useExpressionRenderer();
  const pairs = useMemo(
    () =>
      comparisonMetricPairs(series)
        .filter((pair) => DISTRIBUTION_METRICS.includes(pair.key))
        .sort((a, b) => DISTRIBUTION_METRICS.indexOf(a.key) - DISTRIBUTION_METRICS.indexOf(b.key)),
    [series]
  );

  return (
    <EuiPanel data-test-subj="metricsDistributionComparison">
      <EuiTitle size="s">
        <h2>Metrics Distribution</h2>
      </EuiTitle>
      <EuiSpacer size="s" />
      <EuiText size="s" color="subdued">
        How per-query scores are spread for each metric in both experiments. Dashed lines mark each
        experiment's mean.
      </EuiText>
      <EuiSpacer size="s" />
      <SeriesLegend series={series} />
      <EuiSpacer size="m" />
      <EuiFlexGrid columns={3} gutterSize="l">
        {pairs.map((pair) => (
          <EuiFlexItem key={pair.key} data-test-subj={`distributionComparison-${pair.key}`}>
            <EuiText size="s">
              <strong>{pair.label}</strong>{' '}
              {series.map((s, index) => {
                const value = metricMean(s, pair.names[index]);
                return (
                  <span key={s.key} style={{ color: s.color }}>
                    {index > 0 ? ' → ' : ''}
                    {value === undefined ? '—' : formatScore(value)}
                  </span>
                );
              })}
            </EuiText>
            <div role="region" aria-label={`Distribution of ${pair.label}`} style={{ height: 160 }}>
              <ReactExpressionRenderer
                expression={toExpression(buildDistributionComparisonSpec(series, pair))}
                renderError={renderError}
              />
            </div>
          </EuiFlexItem>
        ))}
      </EuiFlexGrid>
    </EuiPanel>
  );
};

export const buildQueryTimeComparisonSpec = (series: ComparisonSeries[]) => {
  const points = series.flatMap((s) =>
    buildQueryTimePoints(s.queries).map((point) => ({ ...point, experiment: s.name }))
  );
  const medians = series.flatMap((s, index) => {
    const stats = computeQueryTimeStats(buildQueryTimePoints(s.queries));
    return stats
      ? [
          {
            experiment: s.name,
            took: stats.median,
            label: `${s.key} median ${formatTook(stats.median)}`,
            side: index,
          },
        ]
      : [];
  });
  const maxRun = Math.max(2, ...points.map((point) => point.run));
  const y = {
    field: 'took',
    type: 'quantitative',
    title: 'Time taken (ms)',
    scale: { type: 'symlog' },
  };
  // A's median label sits at the left edge and B's at the right, so equal medians don't collide.
  const medianLabel = (side: number) => ({
    transform: [{ filter: `datum.side === ${side}` }],
    mark: {
      type: 'text',
      align: side === 0 ? 'left' : 'right',
      baseline: 'bottom',
      dy: -3,
      x: side === 0 ? 0 : 'width',
      fontWeight: 'bold',
    },
    encoding: { y, text: { field: 'label', type: 'nominal' }, color: colorEncoding(series) },
  });

  return {
    $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
    description: 'Time OpenSearch took for each query of each experiment, in run order.',
    autosize: { type: 'fit', contains: 'padding' },
    layer: [
      {
        data: { values: points },
        mark: { type: 'line', point: { size: 20 }, strokeWidth: 1, opacity: 0.85 },
        encoding: {
          x: {
            field: 'run',
            type: 'quantitative',
            title: 'Query, in the order it ran',
            scale: { domain: [1, maxRun] },
            axis: { tickMinStep: 1, format: 'd' },
          },
          y,
          color: colorEncoding(series),
          tooltip: [
            { field: 'experiment', type: 'nominal', title: 'Experiment' },
            { field: 'run', type: 'quantitative', title: 'Run order' },
            { field: 'queryText', type: 'nominal', title: 'Query' },
            { field: 'took', type: 'quantitative', title: 'Time taken (ms)' },
          ],
        },
      },
      {
        data: { values: medians },
        layer: [
          {
            mark: { type: 'rule', strokeDash: [6, 4], strokeWidth: 1.5 },
            encoding: { y, color: colorEncoding(series) },
          },
          medianLabel(0),
          medianLabel(1),
        ],
      },
    ],
    config: { kibana: { renderer: 'svg' } },
  };
};

export const QueryTimeComparison: React.FC<{ series: ComparisonSeries[] }> = ({ series }) => {
  const ReactExpressionRenderer = useExpressionRenderer();
  const stats = useMemo(
    () => series.map((s) => computeQueryTimeStats(buildQueryTimePoints(s.queries))),
    [series]
  );
  const expression = useMemo(() => toExpression(buildQueryTimeComparisonSpec(series)), [series]);

  return (
    <EuiPanel data-test-subj="queryTimeComparison">
      <EuiTitle size="s">
        <h2>Query Time</h2>
      </EuiTitle>
      <EuiSpacer size="s" />
      {stats.every((s) => !s) ? (
        <EuiText size="s" color="subdued">
          No query times recorded for these experiments.
        </EuiText>
      ) : (
        <>
          <EuiText size="s" color="subdued">
            How long OpenSearch took to run each query, in the order each experiment ran them.
            Dashed lines mark each experiment's median.
          </EuiText>
          <EuiSpacer size="s" />
          <EuiFlexGroup gutterSize="l" responsive={false} wrap>
            {series.map((s, index) => (
              <EuiFlexItem grow={false} key={s.key}>
                <EuiHealth color={s.color}>
                  {s.name}
                  {stats[index]
                    ? ` · median ${formatTook(stats[index]?.median)}, 95th percentile ${formatTook(
                        stats[index]?.p95
                      )}, average ${formatTook(stats[index]?.average)}`
                    : ' · no times recorded'}
                </EuiHealth>
              </EuiFlexItem>
            ))}
          </EuiFlexGroup>
          <EuiSpacer size="s" />
          <div
            role="region"
            aria-label="Time taken per query for both experiments"
            style={{ height: 280 }}
          >
            <ReactExpressionRenderer expression={expression} renderError={renderError} />
          </div>
        </>
      )}
    </EuiPanel>
  );
};
