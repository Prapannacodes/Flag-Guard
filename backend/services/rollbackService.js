import { EnvironmentSetting } from '../models/EnvironmentSetting.js';
import { Promotion } from '../models/Promotion.js';
import { AppError, ValidationError } from '../utils/errors.js';
import { inferStageFromName } from './environmentService.js';
import { flagReaderService as defaultFlagReaderService } from './flagsmith/flagReaderService.js';
import { flagWriterService as defaultFlagWriterService } from './flagsmith/flagWriterService.js';
import { recordActivity as defaultRecordActivity } from './historyService.js';
import {
  computeCanonicalStateHash,
  normalizeFlagForHash,
  snapshotService as defaultSnapshotService
} from './snapshotService.js';

function statesDiffer(flagA, flagB) {
  return (
    JSON.stringify(normalizeFlagForHash(flagA)) !== JSON.stringify(normalizeFlagForHash(flagB))
  );
}

export function createRollbackService({
  readerService = defaultFlagReaderService,
  writerService = defaultFlagWriterService,
  snapshotSvc = defaultSnapshotService,
  promotionModel = Promotion,
  settingModel = EnvironmentSetting,
  activityRecorder = defaultRecordActivity
} = {}) {
  async function loadTargetProtection(envId, stage) {
    if (settingModel?.db && settingModel.db.readyState === 1) {
      const setting = await settingModel.findOne({ flagsmithEnvId: envId }).lean();
      if (setting) return Boolean(setting.isProtected);
    }
    return stage === 'production';
  }

  async function rollbackSnapshot(
    snapshotId,
    { confirm = false, expectedTargetStateHash, confirmTargetName, acknowledgeConflicts = false, notes = '' } = {},
    actor
  ) {
    const snapshot = await snapshotSvc.getSnapshotById(snapshotId);
    const targetEnvId = snapshot.targetEnvironment.envId;

    const linkedPromotion = snapshot.operationRef
      ? await promotionModel.findById(snapshot.operationRef).lean()
      : null;

    const liveTargetPayload = await readerService.getNormalizedFlagsForEnvironment(targetEnvId);
    const currentTargetStateHash = computeCanonicalStateHash(liveTargetPayload.flags);
    const targetIsProtected = await loadTargetProtection(
      targetEnvId,
      snapshot.targetEnvironment.stage || inferStageFromName(snapshot.targetEnvironment.name)
    );

    const liveByName = new Map(liveTargetPayload.flags.map((f) => [f.featureName, f]));
    const snapshotByName = new Map(snapshot.capturedFeatures.map((f) => [f.featureName, f]));

    const promotedAfterByName = new Map();
    if (linkedPromotion?.executionResults?.length) {
      for (const resItem of linkedPromotion.executionResults) {
        if (resItem.status === 'succeeded') {
          promotedAfterByName.set(resItem.featureName, resItem.afterState);
        }
      }
    }

    const changesRequired = [];
    const conflicts = [];
    const blockedItems = [];

    for (const snapFlag of snapshot.capturedFeatures) {
      const liveFlag = liveByName.get(snapFlag.featureName);

      if (!liveFlag || !liveFlag.presentInEnvironment || liveFlag.featureStateId === null) {
        blockedItems.push({
          featureName: snapFlag.featureName,
          reason: 'Feature no longer exists in target environment.'
        });
        continue;
      }

      if (!statesDiffer(snapFlag, liveFlag)) {
        continue;
      }

      let isConflict = false;
      let conflictReason = null;

      if (linkedPromotion) {
        if (!promotedAfterByName.has(snapFlag.featureName)) {
          isConflict = true;
          conflictReason =
            'Feature was modified externally after snapshot capture and was not part of the linked promotion.';
        } else {
          const expectedPostPromotion = {
            featureName: snapFlag.featureName,
            presentInEnvironment: true,
            ...promotedAfterByName.get(snapFlag.featureName)
          };
          if (statesDiffer(expectedPostPromotion, liveFlag)) {
            isConflict = true;
            conflictReason =
              'Feature was modified externally after the linked promotion completed; rolling back will overwrite post-promotion edits.';
          }
        }
      } else if (snapshot.operationType !== 'manual') {
        isConflict = true;
        conflictReason = 'Target state differs from snapshot without an active linked promotion record.';
      }

      const item = {
        featureName: snapFlag.featureName,
        featureId: liveFlag.featureId,
        featureStateId: liveFlag.featureStateId,
        featureType: liveFlag.featureType,
        currentValue: {
          enabled: liveFlag.enabled,
          featureStateValue: liveFlag.featureStateValue,
          multivariateValues: liveFlag.multivariateValues
        },
        restoreValue: {
          enabled: snapFlag.enabled,
          featureStateValue: snapFlag.featureStateValue,
          multivariateValues: snapFlag.multivariateValues
        },
        isConflict,
        conflictReason
      };

      if (isConflict) {
        conflicts.push(item);
      }
      changesRequired.push(item);
    }

    const untrackedNewFeatures = liveTargetPayload.flags
      .filter((f) => !snapshotByName.has(f.featureName))
      .map((f) => f.featureName);

    // Preview mode
    if (!confirm) {
      const useV2Versioning = Boolean(liveTargetPayload.environment.useV2Versioning);
      const v2BlockedReason = useV2Versioning
        ? `Target environment '${snapshot.targetEnvironment.name}' uses Feature Versioning v2; direct v1 rollback writes are blocked to preserve the version graph.`
        : null;

      await activityRecorder({
        actionType: 'rollback_preview',
        affectedEnvironment: {
          envId: targetEnvId,
          name: snapshot.targetEnvironment.name,
          stage: snapshot.targetEnvironment.stage
        },
        status: 'succeeded',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        snapshotRef: snapshot._id,
        details: {
          changesCount: changesRequired.length,
          conflictsCount: conflicts.length,
          blockedCount: blockedItems.length,
          useV2Versioning
        }
      });

      return {
        mode: 'preview',
        snapshotId: String(snapshot._id),
        snapshotTimestamp: snapshot.snapshotTimestamp,
        targetEnvironment: {
          ...snapshot.targetEnvironment,
          isProtected: targetIsProtected,
          useV2Versioning
        },
        useV2Versioning,
        v2BlockedReason,
        currentTargetStateHash,
        canApply: !useV2Versioning && blockedItems.length === 0,
        requiresConflictAcknowledgement: conflicts.length > 0,
        requiresProtectedConfirmation: targetIsProtected,
        changesRequired,
        conflicts,
        blockedItems,
        untrackedNewFeatures
      };
    }

    // Confirmed rollback validation
    if (!expectedTargetStateHash || expectedTargetStateHash !== currentTargetStateHash) {
      throw new AppError(
        409,
        'STALE_ROLLBACK_PREVIEW',
        'Target environment changed since rollback preview (or expectedTargetStateHash missing). Re-preview rollback before confirming.'
      );
    }

    if (targetIsProtected && confirmTargetName !== snapshot.targetEnvironment.name) {
      throw new ValidationError(
        `Target environment '${snapshot.targetEnvironment.name}' is protected. confirmTargetName must match '${snapshot.targetEnvironment.name}'.`
      );
    }

    if (conflicts.length > 0 && !acknowledgeConflicts) {
      await activityRecorder({
        actionType: 'rollback',
        affectedEnvironment: {
          envId: targetEnvId,
          name: snapshot.targetEnvironment.name,
          stage: snapshot.targetEnvironment.stage
        },
        status: 'failed',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        snapshotRef: snapshot._id,
        details: {
          reason: 'rollback_conflict',
          conflictFeatures: conflicts.map((c) => c.featureName)
        }
      });

      throw new AppError(
        409,
        'ROLLBACK_CONFLICT',
        'Post-snapshot changes detected on target environment. Review conflicts and set acknowledgeConflicts: true to proceed.',
        { conflicts, changesRequired }
      );
    }

    if (blockedItems.length > 0) {
      throw new ValidationError(
        'Cannot complete rollback because some features no longer exist in target environment.',
        blockedItems
      );
    }

    if (changesRequired.length === 0) {
      await activityRecorder({
        actionType: 'rollback',
        affectedEnvironment: {
          envId: targetEnvId,
          name: snapshot.targetEnvironment.name,
          stage: snapshot.targetEnvironment.stage
        },
        status: 'succeeded',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        snapshotRef: snapshot._id,
        details: { alreadyRestored: true }
      });

      return {
        mode: 'executed',
        snapshotId: String(snapshot._id),
        status: 'succeeded',
        alreadyRestored: true,
        verified: true,
        results: [],
        verifiedFeatures: []
      };
    }

    const writableEnv = await writerService.resolveWritableEnvironment(targetEnvId);

    // Save a safety pre_rollback snapshot before restoring (never deleting the original snapshot)
    const preRollbackSnapshot = await snapshotSvc.captureAndSaveSnapshot({
      envPayload: liveTargetPayload,
      stage: snapshot.targetEnvironment.stage,
      operationType: 'pre_rollback',
      operationRef: snapshot.operationRef || null,
      actor
    });

    const results = [];
    for (const change of changesRequired) {
      try {
        await writerService.updateFeatureState({
          env: writableEnv,
          featureId: change.featureId,
          featureStateId: change.featureStateId,
          featureType: change.featureType,
          enabled: change.restoreValue.enabled,
          featureStateValue: change.restoreValue.featureStateValue,
          multivariateValues: change.restoreValue.multivariateValues
        });

        results.push({
          featureName: change.featureName,
          status: 'succeeded',
          previousValue: change.currentValue,
          restoredValue: change.restoreValue,
          errorMessage: null
        });
      } catch (err) {
        results.push({
          featureName: change.featureName,
          status: 'failed',
          previousValue: change.currentValue,
          restoredValue: change.restoreValue,
          errorMessage: err.message
        });
      }
    }

    const succeededCount = results.filter((r) => r.status === 'succeeded').length;
    const failedCount = results.filter((r) => r.status === 'failed').length;

    let finalStatus = 'succeeded';
    if (failedCount > 0 && succeededCount > 0) {
      finalStatus = 'partially_failed';
    } else if (failedCount > 0) {
      finalStatus = 'failed';
    }

    // Re-fetch live target environment and verify restored values
    const verifiedTarget = await readerService.getNormalizedFlagsForEnvironment(targetEnvId);
    const verifiedByName = new Map(verifiedTarget.flags.map((f) => [f.featureName, f]));

    const verificationChecks = changesRequired.map((change) => {
      const snapFlag = snapshotByName.get(change.featureName);
      const liveActual = verifiedByName.get(change.featureName);
      const matchesSnapshot = Boolean(liveActual && !statesDiffer(snapFlag, liveActual));
      return {
        featureName: change.featureName,
        matchesSnapshot
      };
    });

    const verified =
      failedCount === 0 && verificationChecks.every((check) => check.matchesSnapshot);

    if (!verified && finalStatus === 'succeeded') {
      finalStatus = 'failed';
    }

    for (const item of results) {
      await activityRecorder({
        actionType: 'rollback',
        affectedEnvironment: {
          envId: targetEnvId,
          name: snapshot.targetEnvironment.name,
          stage: snapshot.targetEnvironment.stage
        },
        changedFeature: item.featureName,
        previousValue: item.previousValue,
        newValue: item.restoredValue,
        status: item.status === 'succeeded' && verified ? 'succeeded' : item.status === 'succeeded' ? 'partially_failed' : 'failed',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        promotionRef: snapshot.operationRef || null,
        snapshotRef: snapshot._id,
        details: {
          verified,
          notes,
          preRollbackSnapshotId: String(preRollbackSnapshot._id),
          ...(item.errorMessage ? { error: item.errorMessage } : {})
        }
      });
    }

    return {
      mode: 'executed',
      snapshotId: String(snapshot._id),
      preRollbackSnapshotId: String(preRollbackSnapshot._id),
      targetEnvironment: snapshot.targetEnvironment,
      status: finalStatus,
      verified,
      verificationChecks,
      results
    };
  }

  return {
    rollbackSnapshot
  };
}

export const rollbackService = createRollbackService();
