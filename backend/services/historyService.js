import { ActivityLog } from '../models/ActivityLog.js';

export async function recordActivity({
  actionType,
  affectedEnvironment = null,
  changedFeature = null,
  previousValue = null,
  newValue = null,
  status = 'succeeded',
  actor = null,
  actorEmail = null,
  actorRole = null,
  promotionRef = null,
  snapshotRef = null,
  details = null
}) {
  try {
    return await ActivityLog.create({
      actionType,
      affectedEnvironment,
      changedFeature,
      previousValue,
      newValue,
      status,
      actor,
      actorEmail,
      actorRole,
      promotionRef,
      snapshotRef,
      details,
      timestamp: new Date()
    });
  } catch (err) {
    console.error('Failed to write ActivityLog entry:', err.message);
    return null;
  }
}

export async function getActivityHistory({ page = 1, limit = 20, actionType, status, environmentId }) {
  const filter = {};

  if (actionType) filter.actionType = actionType;
  if (status) filter.status = status;
  if (environmentId) {
    const parsedEnvId = Number.parseInt(environmentId, 10);
    if (!Number.isNaN(parsedEnvId)) {
      filter['affectedEnvironment.envId'] = parsedEnvId;
    }
  }

  const skip = (page - 1) * limit;

  const [items, total] = await Promise.all([
    ActivityLog.find(filter)
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit)
      .populate('actor', 'email displayName role')
      .lean(),
    ActivityLog.countDocuments(filter)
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
