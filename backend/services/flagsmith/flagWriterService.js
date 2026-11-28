import { FlagsmithApiError } from '../../utils/errors.js';
import { createDiscoveryService } from './discoveryService.js';
import { flagsmithClient as defaultClient } from './flagsmithClient.js';

export function createFlagWriterService(
  client = defaultClient,
  discovery = createDiscoveryService(client)
) {
  async function resolveWritableEnvironment(environmentIdentifier) {
    const env = await discovery.findEnvironment(environmentIdentifier);

    if (env.use_v2_feature_versioning) {
      throw new FlagsmithApiError(
        400,
        'V2_VERSIONING_UNSUPPORTED',
        `Environment '${env.name}' uses Feature Versioning v2; direct v1 state updates are blocked to preserve the version graph.`
      );
    }

    return env;
  }

  async function updateFeatureState({
    env,
    featureId,
    featureStateId,
    featureType = 'STANDARD',
    enabled,
    featureStateValue = null,
    multivariateValues = []
  }) {
    if (!env || !env.api_key) {
      throw new FlagsmithApiError(
        400,
        'INVALID_TARGET_ENVIRONMENT',
        'Resolved Flagsmith environment with API key is required for writes.'
      );
    }

    if (env.use_v2_feature_versioning) {
      throw new FlagsmithApiError(
        400,
        'V2_VERSIONING_UNSUPPORTED',
        `Environment '${env.name}' uses Feature Versioning v2; direct v1 state updates are blocked.`
      );
    }

    if (!featureStateId) {
      throw new FlagsmithApiError(
        400,
        'MISSING_FEATURE_STATE_ID',
        'Target feature_state_id is required to update an existing feature state.'
      );
    }

    const payload = {
      feature: featureId,
      environment: env.id,
      enabled: Boolean(enabled),
      feature_state_value: featureStateValue ?? null,
      multivariate_feature_state_values:
        featureType === 'MULTIVARIATE'
          ? (multivariateValues || []).map((mv) => ({
              ...(mv.featureStateValueId ? { id: mv.featureStateValueId } : {}),
              multivariate_feature_option: mv.optionId,
              percentage_allocation: Number(mv.percentageAllocation)
            }))
          : []
    };

    return client.request(
      `/api/v1/environments/${encodeURIComponent(env.api_key)}/featurestates/${encodeURIComponent(
        featureStateId
      )}/`,
      {
        method: 'PUT',
        body: payload
      }
    );
  }

  return {
    resolveWritableEnvironment,
    updateFeatureState
  };
}

export const flagWriterService = createFlagWriterService();
