import { FlagsmithApiError } from '../../utils/errors.js';
import { createDiscoveryService } from './discoveryService.js';
import { flagsmithClient as defaultClient } from './flagsmithClient.js';

function resolveFeatureId(state) {
  if (state.feature && typeof state.feature === 'object') {
    return state.feature.id;
  }
  return state.feature;
}

function extractOptionValue(option) {
  if (!option || typeof option !== 'object') return null;

  return (
    option.string_value ??
    option.integer_value ??
    option.boolean_value ??
    option.float_value ??
    option.feature_state_value?.string_value ??
    option.feature_state_value?.integer_value ??
    option.feature_state_value?.boolean_value ??
    option.feature_state_value?.float_value ??
    option.value ??
    null
  );
}

function buildMultivariateOptionMap(projectFeature) {
  const map = new Map();
  const options = projectFeature?.multivariate_options || [];

  for (const option of options) {
    map.set(option.id, extractOptionValue(option));
  }

  return map;
}

function normalizeMultivariateValues(rawValues = [], optionMap = new Map()) {
  if (!Array.isArray(rawValues)) return [];

  return rawValues
    .map((entry) => {
      const optionObj =
        entry.multivariate_feature_option && typeof entry.multivariate_feature_option === 'object'
          ? entry.multivariate_feature_option
          : null;
      const optionId = optionObj ? optionObj.id : entry.multivariate_feature_option;
      const optionValue = optionObj
        ? extractOptionValue(optionObj) ?? optionMap.get(optionId) ?? null
        : optionMap.get(optionId) ?? null;

      return {
        featureStateValueId: entry.id ?? null,
        optionId,
        optionValue,
        percentageAllocation: Number(entry.percentage_allocation ?? 0)
      };
    })
    .sort((a, b) => {
      const valA = String(a.optionValue ?? '');
      const valB = String(b.optionValue ?? '');
      if (valA !== valB) return valA < valB ? -1 : 1;
      return Number(a.optionId ?? 0) - Number(b.optionId ?? 0);
    });
}

function compareStringsDeterministic(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function normalizeEnvironmentFlags({
  env,
  project = null,
  projectFeatures = [],
  rawStates = [],
  syncedAt = new Date().toISOString()
}) {
  const baseStateByFeatureId = new Map();
  const segmentOverrideCounts = new Map();

  for (const state of rawStates) {
    const featureId = resolveFeatureId(state);

    if (state.feature_segment !== null && state.feature_segment !== undefined) {
      segmentOverrideCounts.set(featureId, (segmentOverrideCounts.get(featureId) || 0) + 1);
      continue;
    }

    if (state.identity !== null && state.identity !== undefined) {
      continue;
    }

    baseStateByFeatureId.set(featureId, state);
  }

  const flags = [];

  for (const feature of projectFeatures) {
    const state = baseStateByFeatureId.get(feature.id);
    const optionMap = buildMultivariateOptionMap(feature);
    const presentInEnvironment = Boolean(state);

    flags.push({
      featureId: feature.id,
      featureName: feature.name,
      featureType: feature.type || 'STANDARD',
      description: feature.description || '',
      isArchived: Boolean(feature.is_archived),
      presentInEnvironment,
      featureStateId: state ? state.id : null,
      enabled: state ? Boolean(state.enabled) : null,
      featureStateValue: state ? state.feature_state_value ?? null : null,
      multivariateValues: state
        ? normalizeMultivariateValues(state.multivariate_feature_state_values, optionMap)
        : [],
      segmentOverrideCount: segmentOverrideCounts.get(feature.id) || 0,
      hasEnvironmentState: presentInEnvironment
    });
  }

  flags.sort((a, b) => compareStringsDeterministic(a.featureName, b.featureName));

  return {
    environment: {
      environmentId: env.id,
      name: env.name,
      projectId: env.project,
      projectName: project?.name || `Project #${env.project}`,
      useV2Versioning: Boolean(env.use_v2_feature_versioning),
      lastSyncedAt: syncedAt
    },
    totalFlags: flags.length,
    enabledCount: flags.filter((f) => f.enabled === true).length,
    flags
  };
}

export function createFlagReaderService(
  client = defaultClient,
  discovery = createDiscoveryService(client)
) {
  async function getProjectFeatures(projectId) {
    return client.fetchAllPages(`/api/v1/projects/${encodeURIComponent(projectId)}/features/`);
  }

  async function getEnvironmentFeatureStates(environmentApiKey) {
    return client.fetchAllPages(
      `/api/v1/environments/${encodeURIComponent(environmentApiKey)}/featurestates/`
    );
  }

  async function getNormalizedFlagsForEnvironment(environmentIdentifier) {
    const projects = await discovery.listProjects();
    const env = await discovery.findEnvironment(environmentIdentifier, projects);

    const project = projects.find((p) => p.id === env.project) || null;
    const [projectFeatures, rawStates] = await Promise.all([
      getProjectFeatures(env.project),
      getEnvironmentFeatureStates(env.api_key)
    ]);

    return normalizeEnvironmentFlags({
      env,
      project,
      projectFeatures,
      rawStates,
      syncedAt: new Date().toISOString()
    });
  }

  async function getNormalizedFlagsBatch(environmentIdentifiers) {
    // Fetch projects once and resolve environments per project to avoid duplicate calls
    const projects = await discovery.listProjects();
    const resolvedEnvs = await discovery.findEnvironments(environmentIdentifiers, projects);

    const projectById = new Map(projects.map((p) => [p.id, p]));
    const uniqueProjectIds = [...new Set(resolvedEnvs.map((e) => e.project))];

    const projectFeatureSettled = await Promise.allSettled(
      uniqueProjectIds.map(async (projectId) => ({
        projectId,
        features: await getProjectFeatures(projectId)
      }))
    );

    const featuresByProjectId = new Map();
    const projectErrors = [];

    projectFeatureSettled.forEach((result, idx) => {
      const projectId = uniqueProjectIds[idx];
      if (result.status === 'fulfilled') {
        featuresByProjectId.set(projectId, result.value.features);
      } else {
        projectErrors.push({
          projectId,
          code: result.reason?.code || 'FLAGSMITH_UPSTREAM_ERROR',
          message: result.reason?.message || 'Failed to retrieve project feature definitions.'
        });
      }
    });

    const stateSettled = await Promise.allSettled(
      resolvedEnvs.map(async (env) => ({
        envId: env.id,
        rawStates: await getEnvironmentFeatureStates(env.api_key)
      }))
    );

    const failedEnvironments = [];
    const normalizedEnvironments = [];
    const syncedAt = new Date().toISOString();

    resolvedEnvs.forEach((env, idx) => {
      const stateResult = stateSettled[idx];
      const projectError = projectErrors.find((pe) => pe.projectId === env.project);

      if (projectError) {
        failedEnvironments.push({
          environmentId: env.id,
          name: env.name,
          code: projectError.code,
          message: projectError.message
        });
        return;
      }

      if (stateResult.status === 'rejected') {
        failedEnvironments.push({
          environmentId: env.id,
          name: env.name,
          code: stateResult.reason?.code || 'FLAGSMITH_UPSTREAM_ERROR',
          message: stateResult.reason?.message || 'Failed to retrieve environment feature states.'
        });
        return;
      }

      normalizedEnvironments.push(
        normalizeEnvironmentFlags({
          env,
          project: projectById.get(env.project) || null,
          projectFeatures: featuresByProjectId.get(env.project) || [],
          rawStates: stateResult.value.rawStates,
          syncedAt
        })
      );
    });

    if (failedEnvironments.length > 0) {
      const error = new FlagsmithApiError(
        502,
        'FLAGSMITH_PARTIAL_FAILURE',
        `Failed to retrieve complete upstream state for environment(s): ${failedEnvironments
          .map((f) => f.name)
          .join(', ')}.`
      );
      error.details = {
        failedEnvironments,
        succeededEnvironmentIds: normalizedEnvironments.map((e) => e.environment.environmentId)
      };
      throw error;
    }

    return normalizedEnvironments;
  }

  return {
    getProjectFeatures,
    getEnvironmentFeatureStates,
    getNormalizedFlagsForEnvironment,
    getNormalizedFlagsBatch
  };
}

export const flagReaderService = createFlagReaderService();
