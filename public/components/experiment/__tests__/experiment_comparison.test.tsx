/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  MetricsComparisonPanel,
  MetricsDistributionComparison,
  QueryTimeComparison,
  buildComparisonRows,
  buildDistributionComparisonSpec,
  buildQueryTimeComparisonSpec,
  comparisonMetricPairs,
  toComparisonSeries,
} from '../metrics/experiment_comparison';

const mockRenderer = jest.fn((_props: { expression: string }) => <div>vega chart</div>);

jest.mock('../../../../../../src/plugins/opensearch_dashboards_react/public', () => ({
  useOpenSearchDashboards: () => ({
    services: { expressions: { ReactExpressionRenderer: (props: any) => mockRenderer(props) } },
  }),
}));

// A scores the top 10 results, B the top 8, so most metric names differ by cut-off.
const series = toComparisonSeries(
  {
    label: 'title weight',
    queries: [
      {
        queryText: 'q1',
        took: 20,
        timestamp: '2026-12-02T10:00:01Z',
        metrics: { 'NDCG@10': 0.6, MRR: 1 },
      },
      {
        queryText: 'q2',
        took: 40,
        timestamp: '2026-12-02T10:00:02Z',
        metrics: { 'NDCG@10': 0.8, MRR: 0.5 },
      },
      { queryText: 'q3', status: 'zero_results', took: 30, metrics: {} },
    ],
  },
  {
    label: 'baseline',
    queries: [
      {
        queryText: 'q1',
        took: 2,
        timestamp: '2026-12-02T09:00:01Z',
        metrics: { 'NDCG@8': 0.5, MRR: 1 },
      },
      {
        queryText: 'q2',
        took: 4,
        timestamp: '2026-12-02T09:00:02Z',
        metrics: { 'NDCG@8': 0.6, MRR: 1 },
      },
    ],
  }
);

describe('comparisonMetricPairs', () => {
  it('pairs metrics by base name and labels differing cut-offs', () => {
    expect(comparisonMetricPairs(series)).toEqual([
      { key: 'ndcg', label: 'NDCG@10 vs @8', names: ['NDCG@10', 'NDCG@8'] },
      { key: 'mrr', label: 'MRR', names: ['MRR', 'MRR'] },
    ]);
  });
});

describe('buildComparisonRows', () => {
  it('averages each metric over successful queries and adds time rows', () => {
    const rows = buildComparisonRows(series);
    const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

    expect(byId.ndcg.a).toBeCloseTo(0.7);
    expect(byId.ndcg.b).toBeCloseTo(0.55);
    expect(byId.mrr).toMatchObject({ a: 0.75, b: 1, higherIsBetter: true });
    // Time includes the zero-result query, which still ran a search.
    expect(byId.medianTook).toMatchObject({ a: 30, b: 2, higherIsBetter: false });
  });
});

describe('specs', () => {
  it('overlays one density per experiment with a mean line, using each series color', () => {
    const spec = buildDistributionComparisonSpec(series, comparisonMetricPairs(series)[0]);

    expect(spec.data.values).toEqual([
      { experiment: 'A: title weight', value: 0.6 },
      { experiment: 'A: title weight', value: 0.8 },
      { experiment: 'B: baseline', value: 0.5 },
      { experiment: 'B: baseline', value: 0.6 },
    ]);
    expect(spec.layer[0].transform[0]).toMatchObject({ density: 'value', groupby: ['experiment'] });
    expect(spec.layer[0].encoding.y.stack).toBeNull();
    expect(spec.layer[1].transform[0].aggregate[0].op).toBe('mean');
    expect(spec.layer[0].encoding.color.scale.range).toEqual(series.map((s) => s.color));
  });

  it('plots both experiments by run order with a median line each', () => {
    const spec = buildQueryTimeComparisonSpec(series);

    expect(spec.layer[0].data.values.map((p: { experiment: string }) => p.experiment)).toEqual([
      'A: title weight',
      'A: title weight',
      'A: title weight',
      'B: baseline',
      'B: baseline',
    ]);
    expect(spec.layer[1].data.values.map((m: { label: string }) => m.label)).toEqual([
      'A median 30 ms',
      'B median 2 ms',
    ]);
  });
});

describe('comparison cards', () => {
  afterEach(() => mockRenderer.mockClear());

  it('shows both experiments and the difference in the summary', () => {
    render(<MetricsComparisonPanel series={series} />);

    // The table repeats header labels for its mobile layout.
    expect(screen.getAllByText('A: title weight').length).toBeGreaterThan(0);
    expect(screen.getAllByText('B: baseline').length).toBeGreaterThan(0);
    expect(screen.getByTestId('difference-mrr')).toHaveTextContent('+0.25 (+33%)');
    expect(screen.getByTestId('difference-medianTook')).toHaveTextContent('−28 ms (−93%)');
  });

  it('draws one small chart per distribution metric', () => {
    render(<MetricsDistributionComparison series={series} />);

    expect(screen.getByTestId('distributionComparison-ndcg')).toHaveTextContent('NDCG@10 vs @8');
    expect(screen.getByTestId('distributionComparison-mrr')).toBeInTheDocument();
    expect(mockRenderer).toHaveBeenCalledTimes(2);
  });

  it('summarizes each experiment above the query time chart', () => {
    render(<QueryTimeComparison series={series} />);

    expect(screen.getByText(/A: title weight · median 30 ms/)).toBeInTheDocument();
    expect(screen.getByText(/B: baseline · median 2 ms/)).toBeInTheDocument();
  });
});
