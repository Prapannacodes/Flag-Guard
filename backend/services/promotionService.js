import crypto from 'node:crypto';
import { EnvironmentSetting } from '../models/EnvironmentSetting.js';
import { Promotion } from '../models/Promotion.js';
import { AppError, NotFoundError, ValidationError } from '../utils/errors.js';
import { compareNormalizedEnvironments } from './driftService.js';
import { inferStageFromName } from './environmentService.js';
import { discoveryService as defaultDiscoveryService } from './flagsmith/discoveryService.js';
import { flagReaderService as defaultFlagReaderService } from './flagsmith/flagReaderService.js';
import { flagWriterService as defaultFlagWriterService } from './flagsmith/flagWriterService.js';
import { recordActivity as defaultRecordActivity } from './historyService.js';
import { computeCanonicalStateHash, snapshotService as defaultSnapshotService } from './snapshotService.js';

function computePlanHash({ sourceEnvId, targetEnvId, proposedChanges }) {
  const canonical = proposedChanges.map((item) => ({
    featureName: item.featureName,
    changeType: item.changeType,
    validationStatus: item.validationStatus,
    beforeState: item.beforeState,
    afterState: item.afterState
  }));

  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ sourceEnvId, targetEnvId, changes: canonical }))
    .digest('hex');
}

function mapChangeType(differences = []) {
  if (differences.length === 0) return 'no_change';

  const codes = new Set(differences.map((d) => d.code));
  if (codes.has('MISSING_IN_ENVIRONMENT')) return 'missing_in_target';
  if (codes.has('FEATURE_TYPE_DIFF')) return 'feature_type_diff';
  if (codes.has('ARCHIVED_STATE_DIFF')) return 'archived_state_diff';

  const stateDiffCodes = ['ENABLED_STATE_DIFF', 'VALUE_DIFF', 'MULTIVARIATE_DIFF'].filter((c) =>
    codes.has(c)
  );
  if (stateDiffCodes.length > 1) return 'multiple';
  if (codes.has('ENABLED_STATE_DIFF')) return 'enabled_mismatch';
  if (codes.has('VALUE_DIFF')) return 'value_mismatch';
  if (codes.has('MULTIVARIATE_DIFF')) return 'multivariate_mismatch';
  if (codes.has('SEGMENT_OVERRIDE_DIFF')) return 'segment_override_diff';
  return 'multiple';
}

function mapSourceMultivariateToTarget(sourceMv = [], targetMv = []) {
  const targetByOptionId = new Map(targetMv.map((mv) => [mv.optionId, mv]));
  const targetByValue = new Map(targetMv.map((mv) => [JSON.stringify(mv.optionValue), mv]));

  const mapped = [];
  for (const srcItem of sourceMv) {
    const matchedTarget =
      targetByOptionId.get(srcItem.optionId) ||
      targetByValue.get(JSON.stringify(srcItem.optionValue));

    if (!matchedTarget) {
      return { ok: false, mapped: [] };
    }

    mapped.push({
      featureStateValueId: matchedTarget.featureStateValueId,
      optionId: matchedTarget.optionId,
      optionValue: matchedTarget.optionValue,
      percentageAllocation: Number(srcItem.percentageAllocation)
    });
  }

  return { ok: true, mapped };
}

function areStatesEqual(flagA, flagB) {
  if (!flagA || !flagB) return false;
  const hashA = computeCanonicalStateHash([flagA]);
  const hashB = computeCanonicalStateHash([flagB]);
  return hashA === hashB;
}

export function createPromotionService({
  readerService = defaultFlagReaderService,
  writerService = defaultFlagWriterService,
  discovery = defaultDiscoveryService,
  snapshotSvc = defaultSnapshotService,
  promotionModel = Promotion,
  settingModel = EnvironmentSetting,
  activityRecorder = defaultRecordActivity
} = {}) {
  async function loadEnvironmentSettingMap(envIds) {
    if (!settingModel?.db || settingModel.db.readyState !== 1) {
      return new Map();
    }
    const settings = await settingModel.find({ flagsmithEnvId: { $in: envIds } }).lean();
    return new Map(settings.map((s) => [s.flagsmithEnvId, s]));
  }

  async function previewPromotion({ sourceEnvId, targetEnvId, flagNames }, actor) {
    const [sourcePayload, targetPayload] = await readerService.getNormalizedFlagsBatch([
      sourceEnvId,
      targetEnvId
    ]);

    const settingMap = await loadEnvironmentSettingMap([
      sourcePayload.environment.environmentId,
      targetPayload.environment.environmentId
    ]);

    const targetSetting = settingMap.get(targetPayload.environment.environmentId);
    const targetStage = targetSetting?.stage || inferStageFromName(targetPayload.environment.name);
    const targetIsProtected = targetSetting
      ? Boolean(targetSetting.isProtected)
      : targetStage === 'production';

    const sourceSetting = settingMap.get(sourcePayload.environment.environmentId);
    const sourceStage = sourceSetting?.stage || inferStageFromName(sourcePayload.environment.name);

    const comparison = compareNormalizedEnvironments([sourcePayload, targetPayload], settingMap);
    const featuresByName = new Map(comparison.features.map((f) => [f.featureName, f]));

    let selectedFeatures;
    if (Array.isArray(flagNames) && flagNames.length > 0) {
      selectedFeatures = flagNames.map((name) => {
        const matched = featuresByName.get(name);
        if (!matched) {
          throw new ValidationError(
            `Selected flag '${name}' does not exist in source or target environment.`
          );
        }
        return matched;
      });
    } else {
      selectedFeatures = comparison.features.filter((f) => f.isDrifted);
    }

    const proposedChanges = selectedFeatures.map((feature) => {
      const [srcEntry, tgtEntry] = feature.environments;
      const changeType = mapChangeType(feature.differences);

      let validationStatus = 'valid';
      let blockReason = null;
      let mappedMultivariate = srcEntry.multivariateValues || [];

      if (!feature.isDrifted) {
        validationStatus = 'no_change';
        blockReason = 'Target configuration already matches source.';
      } else if (targetPayload.environment.useV2Versioning) {
        validationStatus = 'blocked';
        blockReason =
          'Target environment has Feature Versioning v2 enabled; direct v1 state updates are blocked to preserve version history.';
      } else if (!srcEntry.present) {
        validationStatus = 'blocked';
        blockReason =
          'Flag is missing in source environment. FlagGuard blocks automatic deletion in target.';
      } else if (!tgtEntry.present || tgtEntry.featureStateId === null) {
        validationStatus = 'blocked';
        blockReason =
          'Flag does not exist in target project/environment. Silent feature creation is blocked.';
      } else if (srcEntry.featureType !== tgtEntry.featureType) {
        validationStatus = 'blocked';
        blockReason = `Feature type mismatch (${srcEntry.featureType} vs ${tgtEntry.featureType}) cannot be promoted automatically.`;
      } else if (srcEntry.isArchived || tgtEntry.isArchived) {
        validationStatus = 'blocked';
        blockReason = 'Archived features cannot be promoted automatically.';
      } else if (changeType === 'segment_override_diff') {
        validationStatus = 'blocked';
        blockReason =
          'Base environment state already matches; only segment override counts differ and segment overrides are not overwritten.';
      } else if (srcEntry.featureType === 'MULTIVARIATE') {
        const mvMapResult = mapSourceMultivariateToTarget(
          srcEntry.multivariateValues,
          tgtEntry.multivariateValues
        );
        if (!mvMapResult.ok) {
          validationStatus = 'blocked';
          blockReason =
            'Target environment is missing multivariate option(s) configured in source.';
        } else {
          mappedMultivariate = mvMapResult.mapped;
        }
      }

      let riskClassification = 'medium';
      if (validationStatus === 'no_change') {
        riskClassification = 'low';
      } else if (
        validationStatus === 'blocked' ||
        targetIsProtected ||
        srcEntry.enabled !== tgtEntry.enabled
      ) {
        riskClassification = 'high';
      }

      const beforeState = tgtEntry.present
        ? {
            enabled: tgtEntry.enabled,
            featureStateValue: tgtEntry.value,
            multivariateValues: tgtEntry.multivariateValues
          }
        : null;

      const afterState =
        validationStatus === 'valid'
          ? {
              enabled: srcEntry.enabled,
              featureStateValue: srcEntry.value,
              multivariateValues: mappedMultivariate
            }
          : srcEntry.present
          ? {
              enabled: srcEntry.enabled,
              featureStateValue: srcEntry.value,
              multivariateValues: srcEntry.multivariateValues
            }
          : null;

      return {
        featureId: srcEntry.featureId ?? tgtEntry.featureId ?? null,
        targetFeatureId: tgtEntry.featureId ?? null,
        targetFeatureStateId: tgtEntry.featureStateId ?? null,
        featureName: feature.featureName,
        featureType: feature.featureType,
        targetEnvironment: {
          envId: targetPayload.environment.environmentId,
          name: targetPayload.environment.name,
          stage: targetStage
        },
        changeType,
        riskClassification,
        validationStatus,
        blockReason,
        beforeState,
        afterState
      };
    });

    const targetStateHash = computeCanonicalStateHash(targetPayload.flags);
    const planHash = computePlanHash({
      sourceEnvId: sourcePayload.environment.environmentId,
      targetEnvId: targetPayload.environment.environmentId,
      proposedChanges
    });

    const validChanges = proposedChanges.filter((c) => c.validationStatus === 'valid');
    const blockedChanges = proposedChanges.filter((c) => c.validationStatus === 'blocked');
    const noChangeItems = proposedChanges.filter((c) => c.validationStatus === 'no_change');
    const targetUsesV2 = Boolean(targetPayload.environment.useV2Versioning);
    const v2BlockedReason = targetUsesV2
      ? `Target environment '${targetPayload.environment.name}' has Feature Versioning v2 enabled; direct v1 state updates are blocked to preserve version history.`
      : null;
    const previewedAt = new Date();

    const promotionDoc = await promotionModel.create({
      projectId: targetPayload.environment.projectId,
      sourceEnvironment: {
        envId: sourcePayload.environment.environmentId,
        name: sourcePayload.environment.name,
        stage: sourceStage,
        useV2Versioning: Boolean(sourcePayload.environment.useV2Versioning)
      },
      targetEnvironment: {
        envId: targetPayload.environment.environmentId,
        name: targetPayload.environment.name,
        stage: targetStage,
        useV2Versioning: Boolean(targetPayload.environment.useV2Versioning)
      },
      proposedChanges,
      approvedChanges: [],
      planHash,
      targetStateHash,
      status: 'previewed',
      requestedBy: actor.id,
      previewedAt
    });

    await activityRecorder({
      actionType: 'promotion_preview',
      affectedEnvironment: {
        envId: targetPayload.environment.environmentId,
        name: targetPayload.environment.name,
        stage: targetStage
      },
      status: 'succeeded',
      actor: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      promotionRef: promotionDoc._id,
      details: {
        sourceEnvironment: sourcePayload.environment.name,
        targetEnvironment: targetPayload.environment.name,
        totalProposed: proposedChanges.length,
        validCount: validChanges.length,
        blockedCount: blockedChanges.length
      }
    });

    const plainPromo = promotionDoc.toObject ? promotionDoc.toObject() : promotionDoc;

    return {
      promotionId: String(plainPromo._id),
      status: plainPromo.status,
      previewedAt: previewedAt.toISOString(),
      sourceEnvironment: plainPromo.sourceEnvironment,
      targetEnvironment: {
        ...plainPromo.targetEnvironment,
        isProtected: targetIsProtected
      },
      planHash,
      targetStateHash,
      canApply: !targetUsesV2 && validChanges.length > 0,
      hasBlockedChanges: targetUsesV2 || blockedChanges.length > 0,
      v2BlockedReason,
      requiresProtectedConfirmation: targetIsProtected,
      summary: {
        totalSelected: proposedChanges.length,
        validCount: validChanges.length,
        blockedCount: blockedChanges.length,
        noChangeCount: noChangeItems.length
      },
      proposedChanges
    };
  }

  async function applyPromotion(
    { promotionId, approved, planHash, targetStateHash, flagNames, confirmTargetName, notes = '' },
    actor
  ) {
    const existing = await promotionModel.findById(promotionId);
    if (!existing) {
      throw new NotFoundError(`Promotion '${promotionId}' was not found.`, 'PROMOTION_NOT_FOUND');
    }

    if (existing.status !== 'previewed') {
      throw new AppError(
        409,
        'DUPLICATE_OR_FINALIZED_PROMOTION',
        `Promotion '${promotionId}' is already in '${existing.status}' state and cannot be re-applied.`
      );
    }

    // Explicit rejection path
    if (approved === false) {
      const rejected = await promotionModel.findOneAndUpdate(
        { _id: promotionId, status: 'previewed' },
        {
          $set: {
            status: 'cancelled',
            approvedBy: actor.id,
            confirmationNotes: notes || 'Rejected by operator.',
            completedAt: new Date()
          }
        },
        { new: true }
      );

      if (!rejected) {
        throw new AppError(
          409,
          'DUPLICATE_OR_FINALIZED_PROMOTION',
          'Promotion was already processed concurrently.'
        );
      }

      await activityRecorder({
        actionType: 'promotion_reject',
        affectedEnvironment: existing.targetEnvironment,
        status: 'succeeded',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        promotionRef: existing._id,
        details: { notes: rejected.confirmationNotes }
      });

      return {
        promotionId: String(rejected._id),
        status: 'cancelled',
        rejected: true,
        notes: rejected.confirmationNotes
      };
    }

    if (existing.planHash !== planHash || existing.targetStateHash !== targetStateHash) {
      throw new ValidationError(
        'Promotion planHash or targetStateHash does not match the pending preview.'
      );
    }

    let approvedChanges = [];
    if (Array.isArray(flagNames) && flagNames.length > 0) {
      const byName = new Map(existing.proposedChanges.map((item) => [item.featureName, item]));
      for (const name of flagNames) {
        const item = byName.get(name);
        if (!item) {
          throw new ValidationError(`Flag '${name}' was not part of the promotion preview.`);
        }
        if (item.validationStatus === 'blocked') {
          throw new ValidationError(
            `Cannot apply blocked flag '${name}': ${item.blockReason || 'Operation unsupported.'}`
          );
        }
        if (item.validationStatus === 'valid') {
          approvedChanges.push(item);
        }
      }
    } else {
      const blocked = existing.proposedChanges.filter((c) => c.validationStatus === 'blocked');
      if (blocked.length > 0) {
        throw new ValidationError(
          `Preview contains blocked flag(s) (${blocked
            .map((b) => b.featureName)
            .join(', ')}). Explicitly pass flagNames for valid changes only.`
        );
      }
      approvedChanges = existing.proposedChanges.filter((c) => c.validationStatus === 'valid');
    }

    if (approvedChanges.length === 0) {
      throw new ValidationError('No valid actionable changes were selected for promotion.');
    }

    const settingMap = await loadEnvironmentSettingMap([existing.targetEnvironment.envId]);
    const targetSetting = settingMap.get(existing.targetEnvironment.envId);
    const targetIsProtected = targetSetting
      ? Boolean(targetSetting.isProtected)
      : existing.targetEnvironment.stage === 'production';

    if (targetIsProtected && confirmTargetName !== existing.targetEnvironment.name) {
      throw new ValidationError(
        `Target environment '${existing.targetEnvironment.name}' is protected. confirmTargetName must match '${existing.targetEnvironment.name}'.`
      );
    }

    // Atomically lock promotion against concurrent duplicate approvals
    const claimed = await promotionModel.findOneAndUpdate(
      { _id: promotionId, status: 'previewed' },
      {
        $set: {
          status: 'applying',
          approvedBy: actor.id,
          approvedAt: new Date(),
          approvedChanges,
          confirmationNotes: notes || ''
        }
      },
      { new: true }
    );

    if (!claimed) {
      throw new AppError(
        409,
        'DUPLICATE_APPROVAL',
        'Promotion has already been approved or processed concurrently.'
      );
    }

    // Re-fetch live target state & reject stale previews before any write
    let liveTargetPayload;
    let writableTargetEnv;
    try {
      [liveTargetPayload, writableTargetEnv] = await Promise.all([
        readerService.getNormalizedFlagsForEnvironment(claimed.targetEnvironment.envId),
        writerService.resolveWritableEnvironment(claimed.targetEnvironment.envId)
      ]);
    } catch (err) {
      claimed.status = 'failed';
      claimed.errorMessage = err.message;
      claimed.completedAt = new Date();
      await claimed.save();

      await activityRecorder({
        actionType: 'promotion_apply',
        affectedEnvironment: claimed.targetEnvironment,
        status: 'failed',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        promotionRef: claimed._id,
        details: { reason: 'pre_apply_target_fetch_failed', error: err.message }
      });
      throw err;
    }

    const liveTargetHash = computeCanonicalStateHash(liveTargetPayload.flags);
    if (liveTargetHash !== claimed.targetStateHash) {
      claimed.status = 'failed';
      claimed.errorMessage = 'Target environment changed after preview was generated (stale preview).';
      claimed.completedAt = new Date();
      await claimed.save();

      await activityRecorder({
        actionType: 'promotion_apply',
        affectedEnvironment: claimed.targetEnvironment,
        status: 'failed',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        promotionRef: claimed._id,
        details: {
          reason: 'stale_preview',
          expectedTargetHash: claimed.targetStateHash,
          liveTargetHash
        }
      });

      throw new AppError(
        409,
        'STALE_PREVIEW',
        'Target environment configuration changed since this preview was created. Generate a fresh preview.'
      );
    }

    await activityRecorder({
      actionType: 'promotion_approve',
      affectedEnvironment: claimed.targetEnvironment,
      status: 'succeeded',
      actor: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      promotionRef: claimed._id,
      details: {
        approvedFlags: approvedChanges.map((c) => c.featureName),
        notes: claimed.confirmationNotes
      }
    });

    // Capture & verify pre-promotion snapshot before modifying Flagsmith
    let snapshot;
    try {
      snapshot = await snapshotSvc.captureAndSaveSnapshot({
        envPayload: liveTargetPayload,
        stage: claimed.targetEnvironment.stage,
        operationType: 'pre_promotion',
        operationRef: claimed._id,
        actor
      });
      claimed.previousSnapshotId = snapshot._id;
      await claimed.save();
    } catch (err) {
      claimed.status = 'failed';
      claimed.errorMessage = `Pre-promotion snapshot failed: ${err.message}`;
      claimed.completedAt = new Date();
      await claimed.save();

      await activityRecorder({
        actionType: 'promotion_apply',
        affectedEnvironment: claimed.targetEnvironment,
        status: 'failed',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        promotionRef: claimed._id,
        details: { reason: 'snapshot_persistence_failed', error: err.message }
      });

      throw new AppError(
        500,
        'SNAPSHOT_PERSISTENCE_FAILED',
        'Failed to save pre-promotion snapshot. Target environment was not modified.'
      );
    }

    // Sequentially apply approved changes & track every single operation
    const liveFlagsByName = new Map(liveTargetPayload.flags.map((f) => [f.featureName, f]));
    const executionResults = [];
    let encounteredFailure = false;

    for (let i = 0; i < approvedChanges.length; i += 1) {
      const change = approvedChanges[i];

      if (encounteredFailure) {
        executionResults.push({
          featureName: change.featureName,
          action: 'update_state',
          status: 'skipped',
          beforeState: change.beforeState,
          afterState: change.afterState,
          errorMessage: 'Skipped due to upstream failure on an earlier feature.'
        });
        continue;
      }

      const liveFlag = liveFlagsByName.get(change.featureName);
      try {
        await writerService.updateFeatureState({
          env: writableTargetEnv,
          featureId: liveFlag.featureId,
          featureStateId: liveFlag.featureStateId,
          featureType: liveFlag.featureType,
          enabled: change.afterState.enabled,
          featureStateValue: change.afterState.featureStateValue,
          multivariateValues: change.afterState.multivariateValues
        });

        executionResults.push({
          featureName: change.featureName,
          action: 'update_state',
          status: 'succeeded',
          beforeState: change.beforeState,
          afterState: change.afterState,
          errorMessage: null
        });
      } catch (err) {
        encounteredFailure = true;
        executionResults.push({
          featureName: change.featureName,
          action: 'update_state',
          status: 'failed',
          beforeState: change.beforeState,
          afterState: change.afterState,
          errorMessage: err.message
        });
      }
    }

    const succeededResults = executionResults.filter((r) => r.status === 'succeeded');
    const failedResults = executionResults.filter((r) => r.status === 'failed');

    // Attempt compensating restoration if partial success occurred
    let compensation = null;
    if (failedResults.length > 0 && succeededResults.length > 0) {
      const snapshotByName = new Map(
        snapshot.capturedFeatures.map((f) => [f.featureName, f])
      );
      const restoredFeatures = [];
      const failedCompensations = [];

      for (const succeededItem of succeededResults) {
        const snapFlag = snapshotByName.get(succeededItem.featureName);
        if (!snapFlag) {
          failedCompensations.push({
            featureName: succeededItem.featureName,
            error: 'Missing from pre-promotion snapshot.'
          });
          continue;
        }

        try {
          await writerService.updateFeatureState({
            env: writableTargetEnv,
            featureId: snapFlag.featureId,
            featureStateId: snapFlag.featureStateId,
            featureType: snapFlag.featureType,
            enabled: snapFlag.enabled,
            featureStateValue: snapFlag.featureStateValue,
            multivariateValues: snapFlag.multivariateValues
          });
          restoredFeatures.push(succeededItem.featureName);
        } catch (compErr) {
          failedCompensations.push({
            featureName: succeededItem.featureName,
            error: compErr.message
          });
        }
      }

      compensation = {
        attempted: true,
        allCompensated: failedCompensations.length === 0,
        restoredFeatures,
        failedCompensations,
        manualRecoveryRequired: failedCompensations.length > 0
      };
    }

    // Re-fetch live target environment to verify final actual state
    let verification = { verified: false, error: null, mismatchedFeatures: [] };
    try {
      const verifiedPayload = await readerService.getNormalizedFlagsForEnvironment(
        claimed.targetEnvironment.envId
      );
      const verifiedByName = new Map(verifiedPayload.flags.map((f) => [f.featureName, f]));
      const mismatchedFeatures = [];

      if (failedResults.length === 0) {
        for (const change of approvedChanges) {
          const actual = verifiedByName.get(change.featureName);
          const expected = {
            featureName: change.featureName,
            presentInEnvironment: true,
            ...change.afterState
          };
          if (!areStatesEqual(actual, expected)) {
            mismatchedFeatures.push(change.featureName);
          }
        }
      } else if (compensation?.allCompensated) {
        const snapByName = new Map(snapshot.capturedFeatures.map((f) => [f.featureName, f]));
        for (const featureName of compensation.restoredFeatures) {
          const actual = verifiedByName.get(featureName);
          const expected = snapByName.get(featureName);
          if (!areStatesEqual(actual, expected)) {
            mismatchedFeatures.push(featureName);
          }
        }
      }

      verification = {
        verified: failedResults.length === 0 ? mismatchedFeatures.length === 0 : Boolean(compensation?.allCompensated && mismatchedFeatures.length === 0),
        verifiedAt: new Date().toISOString(),
        mismatchedFeatures
      };
    } catch (verifyErr) {
      verification = {
        verified: false,
        verifiedAt: new Date().toISOString(),
        error: verifyErr.message,
        mismatchedFeatures: []
      };
    }

    let finalStatus = 'succeeded';
    if (failedResults.length > 0 && succeededResults.length > 0) {
      finalStatus = 'partially_failed';
    } else if (failedResults.length > 0) {
      finalStatus = 'failed';
    }

    claimed.status = finalStatus;
    claimed.executionResults = executionResults;
    claimed.compensation = compensation;
    claimed.verification = verification;
    claimed.completedAt = new Date();
    await claimed.save();

    // Log per-feature and overall promotion_apply activity
    for (const item of executionResults) {
      if (item.status === 'skipped') continue;
      await activityRecorder({
        actionType: 'promotion_apply',
        affectedEnvironment: claimed.targetEnvironment,
        changedFeature: item.featureName,
        previousValue: item.beforeState,
        newValue: item.afterState,
        status: item.status === 'succeeded' ? 'succeeded' : 'failed',
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        promotionRef: claimed._id,
        snapshotRef: snapshot._id,
        details: item.errorMessage ? { error: item.errorMessage } : null
      });
    }

    if (finalStatus !== 'succeeded') {
      await activityRecorder({
        actionType: 'promotion_apply',
        affectedEnvironment: claimed.targetEnvironment,
        status: finalStatus,
        actor: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        promotionRef: claimed._id,
        snapshotRef: snapshot._id,
        details: {
          succeededCount: succeededResults.length,
          failedCount: failedResults.length,
          compensation
        }
      });
    }

    const plainClaimed = claimed.toObject ? claimed.toObject() : claimed;

    return {
      promotionId: String(plainClaimed._id),
      status: finalStatus,
      snapshotId: String(snapshot._id),
      sourceEnvironment: plainClaimed.sourceEnvironment,
      targetEnvironment: plainClaimed.targetEnvironment,
      executionResults,
      compensation,
      verification,
      completedAt: claimed.completedAt.toISOString()
    };
  }

  async function listPromotions({ status, page = 1, limit = 20 } = {}) {
    const filter = {};
    if (status) {
      filter.status = status;
    }

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      promotionModel
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('requestedBy', 'email displayName role')
        .populate('approvedBy', 'email displayName role')
        .lean(),
      promotionModel.countDocuments(filter)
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
    listPromotions,
    previewPromotion,
    applyPromotion
  };
}

export const promotionService = createPromotionService();
