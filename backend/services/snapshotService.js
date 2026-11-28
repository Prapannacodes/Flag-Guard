import crypto from 'node:crypto';
import { EnvironmentSnapshot } from '../models/EnvironmentSnapshot.js';
import { AppError, NotFoundError } from '../utils/errors.js';

function sortDeterministic(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function normalizeFlagForHash(flag) {
  const mv = Array.isArray(flag.multivariateValues)
    ? flag.multivariateValues
        .map((entry) => ({
          optionValue: entry.optionValue ?? null,
          percentageAllocation: Number(entry.percentageAllocation ?? 0)
        }))
        .sort((a, b) => sortDeterministic(JSON.stringify(a.optionValue), JSON.stringify(b.optionValue)))
    : [];

  return {
    featureName: flag.featureName,
    presentInEnvironment: flag.presentInEnvironment !== false,
    enabled: Boolean(flag.enabled),
    featureStateValue: flag.featureStateValue ?? null,
    multivariateValues: mv
  };
}

export function computeCanonicalStateHash(flags = []) {
  const canonical = flags
    .map(normalizeFlagForHash)
    .sort((a, b) => sortDeterministic(a.featureName, b.featureName));

  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function createSnapshotService(snapshotModel = EnvironmentSnapshot) {
  async function captureAndSaveSnapshot({
    envPayload,
    stage = 'other',
    sourceEnvPayload = null,
    sourceStage = 'other',
    operationType,
    operationRef = null,
    actor
  }) {
    const capturedFeatures = (envPayload.flags || [])
      .filter((flag) => flag.presentInEnvironment !== false && flag.featureStateId !== null)
      .map((flag) => ({
        featureId: flag.featureId,
        featureName: flag.featureName,
        featureType: flag.featureType || 'STANDARD',
        featureStateId: flag.featureStateId,
        enabled: Boolean(flag.enabled),
        featureStateValue: flag.featureStateValue ?? null,
        multivariateValues: (flag.multivariateValues || []).map((mv) => ({
          featureStateValueId: mv.featureStateValueId ?? null,
          optionId: mv.optionId,
          optionValue: mv.optionValue ?? null,
          percentageAllocation: Number(mv.percentageAllocation ?? 0)
        }))
      }));

    const stateHash = computeCanonicalStateHash(envPayload.flags || []);

    const doc = await snapshotModel.create({
      projectId: envPayload.environment.projectId,
      projectName: envPayload.environment.projectName || '',
      sourceEnvironment: sourceEnvPayload
        ? {
            envId: sourceEnvPayload.environment.environmentId,
            name: sourceEnvPayload.environment.name,
            stage: sourceStage,
            useV2Versioning: Boolean(sourceEnvPayload.environment.useV2Versioning)
          }
        : null,
      targetEnvironment: {
        envId: envPayload.environment.environmentId,
        name: envPayload.environment.name,
        stage,
        useV2Versioning: Boolean(envPayload.environment.useV2Versioning)
      },
      capturedFeatures,
      flagCount: capturedFeatures.length,
      stateHash,
      snapshotTimestamp: new Date(),
      operationType,
      operationRef,
      capturedBy: actor.id
    });

    const verified = await snapshotModel.findById(doc._id).lean();
    if (!verified) {
      throw new AppError(
        500,
        'SNAPSHOT_PERSISTENCE_FAILED',
        'Pre-change snapshot could not be verified in MongoDB.'
      );
    }

    return verified;
  }

  async function getSnapshotById(snapshotId) {
    const snapshot = await snapshotModel.findById(snapshotId).lean();
    if (!snapshot) {
      throw new NotFoundError(`Snapshot '${snapshotId}' was not found.`, 'SNAPSHOT_NOT_FOUND');
    }
    return snapshot;
  }

  async function listSnapshots({ page = 1, limit = 20, environmentId } = {}) {
    const filter = {};
    if (environmentId) {
      const parsedId = Number.parseInt(environmentId, 10);
      if (!Number.isNaN(parsedId)) {
        filter['targetEnvironment.envId'] = parsedId;
      }
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      snapshotModel
        .find(filter)
        .sort({ snapshotTimestamp: -1 })
        .skip(skip)
        .limit(limit)
        .populate('capturedBy', 'email displayName role')
        .lean(),
      snapshotModel.countDocuments(filter)
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit))
      }
    };
  }

  return {
    captureAndSaveSnapshot,
    getSnapshotById,
    listSnapshots
  };
}

export const snapshotService = createSnapshotService();
