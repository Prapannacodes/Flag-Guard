import { EnvironmentSetting } from '../models/EnvironmentSetting.js';
import { ValidationError } from '../utils/errors.js';
import { flagReaderService as defaultFlagReaderService } from './flagsmith/flagReaderService.js';

function compareStringsDeterministic(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function canonicalValueSignature(value) {
  if (value === undefined) return 'undefined';
  return JSON.stringify(value);
}

function formatReadableValue(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') return `"${value}"`;
  return JSON.stringify(value);
}

function canonicalMultivariateSignature(multivariateValues = []) {
  const normalized = multivariateValues
    .map((entry) => ({
      value: entry.optionValue ?? null,
      percentage: Number(entry.percentageAllocation ?? 0)
    }))
    .sort((a, b) => {
      const sA = canonicalValueSignature(a.value);
      const sB = canonicalValueSignature(b.value);
      return compareStringsDeterministic(sA, sB);
    });

  return JSON.stringify(normalized);
}

function formatMultivariateSummary(multivariateValues = []) {
  if (!multivariateValues || multivariateValues.length === 0) return 'none';
  return multivariateValues
    .map((entry) => `${formatReadableValue(entry.optionValue)} (${entry.percentageAllocation}%)`)
    .join(', ');
}

export function compareNormalizedEnvironments(envPayloads, stageLookup = new Map()) {
  if (!Array.isArray(envPayloads) || envPayloads.length < 2) {
    throw new ValidationError('At least two environments are required for comparison.');
  }

  const comparedAt = new Date().toISOString();

  const environmentSummaries = envPayloads.map((payload) => {
    const setting = stageLookup.get(payload.environment.environmentId);
    return {
      environmentId: payload.environment.environmentId,
      name: payload.environment.name,
      projectId: payload.environment.projectId,
      projectName: payload.environment.projectName,
      stage: setting?.stage || 'other',
      isProtected: Boolean(setting?.isProtected),
      useV2Versioning: Boolean(payload.environment.useV2Versioning),
      totalFlags: payload.totalFlags,
      enabledCount: payload.enabledCount,
      lastSyncedAt: payload.environment.lastSyncedAt
    };
  });

  const flagMapsByEnv = envPayloads.map(
    (payload) => new Map(payload.flags.map((flag) => [flag.featureName, flag]))
  );

  const allFeatureNames = new Set();
  for (const payload of envPayloads) {
    for (const flag of payload.flags) {
      allFeatureNames.add(flag.featureName);
    }
  }

  const sortedFeatureNames = [...allFeatureNames].sort(compareStringsDeterministic);

  const byDifferenceCode = {
    MISSING_IN_ENVIRONMENT: 0,
    ENABLED_STATE_DIFF: 0,
    VALUE_DIFF: 0,
    MULTIVARIATE_DIFF: 0,
    FEATURE_TYPE_DIFF: 0,
    ARCHIVED_STATE_DIFF: 0,
    SEGMENT_OVERRIDE_DIFF: 0
  };

  let matchingCount = 0;
  let mismatchCount = 0;
  let missingCount = 0;

  const features = sortedFeatureNames.map((featureName) => {
    const perEnvironment = envPayloads.map((payload, idx) => {
      const flag = flagMapsByEnv[idx].get(featureName) || null;
      const present = Boolean(flag && flag.presentInEnvironment !== false);

      return {
        environmentId: payload.environment.environmentId,
        environmentName: payload.environment.name,
        present,
        featureId: flag ? flag.featureId : null,
        featureStateId: flag ? flag.featureStateId : null,
        featureType: flag ? flag.featureType : null,
        enabled: present ? flag.enabled : null,
        value: present ? flag.featureStateValue : null,
        multivariateValues: present ? flag.multivariateValues : [],
        isArchived: flag ? flag.isArchived : null,
        segmentOverrideCount: present ? flag.segmentOverrideCount : null
      };
    });

    const presentEntries = perEnvironment.filter((entry) => entry.present);
    const missingEntries = perEnvironment.filter((entry) => !entry.present);
    const differences = [];

    if (missingEntries.length > 0) {
      differences.push({
        code: 'MISSING_IN_ENVIRONMENT',
        field: 'presence',
        summary: `Missing in: ${missingEntries.map((e) => e.environmentName).join(', ')}`,
        missingEnvironments: missingEntries.map((e) => e.environmentName),
        presentEnvironments: presentEntries.map((e) => e.environmentName)
      });
    }

    if (presentEntries.length >= 2) {
      const uniqueTypes = new Set(presentEntries.map((e) => e.featureType));
      if (uniqueTypes.size > 1) {
        differences.push({
          code: 'FEATURE_TYPE_DIFF',
          field: 'featureType',
          summary: presentEntries
            .map((e) => `${e.environmentName}: ${e.featureType}`)
            .join(' | ')
        });
      }

      const uniqueArchived = new Set(presentEntries.map((e) => Boolean(e.isArchived)));
      if (uniqueArchived.size > 1) {
        differences.push({
          code: 'ARCHIVED_STATE_DIFF',
          field: 'isArchived',
          summary: presentEntries
            .map((e) => `${e.environmentName}: ${e.isArchived ? 'ARCHIVED' : 'ACTIVE'}`)
            .join(' | ')
        });
      }

      const uniqueEnabled = new Set(presentEntries.map((e) => Boolean(e.enabled)));
      if (uniqueEnabled.size > 1) {
        differences.push({
          code: 'ENABLED_STATE_DIFF',
          field: 'enabled',
          summary: presentEntries
            .map((e) => `${e.environmentName}: ${e.enabled ? 'ON' : 'OFF'}`)
            .join(' | ')
        });
      }

      const uniqueValues = new Set(presentEntries.map((e) => canonicalValueSignature(e.value)));
      if (uniqueValues.size > 1) {
        differences.push({
          code: 'VALUE_DIFF',
          field: 'featureStateValue',
          summary: presentEntries
            .map((e) => `${e.environmentName}: ${formatReadableValue(e.value)}`)
            .join(' | ')
        });
      }

      const uniqueMultivariate = new Set(
        presentEntries.map((e) => canonicalMultivariateSignature(e.multivariateValues))
      );
      if (uniqueMultivariate.size > 1) {
        differences.push({
          code: 'MULTIVARIATE_DIFF',
          field: 'multivariateValues',
          summary: presentEntries
            .map((e) => `${e.environmentName}: ${formatMultivariateSummary(e.multivariateValues)}`)
            .join(' | ')
        });
      }

      const uniqueSegmentCounts = new Set(
        presentEntries.map((e) => Number(e.segmentOverrideCount ?? 0))
      );
      if (uniqueSegmentCounts.size > 1) {
        differences.push({
          code: 'SEGMENT_OVERRIDE_DIFF',
          field: 'segmentOverrideCount',
          summary: presentEntries
            .map((e) => `${e.environmentName}: ${e.segmentOverrideCount} segment override(s)`)
            .join(' | ')
        });
      }
    }

    for (const diff of differences) {
      byDifferenceCode[diff.code] = (byDifferenceCode[diff.code] || 0) + 1;
    }

    let status = 'MATCH';
    if (missingEntries.length > 0) {
      status = 'MISSING';
      missingCount += 1;
    } else if (differences.length > 0) {
      status = 'MISMATCH';
      mismatchCount += 1;
    } else {
      matchingCount += 1;
    }

    const firstPresent = presentEntries[0] || null;
    const referenceFlag =
      envPayloads
        .map((p) => p.flags.find((f) => f.featureName === featureName))
        .find(Boolean) || null;

    return {
      featureName,
      featureType: firstPresent?.featureType || referenceFlag?.featureType || 'STANDARD',
      description: referenceFlag?.description || '',
      status,
      isDrifted: status !== 'MATCH',
      differences,
      environments: perEnvironment
    };
  });

  return {
    mode: envPayloads.length === 2 ? 'two_way' : 'three_way',
    comparedAt,
    environments: environmentSummaries,
    summary: {
      totalFlags: features.length,
      matchingCount,
      mismatchCount,
      missingCount,
      driftedCount: mismatchCount + missingCount,
      byDifferenceCode
    },
    features
  };
}

export function resolveEnvironmentIdsFromQuery(query = {}) {
  if (query.environments) {
    return query.environments.split(',').map((id) => id.trim());
  }

  const src = query.source || query.sourceEnvId;
  const tgt = query.target || query.targetEnvId;
  const mid = query.staging;

  if (!src || !tgt) {
    throw new ValidationError('Provide source and target environment IDs.');
  }

  return mid ? [src, mid, tgt] : [src, tgt];
}

export function createDriftService(
  readerService = defaultFlagReaderService,
  settingModel = EnvironmentSetting
) {
  async function compareEnvironments(query) {
    const requestedIds = resolveEnvironmentIdsFromQuery(query);
    const normalizedEnvironments = await readerService.getNormalizedFlagsBatch(requestedIds);

    let stageLookup = new Map();
    if (settingModel?.db?.readyState === 1) {
      const envIds = normalizedEnvironments.map((e) => e.environment.environmentId);
      const settings = await settingModel.find({ flagsmithEnvId: { $in: envIds } }).lean();
      stageLookup = new Map(settings.map((s) => [s.flagsmithEnvId, s]));
    }

    return compareNormalizedEnvironments(normalizedEnvironments, stageLookup);
  }

  return {
    compareEnvironments
  };
}

export const driftService = createDriftService();
