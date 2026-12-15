/*
 * Copyright OpenSearch Contributors
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { EuiComboBox, EuiComboBoxOptionOption, EuiFormRow, EuiPanel, EuiText } from '@elastic/eui';
import { ComparableExperiment } from '../utils/comparable_experiments';

interface ExperimentCompareSelectorProps {
  experiments: ComparableExperiment[];
  searchConfigurationNames: Map<string, string>;
  selectedId: string | null;
  isLoading: boolean;
  onCompareChange: (experimentId: string | null) => void;
}

const formatDate = (timestamp?: string) => {
  const date = timestamp ? new Date(timestamp) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : '';
};

export const ExperimentCompareSelector: React.FC<ExperimentCompareSelectorProps> = ({
  experiments,
  searchConfigurationNames,
  selectedId,
  isLoading,
  onCompareChange,
}) => {
  const options: Array<EuiComboBoxOptionOption<string>> = experiments.map((experiment) => {
    const configName =
      searchConfigurationNames.get(experiment.searchConfigurationId) ??
      experiment.searchConfigurationId;
    return {
      label: [
        experiment.name,
        configName,
        experiment.source.size !== undefined ? `top ${experiment.source.size}` : '',
        formatDate(experiment.timestamp),
      ]
        .filter(Boolean)
        .join(' · '),
      value: experiment.id,
    };
  });
  const selected = options.filter((option) => option.value === selectedId);

  return (
    <EuiPanel paddingSize="m" data-test-subj="experimentCompareSelector">
      <EuiFormRow
        label="Compare with"
        fullWidth
        helpText={
          experiments.length === 0
            ? 'No other completed evaluation uses this query set and judgments yet. Run one with a different search configuration to compare.'
            : 'Completed evaluations with the same query set and judgments, so differences come from the search configuration.'
        }
      >
        <EuiComboBox
          fullWidth
          placeholder={
            experiments.length === 0 ? 'No comparable experiments' : 'Select an experiment'
          }
          singleSelection={{ asPlainText: true }}
          options={options}
          selectedOptions={selected}
          isDisabled={experiments.length === 0}
          isLoading={isLoading}
          onChange={(choices) => onCompareChange(choices[0]?.value ?? null)}
          data-test-subj="experimentCompareComboBox"
        />
      </EuiFormRow>
      {selectedId && selected.length === 0 && !isLoading && (
        <EuiText size="s" color="danger">
          The experiment to compare with ({selectedId}) wasn&apos;t found, or doesn&apos;t use the
          same query set and judgments.
        </EuiText>
      )}
    </EuiPanel>
  );
};
