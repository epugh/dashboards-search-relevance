/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

export interface ExperimentListSource {
  id?: string;
  name?: string;
  type?: string;
  status?: string;
  timestamp?: string;
  querySetId?: string;
  /** How many results were scored per query (the k in NDCG@k). */
  size?: number;
  searchConfigurationList?: string[];
  judgmentList?: string[];
  results?: unknown;
}

export interface ComparableExperiment {
  id: string;
  name: string;
  timestamp?: string;
  searchConfigurationId: string;
  source: ExperimentListSource;
}

const sameMembers = (a: string[] = [], b: string[] = []) =>
  a.length === b.length && [...a].sort().every((value, index) => value === [...b].sort()[index]);

/**
 * Completed pointwise evaluations, other than the current one, that ran the same query set
 * against the same judgments. Comparing their metrics isolates the search configuration.
 * Newest first.
 */
export const findComparableExperiments = (
  experiments: ExperimentListSource[],
  current: { id: string; querySetId: string; judgmentList: string[] }
): ComparableExperiment[] =>
  experiments
    .filter(
      (experiment) =>
        experiment.id &&
        experiment.id !== current.id &&
        experiment.type === 'POINTWISE_EVALUATION' &&
        experiment.status === 'COMPLETED' &&
        experiment.querySetId === current.querySetId &&
        sameMembers(experiment.judgmentList, current.judgmentList)
    )
    .sort((a, b) => String(b.timestamp ?? '').localeCompare(String(a.timestamp ?? '')))
    .map((experiment) => ({
      id: experiment.id as string,
      name: experiment.name || experiment.id || '',
      timestamp: experiment.timestamp,
      searchConfigurationId: experiment.searchConfigurationList?.[0] ?? '',
      source: experiment,
    }));

export const COMPARE_PARAM = 'compareTo';

/** Reads the experiment to compare against from the route's query string. */
export const getCompareId = (search: string): string | null =>
  new URLSearchParams(search).get(COMPARE_PARAM) || null;

/** Sets or clears the compared experiment, keeping other query params such as dataSourceId. */
export const withCompareId = (search: string, compareId: string | null): string => {
  const params = new URLSearchParams(search);
  if (compareId) {
    params.set(COMPARE_PARAM, compareId);
  } else {
    params.delete(COMPARE_PARAM);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
};
