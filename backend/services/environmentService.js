import { EnvironmentSetting } from '../models/EnvironmentSetting.js';
import { discoveryService as defaultDiscoveryService } from './flagsmith/discoveryService.js';
import { flagReaderService as defaultFlagReaderService } from './flagsmith/flagReaderService.js';

export function inferStageFromName(name = '') {
  const normalized = name.toLowerCase();
  if (normalized.includes('prod')) return 'production';
  if (normalized.includes('stag') || normalized.includes('uat') || normalized.includes('qa')) {
    return 'staging';
  }
  if (normalized.includes('dev') || normalized.includes('local')) return 'development';
  return 'other';
}

export function createEnvironmentService(
  discovery = defaultDiscoveryService,
  reader = defaultFlagReaderService
) {
  async function listConnectedEnvironments() {
    const [organisations, projects] = await Promise.all([
      discovery.listOrganisations(),
      discovery.listProjects()
    ]);
    const environments = await discovery.listEnvironments(null, projects);

    const orgMap = new Map(organisations.map((o) => [o.id, o]));
    const projectMap = new Map(projects.map((p) => [p.id, p]));
    const existingSettings = await EnvironmentSetting.find().lean();
    const settingsByEnvId = new Map(existingSettings.map((s) => [s.flagsmithEnvId, s]));
    const syncedAt = new Date().toISOString();

    const stateResults = await Promise.allSettled(
      environments.map((env) => reader.getEnvironmentFeatureStates(env.api_key))
    );

    const overview = [];
    let failedCount = 0;

    for (let i = 0; i < environments.length; i += 1) {
      const env = environments[i];
      const stateResult = stateResults[i];
      const project = projectMap.get(env.project);
      const organisation = project ? orgMap.get(project.organisation) : null;
      const projectName = project?.name || `Project #${env.project}`;
      const existing = settingsByEnvId.get(env.id);

      const stage = existing?.stage || inferStageFromName(env.name);
      const isProtected = existing ? Boolean(existing.isProtected) : stage === 'production';

      await EnvironmentSetting.findOneAndUpdate(
        { flagsmithEnvId: env.id },
        {
          $set: {
            flagsmithProjectId: env.project,
            flagsmithProjectName: projectName,
            flagsmithEnvId: env.id,
            flagsmithEnvApiKey: env.api_key,
            flagsmithEnvName: env.name,
            useV2Versioning: Boolean(env.use_v2_feature_versioning),
            lastSyncedAt: new Date(syncedAt)
          },
          $setOnInsert: {
            stage,
            isProtected
          }
        },
        { upsert: true, new: true }
      );

      if (stateResult.status === 'fulfilled') {
        const baseStates = stateResult.value.filter(
          (s) =>
            (s.feature_segment === null || s.feature_segment === undefined) &&
            (s.identity === null || s.identity === undefined)
        );
        const enabledCount = baseStates.filter((s) => Boolean(s.enabled)).length;

        overview.push({
          environmentId: env.id,
          name: env.name,
          projectId: env.project,
          projectName,
          organisationId: organisation?.id ?? project?.organisation ?? null,
          organisationName: organisation?.name ?? null,
          stage,
          isProtected,
          useV2Versioning: Boolean(env.use_v2_feature_versioning),
          syncStatus: 'ok',
          syncError: null,
          flagCount: baseStates.length,
          enabledCount,
          lastSyncedAt: syncedAt
        });
      } else {
        failedCount += 1;
        overview.push({
          environmentId: env.id,
          name: env.name,
          projectId: env.project,
          projectName,
          organisationId: organisation?.id ?? project?.organisation ?? null,
          organisationName: organisation?.name ?? null,
          stage,
          isProtected,
          useV2Versioning: Boolean(env.use_v2_feature_versioning),
          syncStatus: 'error',
          syncError: {
            code: stateResult.reason?.code || 'FLAGSMITH_UPSTREAM_ERROR',
            message: stateResult.reason?.message || 'Unable to load feature states.'
          },
          flagCount: null,
          enabledCount: null,
          lastSyncedAt: syncedAt
        });
      }
    }

    return {
      organisations: organisations.map((o) => ({ id: o.id, name: o.name })),
      environments: overview,
      lastSyncedAt: syncedAt,
      hasPartialFailures: failedCount > 0,
      failedCount
    };
  }

  return {
    listConnectedEnvironments
  };
}

export const environmentService = createEnvironmentService();
