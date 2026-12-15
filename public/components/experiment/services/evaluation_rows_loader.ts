/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import { CoreStart } from '../../../../../../src/core/public';
import { ServiceEndpoints } from '../../../../common';
import {
  combineResults,
  ParseResult,
  QueryEvaluation,
  toQueryEvaluation,
} from '../../../types/index';
import {
  buildQueryEvaluationRows,
  ExperimentResultEntry,
  getQueryExecutionOrder,
  mapQueryStatusesFromVariants,
  mapTookFromVariants,
  parseVariantSources,
  QueryEvaluationRow,
} from '../utils/query_evaluation_builder';

/**
 * Loads one row per query of a pointwise evaluation experiment: its evaluation results
 * (metrics, documents, took) plus the status of queries that failed or returned no hits.
 */
export async function loadEvaluationRows(
  http: CoreStart['http'],
  experiment: { id: string; results?: unknown },
  queryTexts: string[],
  dataSourceId?: string | null
): Promise<ParseResult<QueryEvaluationRow[]>> {
  const searchFor = (index: string) => ({
    index,
    query: { match: { experimentId: experiment.id } },
    size: Math.max(queryTexts.length, 1),
  });
  const dsQuery = dataSourceId ? { query: { dataSourceId } } : {};

  const [evaluationSearchResult, variantSearchResult] = await Promise.all(
    ['search-relevance-evaluation-result', 'search-relevance-experiment-variant'].map((index) =>
      http.post(ServiceEndpoints.GetSearchResults, {
        body: JSON.stringify({ query: searchFor(index) }),
        ...dsQuery,
      })
    )
  );

  const parseResults = combineResults(
    ...(evaluationSearchResult?.result?.hits?.hits ?? []).map((hit: any) =>
      toQueryEvaluation(hit._source)
    )
  );
  if (!parseResults.success) {
    return parseResults;
  }

  const evaluationByQueryText = new Map<string, QueryEvaluation>();
  for (const evaluation of parseResults.data as QueryEvaluation[]) {
    evaluationByQueryText.set(evaluation.queryText, evaluation);
  }

  const experimentResults: ExperimentResultEntry[] = Array.isArray(experiment.results)
    ? experiment.results
    : [];
  const variantSources = parseVariantSources(variantSearchResult?.result?.hits?.hits ?? []);
  const queryExecutionOrder = getQueryExecutionOrder(experimentResults);

  return {
    success: true,
    data: buildQueryEvaluationRows({
      queryTexts,
      evaluationByQueryText,
      experimentResults,
      variantStatusByQueryText: mapQueryStatusesFromVariants(queryExecutionOrder, variantSources),
      tookByQueryText: mapTookFromVariants(queryExecutionOrder, variantSources),
    }),
  };
}
