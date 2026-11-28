import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { buildConfig } from '../config/env.js';
import { createRequireAuth } from '../middleware/authMiddleware.js';
import { createDiscoveryService } from '../services/flagsmith/discoveryService.js';
import { createFlagReaderService } from '../services/flagsmith/flagReaderService.js';
import { createFlagWriterService } from '../services/flagsmith/flagWriterService.js';
import { createFlagsmithClient } from '../services/flagsmith/flagsmithClient.js';
import { createPromotionService } from '../services/promotionService.js';
import { createRollbackService } from '../services/rollbackService.js';
import { createSnapshotService } from '../services/snapshotService.js';

const TEST_JWT_SECRET = 'test_promo_rollback_secret_key_minimum_32_chars';
const TEST_FLAGSMITH_KEY = 'flagsmith_promo_secret_token_12345';

function makeTestConfig() {
  return buildConfig({
    NODE_ENV: 'test',
    PORT: '0',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    MONGODB_URI: 'mongodb://127.0.0.1:27017/flagguard_test',
    JWT_SECRET: TEST_JWT_SECRET,
    JWT_EXPIRES_IN: '1h',
    COOKIE_SAME_SITE: 'lax',
    COOKIE_SECURE: 'false',
    FLAGSMITH_BASE_URL: 'http://localhost:8000',
    FLAGSMITH_API_KEY: TEST_FLAGSMITH_KEY,
    FLAGSMITH_TIMEOUT_MS: '500'
  });
}

function makeInMemoryStores() {
  let idCounter = 1000;
  const nextObjectId = () => {
    idCounter += 1;
    return `507f1f77bcf86cd79943${String(idCounter).padStart(4, '0')}`;
  };

  const promotions = new Map();
  const snapshots = new Map();
  const activities = [];

  const wrapPromotionDoc = (raw) => {
    const doc = {
      ...raw,
      async save() {
        const { save: _ignoreSave, ...plain } = this;
        promotions.set(String(this._id), structuredClone(plain));
        return this;
      }
    };
    return doc;
  };

  const promotionModel = {
    async create(data) {
      const _id = nextObjectId();
      const record = { _id, createdAt: new Date(), updatedAt: new Date(), ...structuredClone(data) };
      promotions.set(_id, record);
      return wrapPromotionDoc(record);
    },
    findById(id) {
      const found = promotions.get(String(id));
      const docPromise = Promise.resolve(found ? wrapPromotionDoc(structuredClone(found)) : null);
      return {
        then: docPromise.then.bind(docPromise),
        catch: docPromise.catch.bind(docPromise),
        lean: async () => (found ? structuredClone(found) : null)
      };
    },
    find(filter = {}) {
      const items = [...promotions.values()].filter(
        (p) => !filter.status || p.status === filter.status
      );
      const chain = {
        sort() { return chain; },
        skip() { return chain; },
        limit() { return chain; },
        populate() { return chain; },
        lean: async () => structuredClone(items)
      };
      return chain;
    },
    async countDocuments(filter = {}) {
      return [...promotions.values()].filter(
        (p) => !filter.status || p.status === filter.status
      ).length;
    },
    async findOneAndUpdate(filter, update) {
      const found = promotions.get(String(filter._id));
      if (!found) return null;
      if (filter.status && found.status !== filter.status) return null;

      const updated = { ...found, ...(update.$set || {}), updatedAt: new Date() };
      promotions.set(String(filter._id), updated);
      return wrapPromotionDoc(structuredClone(updated));
    }
  };

  const snapshotModel = {
    failNextCreate: false,
    async create(data) {
      if (this.failNextCreate) {
        this.failNextCreate = false;
        throw new Error('Simulated MongoDB write failure');
      }
      const _id = nextObjectId();
      const record = { _id, ...structuredClone(data) };
      snapshots.set(_id, record);
      return structuredClone(record);
    },
    findById(id) {
      return {
        lean: async () => {
          const found = snapshots.get(String(id));
          return found ? structuredClone(found) : null;
        }
      };
    }
  };

  const settingModel = {
    db: { readyState: 1 },
    find(query) {
      const ids = query?.flagsmithEnvId?.$in || [];
      const rows = ids
        .filter((id) => id === 3)
        .map((id) => ({ flagsmithEnvId: id, stage: 'production', isProtected: true }));
      return { lean: async () => rows };
    },
    findOne(query) {
      const id = query?.flagsmithEnvId;
      return {
        lean: async () =>
          id === 3 ? { flagsmithEnvId: 3, stage: 'production', isProtected: true } : null
      };
    }
  };

  const activityRecorder = async (entry) => {
    activities.push({ ...entry, timestamp: new Date() });
    return entry;
  };

  return { promotions, snapshots, activities, promotionModel, snapshotModel, settingModel, activityRecorder };
}

function makeFakeFlagsmith() {
  const state = {
    features: [
      { id: 10, name: 'new_payment', type: 'STANDARD', is_archived: false, multivariate_options: [] },
      { id: 11, name: 'dark_mode', type: 'STANDARD', is_archived: false, multivariate_options: [] },
      { id: 12, name: 'beta_ui', type: 'STANDARD', is_archived: false, multivariate_options: [] }
    ],
    envs: [
      { id: 2, name: 'Development', api_key: 'dev_key', project: 1, use_v2_feature_versioning: false },
      { id: 3, name: 'Production', api_key: 'prod_key', project: 1, use_v2_feature_versioning: false }
    ],
    envStates: {
      dev_key: [
        { id: 101, feature: 10, environment: 2, enabled: true, feature_state_value: 'v2', feature_segment: null, multivariate_feature_state_values: [] },
        { id: 102, feature: 11, environment: 2, enabled: false, feature_state_value: 'light', feature_segment: null, multivariate_feature_state_values: [] },
        { id: 103, feature: 12, environment: 2, enabled: true, feature_state_value: 'beta', feature_segment: null, multivariate_feature_state_values: [] }
      ],
      prod_key: [
        { id: 201, feature: 10, environment: 3, enabled: false, feature_state_value: 'v1', feature_segment: null, multivariate_feature_state_values: [] },
        { id: 202, feature: 11, environment: 3, enabled: true, feature_state_value: 'dark', feature_segment: null, multivariate_feature_state_values: [] },
        { id: 203, feature: 12, environment: 3, enabled: false, feature_state_value: 'stable', feature_segment: null, multivariate_feature_state_values: [] }
      ]
    },
    failOnFeatureId: null,
    ignoreWritesSilently: false,
    putCalls: []
  };

  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();

    if (url.includes('/api/v1/projects/1/features/')) {
      return new Response(JSON.stringify({ count: state.features.length, next: null, results: state.features }), { status: 200 });
    }
    if (url.includes('/api/v1/projects/')) {
      return new Response(JSON.stringify([{ id: 1, name: 'Demo', organisation: 1 }]), { status: 200 });
    }
    if (url.includes('/api/v1/environments/') && !url.includes('/featurestates/')) {
      return new Response(JSON.stringify({ count: state.envs.length, next: null, results: state.envs }), { status: 200 });
    }

    for (const envKey of ['dev_key', 'prod_key']) {
      if (url.includes(`/api/v1/environments/${envKey}/featurestates/`)) {
        if (method === 'GET') {
          return new Response(
            JSON.stringify({ count: state.envStates[envKey].length, next: null, results: state.envStates[envKey] }),
            { status: 200 }
          );
        }

        if (method === 'PUT') {
          const idMatch = url.match(/featurestates\/(\d+)\//);
          const stateId = Number.parseInt(idMatch[1], 10);
          const body = JSON.parse(init.body);
          state.putCalls.push({ envKey, stateId, body });

          if (state.failOnFeatureId && body.feature === state.failOnFeatureId) {
            return new Response(JSON.stringify({ detail: 'Simulated upstream write error' }), { status: 500 });
          }

          const targetRow = state.envStates[envKey].find((s) => s.id === stateId);
          if (!targetRow) {
            return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 });
          }

          if (!state.ignoreWritesSilently) {
            targetRow.enabled = body.enabled;
            targetRow.feature_state_value = body.feature_state_value;
          }

          return new Response(JSON.stringify(targetRow), { status: 200 });
        }
      }
    }

    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 });
  };

  return { state, fetchImpl };
}

function buildHarness() {
  const cfg = makeTestConfig();
  const stores = makeInMemoryStores();
  const flagsmith = makeFakeFlagsmith();

  const client = createFlagsmithClient(cfg, flagsmith.fetchImpl);
  const discovery = createDiscoveryService(client);
  const readerService = createFlagReaderService(client, discovery);
  const writerService = createFlagWriterService(client, discovery);
  const snapshotSvc = createSnapshotService(stores.snapshotModel);

  const promotionService = createPromotionService({
    readerService,
    writerService,
    discovery,
    snapshotSvc,
    promotionModel: stores.promotionModel,
    settingModel: stores.settingModel,
    activityRecorder: stores.activityRecorder
  });

  const rollbackService = createRollbackService({
    readerService,
    writerService,
    snapshotSvc,
    promotionModel: stores.promotionModel,
    settingModel: stores.settingModel,
    activityRecorder: stores.activityRecorder
  });

  const promoterId = '507f1f77bcf86cd799439051';
  const viewerId = '507f1f77bcf86cd799439052';
  const mockUserModel = {
    findById(id) {
      return {
        lean: async () => {
          if (String(id) === promoterId) {
            return { _id: promoterId, email: 'promoter@flagguard.local', displayName: 'Promoter', role: 'promoter', isActive: true };
          }
          if (String(id) === viewerId) {
            return { _id: viewerId, email: 'viewer@flagguard.local', displayName: 'Viewer', role: 'viewer', isActive: true };
          }
          return null;
        }
      };
    }
  };

  const app = createApp(cfg, {
    requireAuth: createRequireAuth(cfg, mockUserModel),
    fetchImpl: flagsmith.fetchImpl,
    promotionService,
    rollbackService,
    snapshotService: snapshotSvc
  });

  const promoterCookie = `fg_session=${jwt.sign({ sub: promoterId, role: 'promoter' }, TEST_JWT_SECRET)}; fg_csrf=${'c'.repeat(64)}`;
  const viewerCookie = `fg_session=${jwt.sign({ sub: viewerId, role: 'viewer' }, TEST_JWT_SECRET)}; fg_csrf=${'c'.repeat(64)}`;
  const csrf = 'c'.repeat(64);

  return { app, stores, flagsmith, promotionService, rollbackService, promoterCookie, viewerCookie, csrf };
}

async function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

test('1 & 2 & 8. Successful promotion, rejected promotion, duplicate approval, and protected target confirmation', async () => {
  const { app, stores, flagsmith, promoterCookie, viewerCookie, csrf } = buildHarness();
  const { server, baseUrl } = await startServer(app);

  try {
    // Viewer is blocked from previewing or applying promotions (403)
    const viewerRes = await fetch(`${baseUrl}/api/promotions/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: viewerCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3' })
    });
    assert.equal(viewerRes.status, 403);

    // 1. Preview promotion Dev -> Prod
    const previewRes = await fetch(`${baseUrl}/api/promotions/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['new_payment', 'dark_mode'] })
    });
    const previewJson = await previewRes.json();
    assert.equal(previewRes.status, 200);
    assert.equal(previewJson.data.canApply, true);
    assert.equal(previewJson.data.requiresProtectedConfirmation, true);
    assert.equal(previewJson.data.proposedChanges[0].riskClassification, 'high');

    // Verify GET /api/promotions?status=previewed lists the pending preview
    const listPendingRes = await fetch(`${baseUrl}/api/promotions?status=previewed`, {
      headers: { Cookie: viewerCookie }
    });
    const listPendingJson = await listPendingRes.json();
    assert.equal(listPendingRes.status, 200);
    assert.equal(listPendingJson.data.length, 1);

    // Missing protected confirmTargetName rejected
    const missingConfirmRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: previewJson.data.promotionId,
        approved: true,
        planHash: previewJson.data.planHash,
        targetStateHash: previewJson.data.targetStateHash
      })
    });
    assert.equal(missingConfirmRes.status, 400);

    // Approve & apply promotion
    const applyRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: previewJson.data.promotionId,
        approved: true,
        planHash: previewJson.data.planHash,
        targetStateHash: previewJson.data.targetStateHash,
        confirmTargetName: 'Production',
        notes: 'Approved release'
      })
    });
    const applyJson = await applyRes.json();
    assert.equal(applyRes.status, 200);
    assert.equal(applyJson.data.status, 'succeeded');
    assert.equal(applyJson.data.verification.verified, true);
    assert.ok(applyJson.data.snapshotId);
    assert.equal(flagsmith.state.envStates.prod_key[0].enabled, true);
    assert.equal(flagsmith.state.envStates.prod_key[0].feature_state_value, 'v2');

    // Duplicate approval rejected (409)
    const dupRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: previewJson.data.promotionId,
        approved: true,
        planHash: previewJson.data.planHash,
        targetStateHash: previewJson.data.targetStateHash,
        confirmTargetName: 'Production'
      })
    });
    assert.equal(dupRes.status, 409);

    // 2. Rejected promotion
    const preview2Res = await fetch(`${baseUrl}/api/promotions/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['beta_ui'] })
    });
    const preview2Json = await preview2Res.json();
    const putCountBeforeReject = flagsmith.state.putCalls.length;

    const rejectRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: preview2Json.data.promotionId,
        approved: false,
        planHash: preview2Json.data.planHash,
        targetStateHash: preview2Json.data.targetStateHash,
        notes: 'Hold beta_ui release'
      })
    });
    const rejectJson = await rejectRes.json();
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectJson.data.status, 'cancelled');
    assert.equal(rejectJson.data.rejected, true);
    assert.equal(flagsmith.state.putCalls.length, putCountBeforeReject);
    assert.ok(stores.activities.some((a) => a.actionType === 'promotion_reject'));
  } finally {
    server.close();
  }
});

test('3, 5, 6, 7. Stale preview, failed snapshot persistence, failed upstream request, and partial promotion with compensation', async () => {
  const { app, stores, flagsmith, promoterCookie, csrf } = buildHarness();
  const { server, baseUrl } = await startServer(app);

  try {
    // 3. Stale preview: target changes between preview and apply
    const p1 = await (
      await fetch(`${baseUrl}/api/promotions/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['new_payment'] })
      })
    ).json();

    flagsmith.state.envStates.prod_key[2].enabled = true; // external target mutation

    const staleRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: p1.data.promotionId,
        approved: true,
        planHash: p1.data.planHash,
        targetStateHash: p1.data.targetStateHash,
        confirmTargetName: 'Production'
      })
    });
    const staleBody = await staleRes.json();
    assert.equal(staleRes.status, 409);
    assert.equal(staleBody.error.code, 'STALE_PREVIEW');
    assert.equal(flagsmith.state.putCalls.length, 0);

    // 5. Failed snapshot persistence aborts before any Flagsmith write
    const p2 = await (
      await fetch(`${baseUrl}/api/promotions/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['new_payment'] })
      })
    ).json();

    stores.snapshotModel.failNextCreate = true;
    const snapFailRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: p2.data.promotionId,
        approved: true,
        planHash: p2.data.planHash,
        targetStateHash: p2.data.targetStateHash,
        confirmTargetName: 'Production'
      })
    });
    const snapFailBody = await snapFailRes.json();
    assert.equal(snapFailRes.status, 500);
    assert.equal(snapFailBody.error.code, 'SNAPSHOT_PERSISTENCE_FAILED');
    assert.equal(flagsmith.state.putCalls.length, 0);

    // 6. Failed single-flag upstream request
    const p3 = await (
      await fetch(`${baseUrl}/api/promotions/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['new_payment'] })
      })
    ).json();
    flagsmith.state.failOnFeatureId = 10;
    const failApplyRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: p3.data.promotionId,
        approved: true,
        planHash: p3.data.planHash,
        targetStateHash: p3.data.targetStateHash,
        confirmTargetName: 'Production'
      })
    });
    const failApplyBody = await failApplyRes.json();
    assert.equal(failApplyRes.status, 200);
    assert.equal(failApplyBody.data.status, 'failed');
    assert.equal(failApplyBody.data.executionResults[0].status, 'failed');

    // 7. Partial promotion: new_payment succeeds, dark_mode fails -> compensating restore reverts new_payment
    flagsmith.state.failOnFeatureId = 11; // fail on dark_mode
    const p4 = await (
      await fetch(`${baseUrl}/api/promotions/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['new_payment', 'dark_mode'] })
      })
    ).json();

    const partialRes = await fetch(`${baseUrl}/api/promotions/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        promotionId: p4.data.promotionId,
        approved: true,
        planHash: p4.data.planHash,
        targetStateHash: p4.data.targetStateHash,
        confirmTargetName: 'Production'
      })
    });
    const partialBody = await partialRes.json();
    assert.equal(partialRes.status, 200);
    assert.equal(partialBody.data.status, 'partially_failed');
    assert.equal(partialBody.data.executionResults[0].status, 'succeeded');
    assert.equal(partialBody.data.executionResults[1].status, 'failed');
    assert.equal(partialBody.data.compensation.attempted, true);
    assert.equal(partialBody.data.compensation.allCompensated, true);
    assert.deepEqual(partialBody.data.compensation.restoredFeatures, ['new_payment']);
    // Compensating restoration reverted new_payment in Production back to false / 'v1'
    assert.equal(flagsmith.state.envStates.prod_key[0].enabled, false);
    assert.equal(flagsmith.state.envStates.prod_key[0].feature_state_value, 'v1');
  } finally {
    server.close();
  }
});

test('4, 9, 10, 11, 12. Missing snapshot, successful verified rollback, conflict detection, failed rollback, and verification mismatch', async () => {
  const { app, stores, flagsmith, promoterCookie, csrf } = buildHarness();
  const { server, baseUrl } = await startServer(app);

  try {
    // 4. Missing snapshot -> 404
    const missingSnapRes = await fetch(`${baseUrl}/api/rollback/507f1f77bcf86cd799439999`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({ confirm: false })
    });
    assert.equal(missingSnapRes.status, 404);

    // Promote new_payment to Production to capture a snapshot
    const preview = await (
      await fetch(`${baseUrl}/api/promotions/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['new_payment'] })
      })
    ).json();

    const applied = await (
      await fetch(`${baseUrl}/api/promotions/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          promotionId: preview.data.promotionId,
          approved: true,
          planHash: preview.data.planHash,
          targetStateHash: preview.data.targetStateHash,
          confirmTargetName: 'Production'
        })
      })
    ).json();
    const snapshotId = applied.data.snapshotId;
    assert.equal(flagsmith.state.envStates.prod_key[0].enabled, true);

    // 10. Rollback conflict: unrelated flag beta_ui modified externally after snapshot
    flagsmith.state.envStates.prod_key[2].enabled = true;

    const rbConflictPreview = await (
      await fetch(`${baseUrl}/api/rollback/${snapshotId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ confirm: false })
      })
    ).json();
    assert.equal(rbConflictPreview.data.requiresConflictAcknowledgement, true);
    assert.equal(rbConflictPreview.data.conflicts[0].featureName, 'beta_ui');

    const rbConflictBlockedRes = await fetch(`${baseUrl}/api/rollback/${snapshotId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        confirm: true,
        expectedTargetStateHash: rbConflictPreview.data.currentTargetStateHash,
        confirmTargetName: 'Production',
        acknowledgeConflicts: false
      })
    });
    const rbConflictBlockedBody = await rbConflictBlockedRes.json();
    assert.equal(rbConflictBlockedRes.status, 409);
    assert.equal(rbConflictBlockedBody.error.code, 'ROLLBACK_CONFLICT');

    // Revert external edit on beta_ui so clean rollback can be verified
    flagsmith.state.envStates.prod_key[2].enabled = false;

    // 11. Failed rollback when Flagsmith rejects write
    const rbCleanPreview = await (
      await fetch(`${baseUrl}/api/rollback/${snapshotId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ confirm: false })
      })
    ).json();
    assert.equal(rbCleanPreview.data.conflicts.length, 0);

    flagsmith.state.failOnFeatureId = 10;
    const rbFailRes = await (
      await fetch(`${baseUrl}/api/rollback/${snapshotId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          confirm: true,
          expectedTargetStateHash: rbCleanPreview.data.currentTargetStateHash,
          confirmTargetName: 'Production'
        })
      })
    ).json();
    assert.equal(rbFailRes.data.status, 'failed');
    assert.equal(rbFailRes.data.verified, false);

    // 12. Final state verification detects silent mismatch even when PUT returns 200
    flagsmith.state.failOnFeatureId = null;
    flagsmith.state.ignoreWritesSilently = true;
    const rbSilentMismatch = await (
      await fetch(`${baseUrl}/api/rollback/${snapshotId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          confirm: true,
          expectedTargetStateHash: rbCleanPreview.data.currentTargetStateHash,
          confirmTargetName: 'Production'
        })
      })
    ).json();
    assert.equal(rbSilentMismatch.data.verified, false);
    assert.equal(rbSilentMismatch.data.status, 'failed');

    // 9. Successful verified rollback & snapshot preservation
    flagsmith.state.ignoreWritesSilently = false;
    const rbSuccess = await (
      await fetch(`${baseUrl}/api/rollback/${snapshotId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          confirm: true,
          expectedTargetStateHash: rbCleanPreview.data.currentTargetStateHash,
          confirmTargetName: 'Production',
          notes: 'Verified clean rollback'
        })
      })
    ).json();
    assert.equal(rbSuccess.data.status, 'succeeded');
    assert.equal(rbSuccess.data.verified, true);
    assert.equal(flagsmith.state.envStates.prod_key[0].enabled, false);
    assert.equal(flagsmith.state.envStates.prod_key[0].feature_state_value, 'v1');
    // Original snapshot must never be deleted
    assert.ok(stores.snapshots.has(snapshotId));
  } finally {
    server.close();
  }
});

test('Feature Versioning v2 target environments are flagged and blocked during promotion preview and rollback preview', async () => {
  const { app, stores, flagsmith, promotionService, promoterCookie, csrf } = buildHarness();
  const { server, baseUrl } = await startServer(app);

  try {
    // Capture a valid snapshot before v2 versioning is enabled on Production
    const snap = await stores.snapshotModel.create({
      projectId: 1,
      projectName: 'Demo',
      targetEnvironment: { envId: 3, name: 'Production', stage: 'production', useV2Versioning: false },
      capturedFeatures: [
        {
          featureId: 10,
          featureName: 'new_payment',
          featureType: 'STANDARD',
          featureStateId: 201,
          enabled: false,
          featureStateValue: 'v1',
          multivariateValues: []
        }
      ],
      flagCount: 1,
      stateHash: 'abc123',
      snapshotTimestamp: new Date(),
      operationType: 'manual',
      capturedBy: '507f1f77bcf86cd799439051'
    });

    // Enable Feature Versioning v2 on Production target
    flagsmith.state.envs[1].use_v2_feature_versioning = true;

    const promoPreviewRes = await fetch(`${baseUrl}/api/promotions/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({ sourceEnvId: '2', targetEnvId: '3', flagNames: ['new_payment'] })
    });
    const promoPreviewJson = await promoPreviewRes.json();
    assert.equal(promoPreviewRes.status, 200);
    assert.equal(promoPreviewJson.data.targetEnvironment.useV2Versioning, true);
    assert.equal(promoPreviewJson.data.canApply, false);
    assert.match(promoPreviewJson.data.v2BlockedReason, /Feature Versioning v2/i);
    assert.equal(promoPreviewJson.data.proposedChanges[0].validationStatus, 'blocked');

    const rbPreviewRes = await fetch(`${baseUrl}/api/rollback/${snap._id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: promoterCookie, 'X-CSRF-Token': csrf },
      body: JSON.stringify({ confirm: false })
    });
    const rbPreviewJson = await rbPreviewRes.json();
    assert.equal(rbPreviewRes.status, 200);
    assert.equal(rbPreviewJson.data.useV2Versioning, true);
    assert.equal(rbPreviewJson.data.targetEnvironment.useV2Versioning, true);
    assert.equal(rbPreviewJson.data.canApply, false);
    assert.match(rbPreviewJson.data.v2BlockedReason, /Feature Versioning v2/i);
    assert.equal(promotionService !== undefined, true);
  } finally {
    server.close();
  }
});
