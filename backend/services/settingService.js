import { EnvironmentSetting } from '../models/EnvironmentSetting.js';
import { NotFoundError } from '../utils/errors.js';
import { recordActivity } from './historyService.js';

export async function listEnvironmentSettings() {
  return EnvironmentSetting.find().sort({ flagsmithProjectId: 1, flagsmithEnvId: 1 }).lean();
}

export async function updateEnvironmentSetting(environmentId, updates, actor) {
  const numericEnvId = Number.parseInt(environmentId, 10);
  if (Number.isNaN(numericEnvId)) {
    throw new NotFoundError('Environment setting not found.', 'ENVIRONMENT_NOT_FOUND');
  }

  const setting = await EnvironmentSetting.findOne({ flagsmithEnvId: numericEnvId });
  if (!setting) {
    throw new NotFoundError('Environment setting not found. Fetch /api/environments first.', 'ENVIRONMENT_NOT_FOUND');
  }

  const previousValue = {
    stage: setting.stage,
    isProtected: setting.isProtected
  };

  if (updates.stage !== undefined) setting.stage = updates.stage;
  if (updates.isProtected !== undefined) setting.isProtected = updates.isProtected;
  await setting.save();

  await recordActivity({
    actionType: 'settings_update',
    affectedEnvironment: {
      envId: setting.flagsmithEnvId,
      name: setting.flagsmithEnvName,
      stage: setting.stage
    },
    status: 'succeeded',
    actor: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    previousValue,
    newValue: {
      stage: setting.stage,
      isProtected: setting.isProtected
    }
  });

  return setting.toJSON();
}
