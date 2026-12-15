/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  findComparableExperiments,
  getCompareId,
  withCompareId,
} from '../utils/comparable_experiments';

const base = {
  type: 'POINTWISE_EVALUATION',
  status: 'COMPLETED',
  querySetId: 'qs1',
  judgmentList: ['j1'],
};

const experiments = [
  { ...base, id: 'current', searchConfigurationList: ['sc1'], timestamp: '2026-12-01T00:00:00Z' },
  {
    ...base,
    id: 'older',
    name: 'Older',
    searchConfigurationList: ['sc2'],
    timestamp: '2026-11-01T00:00:00Z',
  },
  {
    ...base,
    id: 'newer',
    name: 'Newer',
    searchConfigurationList: ['sc3'],
    timestamp: '2026-12-02T00:00:00Z',
  },
  { ...base, id: 'otherQuerySet', querySetId: 'qs2' },
  { ...base, id: 'otherJudgments', judgmentList: ['j2'] },
  { ...base, id: 'running', status: 'PROCESSING' },
  { ...base, id: 'pairwise', type: 'PAIRWISE_COMPARISON' },
];

describe('findComparableExperiments', () => {
  it('lists completed evaluations with the same query set and judgments, newest first', () => {
    const comparable = findComparableExperiments(experiments, {
      id: 'current',
      querySetId: 'qs1',
      judgmentList: ['j1'],
    });

    expect(comparable.map((e) => e.id)).toEqual(['newer', 'older']);
    expect(comparable[0]).toMatchObject({ name: 'Newer', searchConfigurationId: 'sc3' });
  });

  it('matches judgment lists regardless of order', () => {
    const comparable = findComparableExperiments(
      [{ ...base, id: 'x', judgmentList: ['j2', 'j1'] }],
      { id: 'current', querySetId: 'qs1', judgmentList: ['j1', 'j2'] }
    );
    expect(comparable.map((e) => e.id)).toEqual(['x']);
  });
});

describe('compare query param', () => {
  it('reads the experiment to compare with', () => {
    expect(getCompareId('?compareTo=abc&dataSourceId=ds')).toBe('abc');
    expect(getCompareId('')).toBeNull();
  });

  it('sets and clears it while keeping other params', () => {
    expect(withCompareId('?dataSourceId=ds', 'abc')).toBe('?dataSourceId=ds&compareTo=abc');
    expect(withCompareId('?dataSourceId=ds&compareTo=abc', null)).toBe('?dataSourceId=ds');
    expect(withCompareId('?compareTo=abc', null)).toBe('');
  });
});
