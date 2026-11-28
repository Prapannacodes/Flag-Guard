import mongoose from 'mongoose';

export const ENVIRONMENT_STAGES = ['development', 'staging', 'production', 'other'];

const environmentSettingSchema = new mongoose.Schema(
  {
    flagsmithProjectId: {
      type: Number,
      required: true,
      index: true
    },
    flagsmithProjectName: {
      type: String,
      required: true,
      trim: true
    },
    flagsmithEnvId: {
      type: Number,
      required: true,
      unique: true
    },
    flagsmithEnvApiKey: {
      type: String,
      required: true,
      unique: true,
      select: false
    },
    flagsmithEnvName: {
      type: String,
      required: true,
      trim: true
    },
    stage: {
      type: String,
      enum: ENVIRONMENT_STAGES,
      default: 'other'
    },
    isProtected: {
      type: Boolean,
      default: false
    },
    useV2Versioning: {
      type: Boolean,
      default: false
    },
    lastSyncedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.flagsmithEnvApiKey;
        delete ret.__v;
        return ret;
      }
    }
  }
);

export const EnvironmentSetting = mongoose.model('EnvironmentSetting', environmentSettingSchema);
