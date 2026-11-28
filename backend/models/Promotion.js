import mongoose from 'mongoose';

const promotionEnvRefSchema = new mongoose.Schema(
  {
    envId: { type: Number, required: true },
    name: { type: String, required: true, trim: true },
    stage: { type: String, default: 'other' },
    useV2Versioning: { type: Boolean, default: false }
  },
  { _id: false }
);

const changeItemSchema = new mongoose.Schema(
  {
    featureId: { type: Number, default: null },
    targetFeatureId: { type: Number, default: null },
    targetFeatureStateId: { type: Number, default: null },
    featureName: { type: String, required: true, trim: true },
    featureType: { type: String, default: 'STANDARD' },
    changeType: {
      type: String,
      enum: [
        'enabled_mismatch',
        'value_mismatch',
        'multivariate_mismatch',
        'missing_in_target',
        'feature_type_diff',
        'archived_state_diff',
        'segment_override_diff',
        'multiple',
        'no_change'
      ],
      required: true
    },
    riskClassification: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium'
    },
    validationStatus: {
      type: String,
      enum: ['valid', 'blocked', 'no_change'],
      default: 'valid'
    },
    blockReason: { type: String, default: null },
    beforeState: { type: mongoose.Schema.Types.Mixed, default: null },
    afterState: { type: mongoose.Schema.Types.Mixed, default: null }
  },
  { _id: false }
);

const executionResultSchema = new mongoose.Schema(
  {
    featureName: { type: String, required: true, trim: true },
    action: { type: String, required: true },
    status: { type: String, enum: ['succeeded', 'failed', 'skipped'], required: true },
    beforeState: { type: mongoose.Schema.Types.Mixed, default: null },
    afterState: { type: mongoose.Schema.Types.Mixed, default: null },
    errorMessage: { type: String, default: null }
  },
  { _id: false }
);

const promotionSchema = new mongoose.Schema(
  {
    projectId: {
      type: Number,
      required: true,
      index: true
    },
    sourceEnvironment: {
      type: promotionEnvRefSchema,
      required: true
    },
    targetEnvironment: {
      type: promotionEnvRefSchema,
      required: true
    },
    proposedChanges: {
      type: [changeItemSchema],
      default: []
    },
    approvedChanges: {
      type: [changeItemSchema],
      default: []
    },
    planHash: {
      type: String,
      required: true
    },
    targetStateHash: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: ['previewed', 'applying', 'succeeded', 'partially_failed', 'failed', 'cancelled'],
      default: 'previewed',
      required: true,
      index: true
    },
    previousSnapshotId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'EnvironmentSnapshot',
      default: null
    },
    executionResults: {
      type: [executionResultSchema],
      default: []
    },
    compensation: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    verification: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    confirmationNotes: {
      type: String,
      default: '',
      maxlength: 500
    },
    errorMessage: {
      type: String,
      default: null
    },
    previewedAt: {
      type: Date,
      default: Date.now
    },
    approvedAt: {
      type: Date,
      default: null
    },
    completedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

promotionSchema.index({ 'targetEnvironment.envId': 1, createdAt: -1 });

export const Promotion = mongoose.model('Promotion', promotionSchema);
