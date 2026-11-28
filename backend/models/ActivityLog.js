import mongoose from 'mongoose';

export const ACTIVITY_ACTION_TYPES = [
  'promotion_preview',
  'promotion_approve',
  'promotion_reject',
  'promotion_apply',
  'rollback_preview',
  'rollback',
  'environment_sync',
  'settings_update',
  'user_create',
  'user_update',
  'auth_login',
  'auth_logout'
];

export const ACTIVITY_STATUSES = ['succeeded', 'partially_failed', 'failed', 'pending'];

const activityLogSchema = new mongoose.Schema(
  {
    actionType: {
      type: String,
      enum: ACTIVITY_ACTION_TYPES,
      required: true,
      index: true
    },
    affectedEnvironment: {
      envId: { type: Number, default: null },
      name: { type: String, default: null },
      stage: { type: String, default: null }
    },
    changedFeature: {
      type: String,
      default: null,
      trim: true,
      index: true
    },
    previousValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    newValue: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    status: {
      type: String,
      enum: ACTIVITY_STATUSES,
      required: true,
      index: true
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true
    },
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    actorEmail: {
      type: String,
      default: null
    },
    actorRole: {
      type: String,
      default: null
    },
    promotionRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Promotion',
      default: null
    },
    snapshotRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EnvironmentSnapshot',
      default: null
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    }
  },
  {
    timestamps: false
  }
);

activityLogSchema.index({ timestamp: -1, actionType: 1 });
activityLogSchema.index({ 'affectedEnvironment.envId': 1, timestamp: -1 });

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
