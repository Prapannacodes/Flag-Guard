import mongoose from 'mongoose';

const capturedFeatureSchema = new mongoose.Schema(
  {
    featureId: { type: Number, required: true },
    featureName: { type: String, required: true, trim: true },
    featureType: { type: String, enum: ['STANDARD', 'MULTIVARIATE'], required: true },
    featureStateId: { type: Number, required: true },
    enabled: { type: Boolean, required: true },
    featureStateValue: { type: mongoose.Schema.Types.Mixed, default: null },
    multivariateValues: [
      {
        featureStateValueId: { type: Number },
        optionId: { type: Number, required: true },
        optionValue: { type: mongoose.Schema.Types.Mixed, default: null },
        percentageAllocation: { type: Number, required: true }
      }
    ]
  },
  { _id: false }
);

const environmentRefSchema = new mongoose.Schema(
  {
    envId: { type: Number, required: true },
    name: { type: String, required: true, trim: true },
    stage: { type: String, default: 'other' },
    useV2Versioning: { type: Boolean, default: false }
  },
  { _id: false }
);

const environmentSnapshotSchema = new mongoose.Schema(
  {
    projectId: {
      type: Number,
      required: true,
      index: true
    },
    projectName: {
      type: String,
      default: ''
    },
    sourceEnvironment: {
      type: environmentRefSchema,
      default: null
    },
    targetEnvironment: {
      type: environmentRefSchema,
      required: true
    },
    capturedFeatures: {
      type: [capturedFeatureSchema],
      default: []
    },
    flagCount: {
      type: Number,
      required: true,
      min: 0
    },
    stateHash: {
      type: String,
      required: true
    },
    snapshotTimestamp: {
      type: Date,
      default: Date.now,
      index: true
    },
    operationType: {
      type: String,
      enum: ['pre_promotion', 'pre_rollback', 'manual'],
      required: true
    },
    operationRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Promotion',
      default: null,
      index: true
    },
    capturedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    }
  },
  {
    timestamps: true
  }
);

environmentSnapshotSchema.index({ 'targetEnvironment.envId': 1, snapshotTimestamp: -1 });

export const EnvironmentSnapshot = mongoose.model('EnvironmentSnapshot', environmentSnapshotSchema);
