/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  QueryTimeChart,
  buildQueryTimePoints,
  buildQueryTimeSpec,
  computeQueryTimeStats,
} from '../metrics/query_time_chart';

const mockRenderer = jest.fn((_props: { expression: string }) => <div>vega chart</div>);

jest.mock('../../../../../../src/plugins/opensearch_dashboards_react/public', () => ({
  useOpenSearchDashboards: () => ({
    services: { expressions: { ReactExpressionRenderer: (props: any) => mockRenderer(props) } },
  }),
}));

// Listed in query set order; they ran c, a, b.
const queries = [
  { queryText: 'a', took: 2, status: 'success', timestamp: '2026-12-02T10:00:02.000Z' },
  { queryText: 'b', took: 0, status: 'zero_results', timestamp: '2026-12-02T10:00:03.000Z' },
  { queryText: 'c', took: 40, status: 'success', timestamp: '2026-12-02T10:00:01.000Z' },
  { queryText: 'd', status: 'failed' },
];

describe('buildQueryTimePoints', () => {
  it('numbers queries in run order and skips ones without a time', () => {
    expect(buildQueryTimePoints(queries)).toEqual([
      { run: 1, queryText: 'c', took: 40, status: 'success' },
      { run: 2, queryText: 'a', took: 2, status: 'success' },
      { run: 3, queryText: 'b', took: 0, status: 'zero_results' },
    ]);
  });

  it('puts queries without a timestamp last, in their original order', () => {
    const points = buildQueryTimePoints([
      { queryText: 'x', took: 5 },
      { queryText: 'a', took: 2, timestamp: '2026-12-02T10:00:02.000Z' },
      { queryText: 'y', took: 6 },
    ]);
    expect(points.map((point) => point.queryText)).toEqual(['a', 'x', 'y']);
  });
});

describe('computeQueryTimeStats', () => {
  it('reports median, 95th percentile and average', () => {
    const points = buildQueryTimePoints(
      Array.from({ length: 20 }, (_, i) => ({ queryText: `q${i}`, took: i + 1 }))
    );
    expect(computeQueryTimeStats(points)).toEqual({ median: 10, p95: 19, average: 10.5 });
  });

  it('returns undefined when there are no times', () => {
    expect(computeQueryTimeStats([])).toBeUndefined();
  });
});

describe('buildQueryTimeSpec', () => {
  it('plots time by run order on a symlog scale with median and p95 lines', () => {
    const points = buildQueryTimePoints(queries);
    const spec = buildQueryTimeSpec(points, computeQueryTimeStats(points)!);

    expect(spec.layer[0].encoding.x.field).toBe('run');
    expect(spec.layer[0].encoding.y.scale).toEqual({ type: 'symlog' });
    expect(spec.layer[1].data.values.map((line: { label: string }) => line.label)).toEqual([
      'Median 2 ms',
      '95th percentile 40 ms',
    ]);
  });
});

describe('QueryTimeChart', () => {
  afterEach(() => mockRenderer.mockClear());

  it('renders the chart with the summary numbers', () => {
    render(<QueryTimeChart queries={queries} />);

    expect(screen.getByText('Query Time')).toBeInTheDocument();
    expect(screen.getByText(/each of 3 queries/)).toBeInTheDocument();
    expect(screen.getByText(/Median 2 ms, 95th percentile 40 ms, average 14 ms/)).toBeInTheDocument();
    expect(mockRenderer.mock.calls[0][0].expression).toMatch(/^vega spec=/);
  });

  it('shows an empty state when no query has a time', () => {
    render(<QueryTimeChart queries={[{ queryText: 'x' }]} />);

    expect(screen.getByText('No query times recorded for this experiment.')).toBeInTheDocument();
    expect(mockRenderer).not.toHaveBeenCalled();
  });
});
