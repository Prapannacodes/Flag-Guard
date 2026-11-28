import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { buildConfig } from '../config/env.js';
import { createRequireAuth } from '../middleware/authMiddleware.js';
import { compareNormalizedEnvironments } from '../services/driftService.js';

const TEST_JWT_SECRET = 'test_drift_secret_key_minimum_32_characters_long';
const TEST_FLAGSMITH_KEY = 'flagsmith_secret_drift_test_key_12345';

function makeTestConfig(overrides = {}) {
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
    FLAGSMITH_TIMEOUT_MS: '150',
    ...overrides
  });
}

function makeViewerAuth(cfg) {
  const viewerId = '507f1f77bcf86cd799439021';
  const mockUserModel = {
    findById() {
      return {
        lean: async () => ({
          _id: viewerId,
          email: 'viewer@flagguard.local',
          displayName: 'Viewer',
          role: 'viewer',
          isActive: true
        })
      };
    }
  };
  const token = jwt.sign({ sub: viewerId, role: 'viewer' }, TEST_JWT_SECRET);
  return {
    requireAuth: createRequireAuth(cfg, mockUserModel),
    cookieHeader: `fg_session=${token}`
  };
}

async function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function makeEnvPayload(envId, name, flags) {
  return {
    environment: {
      environmentId: envId,
      name,
      projectId: 1,
      projectName: 'FlagGuard Demo',
      useV2Versioning: false,
      lastSyncedAt: '2026-11-25T08:00:00.000Z'
    },
    totalFlags: flags.length,
    enabledCount: flags.filter((f) => f.enabled === true).length,
    flags
  };
}

test('1 & 2. Drift engine detects identical configs (MATCH) and enabled/value mismatches (MISMATCH) deterministically', () => {
  const dev = makeEnvPayload(1, 'Development', [
    {
      featureId: 1,
      featureName: 'new_payment',
      featureType: 'STANDARD',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 101,
      enabled: true,
      featureStateValue: 'stripe_v2',
      multivariateValues: [],
      segmentOverrideCount: 0
    },
    {
      featureId: 2,
      featureName: 'dark_mode',
      featureType: 'STANDARD',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 102,
      enabled: true,
      featureStateValue: null,
      multivariateValues: [],
      segmentOverrideCount: 0
    },
    {
      featureId: 3,
      featureName: 'beta_dashboard',
      featureType: 'STANDARD',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 103,
      enabled: false,
      featureStateValue: 'v1',
      multivariateValues: [],
      segmentOverrideCount: 0
    }
  ]);

  const prod = makeEnvPayload(2, 'Production', [
    {
      featureId: 1,
      featureName: 'new_payment',
      featureType: 'STANDARD',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 201,
      enabled: false,
      featureStateValue: 'stripe_v2',
      multivariateValues: [],
      segmentOverrideCount: 0
    },
    {
      featureId: 2,
      featureName: 'dark_mode',
      featureType: 'STANDARD',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 202,
      enabled: true,
      featureStateValue: null,
      multivariateValues: [],
      segmentOverrideCount: 0
    },
    {
      featureId: 3,
      featureName: 'beta_dashboard',
      featureType: 'STANDARD',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 203,
      enabled: true,
      featureStateValue: 'v2',
      multivariateValues: [],
      segmentOverrideCount: 0
    }
  ]);

  const result = compareNormalizedEnvironments([dev, prod]);
  assert.equal(result.mode, 'two_way');
  assert.equal(result.summary.totalFlags, 3);
  assert.equal(result.summary.matchingCount, 1);
  assert.equal(result.summary.mismatchCount, 2);
  assert.equal(result.summary.missingCount, 0);

  const byName = new Map(result.features.map((f) => [f.featureName, f]));
  assert.equal(byName.get('dark_mode').status, 'MATCH');
  assert.equal(byName.get('new_payment').status, 'MISMATCH');
  assert.equal(byName.get('new_payment').differences[0].code, 'ENABLED_STATE_DIFF');
  assert.equal(byName.get('beta_dashboard').status, 'MISMATCH');
  assert.deepEqual(
    byName.get('beta_dashboard').differences.map((d) => d.code),
    ['ENABLED_STATE_DIFF', 'VALUE_DIFF']
  );

  // Identical comparison produces 100% MATCH
  const identical = compareNormalizedEnvironments([dev, makeEnvPayload(2, 'Production', dev.flags)]);
  assert.equal(identical.summary.matchingCount, 3);
  assert.equal(identical.summary.driftedCount, 0);
});

test('3, 4, 5. Drift engine handles missing flags, multivariate differences, 3-way comparison, and empty environments', () => {
  const dev = makeEnvPayload(1, 'Development', [
    {
      featureId: 10,
      featureName: 'checkout_ab',
      featureType: 'MULTIVARIATE',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 101,
      enabled: true,
      featureStateValue: 'control',
      multivariateValues: [
        { optionId: 2, optionValue: 'variant_b', percentageAllocation: 50 },
        { optionId: 1, optionValue: 'variant_a', percentageAllocation: 50 }
      ],
      segmentOverrideCount: 0
    },
    {
      featureId: 11,
      featureName: 'only_in_dev',
      featureType: 'STANDARD',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 102,
      enabled: true,
      featureStateValue: 'enabled',
      multivariateValues: [],
      segmentOverrideCount: 0
    }
  ]);

  const staging = makeEnvPayload(2, 'Staging', [
    {
      featureId: 10,
      featureName: 'checkout_ab',
      featureType: 'MULTIVARIATE',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 201,
      enabled: true,
      featureStateValue: 'control',
      multivariateValues: [
        { optionId: 1, optionValue: 'variant_a', percentageAllocation: 50 },
        { optionId: 2, optionValue: 'variant_b', percentageAllocation: 50 }
      ],
      segmentOverrideCount: 0
    }
  ]);

  const prod = makeEnvPayload(3, 'Production', [
    {
      featureId: 10,
      featureName: 'checkout_ab',
      featureType: 'MULTIVARIATE',
      isArchived: false,
      presentInEnvironment: true,
      featureStateId: 301,
      enabled: true,
      featureStateValue: 'control',
      multivariateValues: [
        { optionId: 1, optionValue: 'variant_a', percentageAllocation: 20 },
        { optionId: 2, optionValue: 'variant_b', percentageAllocation: 80 }
      ],
      segmentOverrideCount: 0
    }
  ]);

  const threeWay = compareNormalizedEnvironments([dev, staging, prod]);
  assert.equal(threeWay.mode, 'three_way');
  assert.equal(threeWay.summary.totalFlags, 2);
  assert.equal(threeWay.summary.mismatchCount, 1);
  assert.equal(threeWay.summary.missingCount, 1);

  const mvFlag = threeWay.features.find((f) => f.featureName === 'checkout_ab');
  assert.equal(mvFlag.status, 'MISMATCH');
  assert.equal(mvFlag.differences[0].code, 'MULTIVARIATE_DIFF');

  const missingFlag = threeWay.features.find((f) => f.featureName === 'only_in_dev');
  assert.equal(missingFlag.status, 'MISSING');
  assert.deepEqual(missingFlag.differences[0].missingEnvironments, ['Staging', 'Production']);

  // Empty environments
  const emptyResult = compareNormalizedEnvironments([
    makeEnvPayload(1, 'Development', []),
    makeEnvPayload(2, 'Production', [])
  ]);
  assert.equal(emptyResult.summary.totalFlags, 0);
  assert.equal(emptyResult.summary.matchingCount, 0);
  assert.equal(emptyResult.summary.driftedCount, 0);
});

test('6, 7, 8, 9. Compare API handles invalid env IDs, unavailable Flagsmith, bad credentials, and partial API failures', async () => {
  const cfg = makeTestConfig();
  const { requireAuth, cookieHeader } = makeViewerAuth(cfg);

  // Case A: Invalid environment IDs & self-comparison validation + unknown environment ID (404)
  const mockFetchHealthy = async (url) => {
    if (url.includes('/api/v1/projects/') && !url.includes('/features/')) {
      return new Response(JSON.stringify([{ id: 10, name: 'Demo', organisation: 1 }]), {
        status: 200
      });
    }
    if (url.includes('/api/v1/environments/')) {
      return new Response(
        JSON.stringify({
          count: 2,
          next: null,
          results: [
            { id: 1, name: 'Development', api_key: 'k1', project: 10, use_v2_feature_versioning: false },
            { id: 2, name: 'Production', api_key: 'k2', project: 10, use_v2_feature_versioning: false }
          ]
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ count: 0, next: null, results: [] }), { status: 200 });
  };

  const healthyApp = createApp(cfg, { requireAuth, fetchImpl: mockFetchHealthy });
  const srvA = await startServer(healthyApp);
  try {
    // Missing params -> 400
    const badQuery = await fetch(`${srvA.baseUrl}/api/compare?source=1`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(badQuery.status, 400);

    // Same env compared against itself -> 400
    const sameEnv = await fetch(`${srvA.baseUrl}/api/compare?source=1&target=1`, {
      headers: { Cookie: cookieHeader }
    });
    assert.equal(sameEnv.status, 400);

    // Non-existent env ID -> 404
    const unknownEnv = await fetch(`${srvA.baseUrl}/api/compare?source=1&target=9999`, {
      headers: { Cookie: cookieHeader }
    });
    const unknownBody = await unknownEnv.json();
    assert.equal(unknownEnv.status, 404);
    assert.equal(unknownBody.error.code, 'ENVIRONMENT_NOT_FOUND');

    // Valid comparison returns Cache-Control: no-store and timestamp
    const validCompare = await fetch(`${srvA.baseUrl}/api/compare?source=1&target=2`, {
      headers: { Cookie: cookieHeader }
    });
    const validBody = await validCompare.json();
    assert.equal(validCompare.status, 200);
    assert.equal(validCompare.headers.get('cache-control'), 'no-store');
    assert.ok(validBody.data.comparedAt);
  } finally {
    srvA.server.close();
  }

  // Case B: Flagsmith API unavailable (network error -> 502 FLAGSMITH_UNREACHABLE)
  const unreachableApp = createApp(cfg, {
    requireAuth,
    fetchImpl: async () => {
      throw new Error('connect ECONNREFUSED');
    }
  });
  const srvB = await startServer(unreachableApp);
  try {
    const res = await fetch(`${srvB.baseUrl}/api/compare?source=1&target=2`, {
      headers: { Cookie: cookieHeader }
    });
    const body = await res.json();
    assert.equal(res.status, 502);
    assert.equal(body.error.code, 'FLAGSMITH_UNREACHABLE');
  } finally {
    srvB.server.close();
  }

  // Case C: Invalid Flagsmith credentials -> 502 FLAGSMITH_AUTH_FAILED without secret leakage
  const badAuthApp = createApp(cfg, {
    requireAuth,
    fetchImpl: async () =>
      new Response(JSON.stringify({ detail: 'Invalid token' }), { status: 401 })
  });
  const srvC = await startServer(badAuthApp);
  try {
    const res = await fetch(`${srvC.baseUrl}/api/compare?source=1&target=2`, {
      headers: { Cookie: cookieHeader }
    });
    const text = await res.text();
    const body = JSON.parse(text);
    assert.equal(res.status, 502);
    assert.equal(body.error.code, 'FLAGSMITH_AUTH_FAILED');
    assert.equal(text.includes(TEST_FLAGSMITH_KEY), false);
  } finally {
    srvC.server.close();
  }

  // Case D: Partial API failure (Development succeeds, Production returns 500)
  // Must NOT silently report Production flags as missing or matching!
  const partialFailureApp = createApp(cfg, {
    requireAuth,
    fetchImpl: async (url) => {
      if (url.includes('/api/v1/environments/') && !url.includes('/featurestates/')) {
        return new Response(
          JSON.stringify({
            count: 2,
            next: null,
            results: [
              { id: 1, name: 'Development', api_key: 'k1', project: 10, use_v2_feature_versioning: false },
              { id: 2, name: 'Production', api_key: 'k2', project: 10, use_v2_feature_versioning: false }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/projects/10/features/')) {
        return new Response(
          JSON.stringify({
            count: 1,
            next: null,
            results: [{ id: 100, name: 'dark_mode', type: 'STANDARD', is_archived: false, multivariate_options: [] }]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/projects/')) {
        return new Response(
          JSON.stringify({ count: 1, next: null, results: [{ id: 10, name: 'Demo', organisation: 1 }] }),
          { status: 200 }
        );
      }
      if (url.includes('/environments/k1/featurestates/')) {
        return new Response(
          JSON.stringify({
            count: 1,
            next: null,
            results: [{ id: 1, feature: 100, enabled: true, feature_segment: null, feature_state_value: null }]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/environments/k2/featurestates/')) {
        return new Response('Internal Server Error', { status: 500 });
      }
      return new Response(JSON.stringify({ count: 0, next: null, results: [] }), { status: 200 });
    }
  });
  const srvD = await startServer(partialFailureApp);
  try {
    const compareRes = await fetch(`${srvD.baseUrl}/api/compare?source=1&target=2`, {
      headers: { Cookie: cookieHeader }
    });
    const compareBody = await compareRes.json();
    assert.equal(compareRes.status, 502);
    assert.equal(compareBody.error.code, 'FLAGSMITH_PARTIAL_FAILURE');
    assert.equal(compareBody.error.details.failedEnvironments[0].name, 'Production');
    assert.deepEqual(compareBody.error.details.succeededEnvironmentIds, [1]);
  } finally {
    srvD.server.close();
  }
});
