/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  EuiButtonEmpty,
  EuiCallOut,
  EuiPanel,
  EuiDescriptionList,
  EuiDescriptionListTitle,
  EuiDescriptionListDescription,
  EuiHealth,
  EuiSpacer,
  EuiToolTip,
} from '@elastic/eui';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RouteComponentProps, withRouter } from 'react-router-dom';
import {
  TableListView,
  reactRouterNavigate,
} from '../../../../../../src/plugins/opensearch_dashboards_react/public';
import { CoreStart, ToastsStart } from '../../../../../../src/core/public';
import { ServiceEndpoints } from '../../../../common';
import {
  Experiment,
  SearchResults,
  QueryEvaluation,
  QuerySnapshot,
  toQueryEvaluations,
  toQuerySnapshots,
  combineResults,
  toQueryEvaluation,
  EvaluationExperiment,
  printType,
  ExperimentType,
  toExperiment,
  ScheduledJob,
} from '../../../types/index';
import { ScheduleDetails } from '../../common/ScheduleDetails';
import {
  buildMobileMetricsColumn,
  hiddenOnMobile,
  queryMobileOptions,
} from '../metrics/query_results_mobile';
import { MetricsSummaryPanel } from '../metrics/metrics_summary';
import { MetricsDistributionChart } from '../metrics/metrics_distribution_chart';
import { QueryTimeChart } from '../metrics/query_time_chart';
import {
  MetricsComparisonPanel,
  MetricsDistributionComparison,
  QueryTimeComparison,
  toComparisonSeries,
} from '../metrics/experiment_comparison';
import { ExperimentCompareSelector } from './experiment_compare_selector';
import {
  ExperimentListSource,
  findComparableExperiments,
  getCompareId,
  withCompareId,
} from '../utils/comparable_experiments';
import { DocumentScoresModal } from '../metrics/document_score_table';
import {
  NDCG_TOOL_TIP,
  PRECISION_TOOL_TIP,
  MAP_TOOL_TIP,
  COVERAGE_TOOL_TIP,
  TOOK_TOOL_TIP,
  RECALL_TOOL_TIP,
  MRR_TOOL_TIP,
  DCG_TOOL_TIP,
} from '../../../../common';
import {
  buildQueryEvaluationRows,
  countQueryOutcomes,
  getQueryExecutionOrder,
  getQueryTextsFromQuerySet,
  mapQueryStatusesFromVariants,
  mapTookFromVariants,
  parseVariantSources,
  QueryEvaluationRow,
  QueryEvaluationStatus,
} from '../utils/query_evaluation_builder';
import { loadExperimentResourcesParallel } from '../services/experiment_resource_loader';
import { loadEvaluationRows } from '../services/evaluation_rows_loader';
import { formatTook } from '../../../utils/took';

interface EvaluationExperimentViewProps extends RouteComponentProps<{ id: string }> {
  http: CoreStart['http'];
  notifications: CoreStart['notifications'];
  inputExperiment: EvaluationExperiment;
  dataSourceId?: string | null;
}

export const EvaluationExperimentView: React.FC<EvaluationExperimentViewProps> = ({
  http,
  notifications,
  inputExperiment,
  history,
  location,
  dataSourceId,
}) => {
  const AnyTableListView = TableListView as unknown as React.ComponentType<any>;
  const [experiment, setExperiment] = useState<Experiment | null>(null);
  const [searchConfiguration, setSearchConfiguration] = useState<any | null>(null);
  const [querySet, setQuerySet] = useState<any | null>(null);
  const [judgmentSet, setJudgmentSet] = useState<any | null>(null);
  const [scheduledExperimentJob, setScheduledExperimentJob] = useState<ScheduledJob | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [queryEvaluations, setQueryEvaluations] = useState<QueryEvaluationRow[]>([]);

  const [tableColumns, setTableColumns] = useState<any[]>([]);

  // Comparing with another experiment that shares the query set and judgments.
  const [allExperiments, setAllExperiments] = useState<ExperimentListSource[]>([]);
  const [searchConfigurationNames, setSearchConfigurationNames] = useState<Map<string, string>>(
    new Map()
  );
  const [compareListLoading, setCompareListLoading] = useState<boolean>(true);
  const [compareRows, setCompareRows] = useState<QueryEvaluationRow[] | null>(null);
  const [compareRowsLoading, setCompareRowsLoading] = useState<boolean>(false);
  const compareId = getCompareId(location?.search ?? '');

  const currentListedExperiment = allExperiments.find((e) => e.id === inputExperiment.id);
  const comparableExperiments = useMemo(() => {
    const current = allExperiments.find((e) => e.id === inputExperiment.id);
    return findComparableExperiments(allExperiments, {
      id: inputExperiment.id,
      querySetId: inputExperiment.querySetId,
      judgmentList: current?.judgmentList ?? [inputExperiment.judgmentId],
    });
  }, [allExperiments, inputExperiment]);
  const comparedExperiment = comparableExperiments.find((e) => e.id === compareId) ?? null;

  const handleCompareChange = useCallback(
    (experimentId: string | null) => {
      history.replace({
        pathname: location.pathname,
        search: withCompareId(location.search, experimentId),
      });
    },
    [history, location]
  );

  const successfulMetrics = useMemo(
    () =>
      queryEvaluations.filter((query) => query.status === 'success').map((query) => query.metrics),
    [queryEvaluations]
  );

  const [selectedQuery, setSelectedQuery] = useState<string | null>(null);
  const [selectedQueryScores, setSelectedQueryScores] = useState<
    Array<{ docId: string; rating: string }>
  >([]);

  const handleQueryClick = useCallback(
    (queryText: string) => {
      try {
        // Find the evaluation from already fetched queryEvaluations
        const evaluation = queryEvaluations.find((q) => q.queryText === queryText);

        if (evaluation?.status && evaluation.status !== 'success') {
          notifications.toasts.addWarning({
            title: 'Query not evaluated',
            text: evaluation.statusMessage || 'This query does not have evaluation results',
          });
          return;
        }

        if (!evaluation?.documentIds?.length) {
          notifications.toasts.addWarning({
            title: 'No documents',
            text: 'No documents found in evaluation results',
          });
          return;
        }

        // Get ratings from the already fetched judgment set
        const judgmentEntry = judgmentSet?.judgmentRatings?.find(
          (entry: any) => entry.query === queryText
        );
        const judgments = judgmentEntry?.ratings || [];

        // Create document scores by matching evaluation documentIds with judgments
        const documentScores = evaluation.documentIds.map((docId) => {
          const judgment = judgments.find((j: any) => j.docId === docId);
          return {
            docId,
            rating: judgment ? judgment.rating : 'N/A',
          };
        });

        setSelectedQuery(queryText);
        setSelectedQueryScores(documentScores);
      } catch (error) {
        console.error('Error handling query click:', error);
        notifications.toasts.addError(error?.body || error, {
          title: 'Error processing document scores',
        });
      }
    },
    [queryEvaluations, judgmentSet, notifications]
  );

  useEffect(() => {
    const fetchExperiment = async () => {
      try {
        setLoading(true);

        const resources = await loadExperimentResourcesParallel(
          http,
          {
            experimentId: inputExperiment.id,
            searchConfigurationId: inputExperiment.searchConfigurationId,
            querySetId: inputExperiment.querySetId,
            judgmentId: inputExperiment.judgmentId,
            isScheduled: inputExperiment.isScheduled,
            scheduledExperimentJobId: inputExperiment.scheduledExperimentJobId,
          },
          dataSourceId
        );

        const _experiment = resources?.experiment;
        const parsedExperiment = _experiment && toExperiment(_experiment);
        const _searchConfiguration = resources?.searchConfiguration;
        const _querySet = resources?.querySet;
        const _judgmentSet = resources?.judgmentSet;
        const _scheduledExperimentJob = resources?.scheduledExperimentJob;

        const queryTexts = getQueryTextsFromQuerySet(_querySet?.querySetQueries);
        const parseResults = await loadEvaluationRows(
          http,
          _experiment as { id: string; results?: unknown },
          queryTexts,
          dataSourceId
        );

        if (_experiment && _searchConfiguration && _querySet && _judgmentSet) {
          setExperiment(parsedExperiment.data);
          setSearchConfiguration(_searchConfiguration);
          setQuerySet(_querySet);
          setJudgmentSet(_judgmentSet);
          setScheduledExperimentJob(_scheduledExperimentJob);
          if (parseResults.success) {
            const queryRows = parseResults.data;
            setQueryEvaluations(queryRows);

            const outcomeCounts = countQueryOutcomes(queryRows);
            if (outcomeCounts.failed > 0) {
              notifications.toasts.addDanger({
                title: 'Some queries failed',
                text: `${outcomeCounts.failed} ${
                  outcomeCounts.failed === 1 ? 'query' : 'queries'
                } failed to execute`,
                'data-test-subj': 'failedQueriesWarningToast',
                toastLifeTimeMs: 10000,
              });
            }
            if (outcomeCounts.zeroResults > 0) {
              notifications.toasts.addWarning({
                title: 'You have some ZSR queries',
                text: `${outcomeCounts.zeroResults} ${
                  outcomeCounts.zeroResults === 1 ? 'query' : 'queries'
                } returned Zero Search Results`,
                'data-test-subj': 'zsrQueriesWarningToast',
                toastLifeTimeMs: 10000,
              });
            }
            if (outcomeCounts.notRun > 0) {
              notifications.toasts.addWarning({
                title: 'Some queries were not evaluated',
                text: `${outcomeCounts.notRun} ${
                  outcomeCounts.notRun === 1 ? 'query was' : 'queries were'
                } not evaluated`,
                'data-test-subj': 'notRunQueriesWarningToast',
                toastLifeTimeMs: 10000,
              });
            }
          } else {
            setError('Error parsing experiment');
            console.error('Error parsing query evaluations:', parseResults.errors);
            setQueryEvaluations([]);
          }
        } else {
          setError('No matching experiment found');
        }
      } catch (err) {
        console.error('Failed to load experiment', err);
        setExperiment(null);
        setError('Error loading experiment data');
        console.error('Error loading experiment data:', err);
      } finally {
      }
    };

    fetchExperiment();
  }, [http, inputExperiment, dataSourceId]);

  useEffect(() => {
    let cancelled = false;
    const options = dataSourceId ? { query: { dataSourceId } } : {};
    setCompareListLoading(true);
    Promise.all([
      http.get(ServiceEndpoints.Experiments, options),
      http.get(ServiceEndpoints.SearchConfigurations, options),
    ])
      .then(([experimentsResponse, configurationsResponse]) => {
        if (cancelled) return;
        const hits = (response: any) => (response?.hits?.hits ?? []).map((hit: any) => hit._source);
        setAllExperiments(hits(experimentsResponse));
        setSearchConfigurationNames(
          new Map(hits(configurationsResponse).map((config: any) => [config.id, config.name]))
        );
      })
      .catch((err) => console.error('Failed to load experiments to compare with', err))
      .finally(() => !cancelled && setCompareListLoading(false));
    return () => {
      cancelled = true;
    };
  }, [http, dataSourceId]);

  useEffect(() => {
    if (!comparedExperiment || !querySet) {
      setCompareRows(null);
      return;
    }
    let cancelled = false;
    setCompareRowsLoading(true);
    loadEvaluationRows(
      http,
      comparedExperiment.source as { id: string; results?: unknown },
      getQueryTextsFromQuerySet(querySet.querySetQueries),
      dataSourceId
    )
      .then((result) => {
        if (cancelled) return;
        if (result.success) {
          setCompareRows(result.data);
        } else {
          setCompareRows(null);
          notifications.toasts.addDanger({
            title: 'Unable to load the experiment to compare with',
            text: result.errors.join(', '),
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCompareRows(null);
          notifications.toasts.addError(err, { title: 'Unable to load the experiment to compare with' });
        }
      })
      .finally(() => !cancelled && setCompareRowsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [http, comparedExperiment, querySet, dataSourceId, notifications]);

  const comparisonSeries = useMemo(() => {
    if (!comparedExperiment || !compareRows) {
      return null;
    }
    const comparedConfigName = searchConfigurationNames.get(
      comparedExperiment.searchConfigurationId
    );
    // Label by search configuration, which is what differs, unless the names don't tell them apart.
    const byConfig =
      searchConfiguration?.name && comparedConfigName && searchConfiguration.name !== comparedConfigName;
    return toComparisonSeries(
      {
        label: byConfig ? searchConfiguration.name : experiment?.name ?? inputExperiment.id,
        queries: queryEvaluations,
      },
      {
        label: byConfig ? (comparedConfigName as string) : comparedExperiment.name,
        queries: compareRows,
      }
    );
  }, [
    comparedExperiment,
    compareRows,
    searchConfigurationNames,
    searchConfiguration,
    experiment,
    inputExperiment.id,
    queryEvaluations,
  ]);

  const getStatusIndicator = (status: QueryEvaluationStatus, statusMessage?: string) => {
    // EuiHealth matches experiment listing status styling (see common_utils/status.ts).
    const statusConfig: Record<
      QueryEvaluationStatus,
      { color: 'success' | 'warning' | 'danger' | 'subdued'; label: string }
    > = {
      success: { color: 'success', label: 'Evaluated' },
      zero_results: { color: 'warning', label: 'Zero results' },
      failed: { color: 'danger', label: 'Failed' },
      not_run: { color: 'subdued', label: 'Not run' },
    };
    const config = statusConfig[status];

    const indicator = (
      <span data-test-subj={`queryStatus-${status}`}>
        <EuiHealth color={config.color}>{config.label}</EuiHealth>
      </span>
    );

    if (statusMessage) {
      return <EuiToolTip content={statusMessage}>{indicator}</EuiToolTip>;
    }

    return indicator;
  };

  function extractMetricNames(evaluations: QueryEvaluationRow[]): string[] {
    const successfulEvaluation = evaluations.find(
      (evaluation) => evaluation.status === 'success' && Object.keys(evaluation.metrics).length > 0
    );
    if (successfulEvaluation) {
      return Object.keys(successfulEvaluation.metrics);
    }
    return [];
  }

  const getBaseMetricName = (fullMetricName: string): string => {
    const parts = fullMetricName.split('@');
    return parts[0].toLowerCase();
  };

  useEffect(() => {
    if (experiment) {
      const metricNames = extractMetricNames(queryEvaluations);
      // metric tool tip texts
      const metricDescriptions: { [key: string]: string } = {
        ndcg: NDCG_TOOL_TIP,
        precision: PRECISION_TOOL_TIP,
        map: MAP_TOOL_TIP,
        coverage: COVERAGE_TOOL_TIP,
        recall: RECALL_TOOL_TIP,
        mrr: MRR_TOOL_TIP,
        dcg: DCG_TOOL_TIP,
      };

      const hasTook = queryEvaluations.some(
        (evaluation) => evaluation.took !== undefined && evaluation.took !== null
      );

      const columns: any[] = [
        {
          field: 'queryText',
          name: 'Query',
          dataType: 'string',
          sortable: true,
          render: (queryText: string) => (
            <EuiButtonEmpty onClick={() => handleQueryClick(queryText)} size="xs">
              {queryText}
            </EuiButtonEmpty>
          ),
          mobileOptions: queryMobileOptions(handleQueryClick),
        },
        {
          field: 'status',
          name: 'Status',
          dataType: 'string',
          sortable: true,
          mobileOptions: { header: false },
          render: (_status: QueryEvaluationStatus, row: QueryEvaluationRow) =>
            getStatusIndicator(row.status, row.statusMessage),
        },
      ];
      if (hasTook) {
        columns.push({
          field: 'took',
          name: (
            <EuiToolTip content={TOOK_TOOL_TIP}>
              <span>Time taken</span>
            </EuiToolTip>
          ),
          dataType: 'number',
          sortable: true,
          render: (_value: number | undefined, row: QueryEvaluationRow) => (
            <span data-test-subj="tookCell">{formatTook(row.took)}</span>
          ),
        });
      }
      metricNames.forEach((metricName) => {
        // Extract base name for tooltip lookup
        const baseMetricName = getBaseMetricName(metricName);
        const tooltipContent =
          metricDescriptions[baseMetricName] || `No description available for ${metricName}`;

        columns.push({
          field: 'metrics.' + metricName,
          name: (
            <EuiToolTip content={tooltipContent}>
              {/* The actual text that triggers the tooltip */}
              <span>{metricName}</span>
            </EuiToolTip>
          ),
          dataType: 'number',
          sortable: true,
          // On phones these are replaced by the single metrics grid added below.
          mobileOptions: hiddenOnMobile,
          render: (value: any, row: QueryEvaluationRow) => {
            if (row.status !== 'success') {
              return '—';
            }
            if (typeof value === 'number') {
              return new Intl.NumberFormat(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              }).format(value);
            }
            return '—';
          },
        });
      });
      if (metricNames.length > 0) {
        columns.push(buildMobileMetricsColumn(metricNames));
      }

      setTableColumns(columns);
      setLoading(false);
    }
  }, [experiment, queryEvaluations, handleQueryClick]);

  const findQueries = useCallback(
    async (search: any) => {
      const filteredQueryEntries = search
        ? queryEvaluations.filter((q) => q.queryText.includes(search))
        : queryEvaluations;
      return { hits: filteredQueryEntries, total: filteredQueryEntries.length };
    },
    [queryEvaluations]
  );

  const experimentDetails = (
    <EuiPanel hasBorder={true}>
      <EuiDescriptionList type="column" compressed>
        <EuiDescriptionListTitle>Experiment Type</EuiDescriptionListTitle>
        <EuiDescriptionListDescription>{experiment ? printType(experiment.type) : ''}</EuiDescriptionListDescription>
       
        <EuiDescriptionListTitle>Query Set</EuiDescriptionListTitle>
        <EuiDescriptionListDescription>
          <EuiButtonEmpty
            size="xs"
            {...reactRouterNavigate(history, `/querySet/view/${inputExperiment.querySetId}${dataSourceId ? `?dataSourceId=${dataSourceId}` : ''}`)}
          >
            {querySet?.name}
          </EuiButtonEmpty>
        </EuiDescriptionListDescription>
        <EuiDescriptionListTitle>Search Configuration</EuiDescriptionListTitle>
        <EuiDescriptionListDescription>
          <EuiButtonEmpty
            size="xs"
            {...reactRouterNavigate(
              history,
              `/searchConfiguration/view/${inputExperiment.searchConfigurationId}${dataSourceId ? `?dataSourceId=${dataSourceId}` : ''}`
            )}
          >
            {searchConfiguration?.name}
          </EuiButtonEmpty>
        </EuiDescriptionListDescription>
        <EuiDescriptionListTitle>Judgment Set</EuiDescriptionListTitle>
        <EuiDescriptionListDescription>
          <EuiButtonEmpty
            size="xs"
            {...reactRouterNavigate(history, `/judgment/view/${inputExperiment.judgmentId}${dataSourceId ? `?dataSourceId=${dataSourceId}` : ''}`)}
          >
            {judgmentSet?.name}
          </EuiButtonEmpty>
        </EuiDescriptionListDescription>
      </EuiDescriptionList>
    </EuiPanel>
  );

  const closeDocumentScores = () => {
    setSelectedQuery(null);
    setSelectedQueryScores([]);
  };

  const resultsPane = (
    <EuiPanel hasBorder paddingSize="l" className="srwQueryResultsPane">
      {error ? (
        <EuiCallOut title="Error" color="danger">
          <p>{error}</p>
        </EuiCallOut>
      ) : (
        <AnyTableListView
          key={`table-${queryEvaluations.length}`}
          entityName="Query"
          entityNamePlural="Queries"
          tableColumns={tableColumns}
          findItems={findQueries as any}
          loading={loading}
          initialPageSize={10}
          search={{
            box: {
              incremental: true,
              placeholder: 'Query...',
              schema: true,
            },
          }}
        />
      )}
      {selectedQuery && (
        <DocumentScoresModal
          queryText={selectedQuery}
          documentScores={selectedQueryScores}
          onClose={closeDocumentScores}
        />
      )}
    </EuiPanel>
  );

  return (
    <>
      {experimentDetails}
      <EuiSpacer size="m" />
      {experiment && (experiment.type === ExperimentType.POINTWISE_EVALUATION || experiment.type === ExperimentType.HYBRID_OPTIMIZER) && experiment.isScheduled && (
        <>
          <ScheduleDetails
            isScheduled={experiment.isScheduled}
            scheduledExperimentJob={scheduledExperimentJob}
          />
          <EuiSpacer size="m" />
        </>
      )}
      <ExperimentCompareSelector
        experiments={comparableExperiments}
        searchConfigurationNames={searchConfigurationNames}
        selectedId={compareId}
        isLoading={compareListLoading || compareRowsLoading}
        onCompareChange={handleCompareChange}
      />
      <EuiSpacer size="m" />
      {comparisonSeries ? (
        <>
          {currentListedExperiment?.size !== undefined &&
            comparedExperiment?.source.size !== undefined &&
            currentListedExperiment.size !== comparedExperiment.source.size && (
              <>
                <EuiCallOut
                  title="These experiments score a different number of results per query"
                  color="warning"
                  iconType="alert"
                  size="s"
                  data-test-subj="compareDifferentCutoffs"
                >
                  <p>
                    A scores the top {currentListedExperiment.size} results and B the top{' '}
                    {comparedExperiment.source.size}, so metrics such as NDCG and Precision are
                    measured at different cut-offs. Part of any difference comes from that, not
                    only from the search configuration.
                  </p>
                </EuiCallOut>
                <EuiSpacer size="m" />
              </>
            )}
          <MetricsComparisonPanel series={comparisonSeries} />
          <EuiSpacer size="m" />
          <MetricsDistributionComparison series={comparisonSeries} />
          <EuiSpacer size="m" />
          <QueryTimeComparison series={comparisonSeries} />
        </>
      ) : (
        <>
          <MetricsSummaryPanel
            metrics={successfulMetrics}
            tookValues={queryEvaluations
              .filter((query) => query.status === 'success')
              .map((query) => query.took)}
          />
          <EuiSpacer size="m" />
          <MetricsDistributionChart metrics={successfulMetrics} />
          <EuiSpacer size="m" />
          <QueryTimeChart queries={queryEvaluations} />
        </>
      )}
      <EuiSpacer size="m" />
      {resultsPane}
    </>
  );
};

export const EvaluationExperimentViewWithRouter = withRouter(EvaluationExperimentView);

export default EvaluationExperimentViewWithRouter;
