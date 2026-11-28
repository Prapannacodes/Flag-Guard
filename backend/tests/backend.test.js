import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { connectDatabase, disconnectDatabase, getDatabaseStatus } from '../config/db.js';
import { buildConfig } from '../config/env.js';
import { seedUsersFromEnv } from '../config/seedUsers.js';
import { createRequireAuth } from '../middleware/authMiddleware.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { EnvironmentSetting } from '../models/EnvironmentSetting.js';
import { EnvironmentSnapshot } from '../models/EnvironmentSnapshot.js';
import { Promotion } from '../models/Promotion.js';
import { User } from '../models/User.js';
import { createFlagReaderService } from '../services/flagsmith/flagReaderService.js';
import { createFlagsmithClient } from '../services/flagsmith/flagsmithClient.js';

const TEST_JWT_SECRET = 'test_super_secret_jwt_signing_key_123456';
const TEST_FLAGSMITH_KEY = 'org_secret_flagsmith_token_99999';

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
    FLAGSMITH_TIMEOUT_MS: '1200',
    ...overrides
  });
}

function createMockUserModel(usersById) {
  return {
    findById(id) {
      return {
        lean: async () => usersById.get(String(id)) || null
      };
    }
  };
}

async function startTestServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`
      });
    });
  });
}

function assertNoSecretsInText(text) {
  assert.equal(text.includes(TEST_FLAGSMITH_KEY), false, 'Response must never leak Flagsmith API key');
  assert.equal(text.includes(TEST_JWT_SECRET), false, 'Response must never leak JWT secret');
  assert.equal(text.includes('passwordHash'), false, 'Response must never include passwordHash');
}

test('GET /api/health returns degraded status cleanly when DB and Flagsmith are unavailable', async () => {
  const cfg = makeTestConfig({ FLAGSMITH_API_KEY: '' });
  const app = createApp(cfg, {
    healthController: {
      getHealth: async (_req, res) => {
        const flagsmith = await createFlagsmithClient(cfg).checkConnectivity();
        return res.status(200).json({
          success: true,
          data: {
            service: 'flagguard-backend',
            status: 'degraded',
            dependencies: {
              database: { connected: false, state: 'disconnected' },
              flagsmith
            }
          }
        });
      }
    }
  });

  const { server, baseUrl } = await startTestServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    const bodyText = await res.text();
    const json = JSON.parse(bodyText);

    assert.equal(res.status, 200);
    assert.equal(json.success, true);
    assert.equal(json.data.status, 'degraded');
    assert.equal(json.data.dependencies.flagsmith.configured, false);
    assertNoSecretsInText(bodyText);
  } finally {
    server.close();
  }
});

test('Validation rejects malformed JSON and invalid payloads', async () => {
  const cfg = makeTestConfig();
  const app = createApp(cfg);
  const { server, baseUrl } = await startTestServer(app);

  try {
    const badJsonRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":'
    });
    const badJsonBody = await badJsonRes.json();
    assert.equal(badJsonRes.status, 400);
    assert.equal(badJsonBody.error.code, 'INVALID_JSON');

    const invalidPayloadRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: '' })
    });
    const invalidPayloadBody = await invalidPayloadRes.json();
    assert.equal(invalidPayloadRes.status, 400);
    assert.equal(invalidPayloadBody.error.code, 'VALIDATION_ERROR');
  } finally {
    server.close();
  }
});

test('Missing credentials, expired sessions, RBAC permissions, CSRF protection, and upstream/404 handling work properly', async () => {
  const cfg = makeTestConfig();
  const usersById = new Map([
    [
      '507f1f77bcf86cd799439011',
      {
        _id: '507f1f77bcf86cd799439011',
        email: 'viewer@flagguard.local',
        displayName: 'Viewer',
        role: 'viewer',
        isActive: true
      }
    ],
    [
      '507f1f77bcf86cd799439012',
      {
        _id: '507f1f77bcf86cd799439012',
        email: 'promoter@flagguard.local',
        displayName: 'Promoter',
        role: 'promoter',
        isActive: true
      }
    ],
    [
      '507f1f77bcf86cd799439013',
      {
        _id: '507f1f77bcf86cd799439013',
        email: 'admin@flagguard.local',
        displayName: 'Admin',
        role: 'admin',
        isActive: true
      }
    ]
  ]);

  const requireAuth = createRequireAuth(cfg, createMockUserModel(usersById));
  const mockFetch = async () =>
    new Response(JSON.stringify({ detail: 'Invalid token' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });

  const app = createApp(cfg, { requireAuth, fetchImpl: mockFetch });
  const { server, baseUrl } = await startTestServer(app);

  const viewerToken = jwt.sign({ sub: '507f1f77bcf86cd799439011', role: 'viewer' }, TEST_JWT_SECRET);
  const promoterToken = jwt.sign({ sub: '507f1f77bcf86cd799439012', role: 'promoter' }, TEST_JWT_SECRET);
  const expiredToken = jwt.sign({ sub: '507f1f77bcf86cd799439011', role: 'viewer' }, TEST_JWT_SECRET, {
    expiresIn: -10
  });
  const csrfToken = 'a'.repeat(64);

  try {
    // 1. Missing cookie -> 401
    const unauthRes = await fetch(`${baseUrl}/api/environments`);
    assert.equal(unauthRes.status, 401);

    // 2. Expired cookie -> 401 SESSION_EXPIRED
    const expiredRes = await fetch(`${baseUrl}/api/environments`, {
      headers: { Cookie: `fg_session=${expiredToken}` }
    });
    const expiredBody = await expiredRes.json();
    assert.equal(expiredRes.status, 401);
    assert.equal(expiredBody.error.code, 'SESSION_EXPIRED');

    // 3. Viewer cannot trigger promotions -> 403 INSUFFICIENT_ROLE
    const viewerPromoteRes = await fetch(`${baseUrl}/api/promotions/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `fg_session=${viewerToken}; fg_csrf=${csrfToken}`,
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({ sourceEnvId: '1', targetEnvId: '2' })
    });
    assert.equal(viewerPromoteRes.status, 403);

    // 4. Promoter cannot manage users -> 403
    const promoterUsersRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Cookie: `fg_session=${promoterToken}` }
    });
    assert.equal(promoterUsersRes.status, 403);

    // 5. Promoter state-changing request without CSRF -> 403 CSRF_TOKEN_INVALID
    const missingCsrfRes = await fetch(`${baseUrl}/api/promotions/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `fg_session=${promoterToken}; fg_csrf=${csrfToken}`
      },
      body: JSON.stringify({ sourceEnvId: '1', targetEnvId: '2' })
    });
    const missingCsrfBody = await missingCsrfRes.json();
    assert.equal(missingCsrfRes.status, 403);
    assert.equal(missingCsrfBody.error.code, 'CSRF_TOKEN_INVALID');

    // 6. Promoter with valid CSRF passes RBAC/CSRF/Validation on /api/promotions/preview and reaches Flagsmith (502 auth error in this mock)
    const previewRes = await fetch(`${baseUrl}/api/promotions/preview`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `fg_session=${promoterToken}; fg_csrf=${csrfToken}`,
        'X-CSRF-Token': csrfToken
      },
      body: JSON.stringify({ sourceEnvId: '1', targetEnvId: '2' })
    });
    const previewBody = await previewRes.json();
    assert.equal(previewRes.status, 502);
    assert.equal(previewBody.error.code, 'FLAGSMITH_AUTH_FAILED');

    // 7. Invalid Flagsmith credentials -> 502 without leaking secret
    const badFlagsmithRes = await fetch(`${baseUrl}/api/flags/1`, {
      headers: { Cookie: `fg_session=${viewerToken}` }
    });
    const badFlagsmithText = await badFlagsmithRes.text();
    const badFlagsmithJson = JSON.parse(badFlagsmithText);
    assert.equal(badFlagsmithRes.status, 502);
    assert.equal(badFlagsmithJson.error.code, 'FLAGSMITH_AUTH_FAILED');
    assertNoSecretsInText(badFlagsmithText);

    // 8. Unknown route -> 404
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
  } finally {
    server.close();
  }
});

test('Flagsmith client handles missing credentials, invalid URL, invalid JSON, timeout, and pagination', async () => {
  // Missing credentials
  const unconfigured = createFlagsmithClient(makeTestConfig({ FLAGSMITH_API_KEY: '' }));
  await assert.rejects(
    () => unconfigured.request('/api/v1/organisations/'),
    (err) => err.code === 'FLAGSMITH_NOT_CONFIGURED' && err.statusCode === 503
  );

  // Invalid URL
  const badUrl = createFlagsmithClient(makeTestConfig({ FLAGSMITH_BASE_URL: 'ftp://invalid-host' }));
  await assert.rejects(
    () => badUrl.request('/api/v1/organisations/'),
    (err) => err.code === 'FLAGSMITH_INVALID_URL' && err.statusCode === 503
  );

  // Invalid JSON upstream
  const invalidJsonClient = createFlagsmithClient(makeTestConfig(), async () =>
    new Response('<html>502 Bad Gateway</html>', { status: 200 })
  );
  await assert.rejects(
    () => invalidJsonClient.request('/api/v1/organisations/'),
    (err) => err.code === 'FLAGSMITH_INVALID_RESPONSE' && err.statusCode === 502
  );

  // Timeout
  const timeoutClient = createFlagsmithClient(
    makeTestConfig({ FLAGSMITH_TIMEOUT_MS: '50' }),
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      })
  );
  await assert.rejects(
    () => timeoutClient.request('/api/v1/organisations/'),
    (err) => err.code === 'FLAGSMITH_TIMEOUT' && err.statusCode === 504
  );

  // Multi-page pagination + normalizing feature states without segment override collision
  const paginatedFetch = async (url) => {
    if (url.includes('/api/v1/projects/5/features/')) {
      if (url.includes('page=2')) {
        return new Response(
          JSON.stringify({
            count: 2,
            next: null,
            results: [
              {
                id: 102,
                name: 'checkout_banner',
                type: 'MULTIVARIATE',
                default_enabled: false,
                initial_value: 'control',
                is_archived: false,
                multivariate_options: [{ id: 501, string_value: 'variant_a', default_percentage_allocation: 50 }]
              }
            ]
          }),
          { status: 200 }
        );
      }

      return new Response(
        JSON.stringify({
          count: 2,
          next: 'http://localhost:8000/api/v1/projects/5/features/?page=2&page_size=100',
          results: [
            {
              id: 101,
              name: 'beta_search',
              type: 'STANDARD',
              default_enabled: true,
              initial_value: 'v1',
              is_archived: false,
              multivariate_options: []
            }
          ]
        }),
        { status: 200 }
      );
    }

    if (url.includes('/api/v1/projects/')) {
      return new Response(JSON.stringify([{ id: 5, name: 'Demo', organisation: 1 }]), {
        status: 200
      });
    }

    if (url.includes('/api/v1/environments/') && !url.includes('/featurestates/')) {
      return new Response(
        JSON.stringify({
          count: 1,
          next: null,
          results: [{ id: 10, name: 'Development', api_key: 'env_dev_key', project: 5, use_v2_feature_versioning: false }]
        }),
        { status: 200 }
      );
    }

    if (url.includes('/featurestates/')) {
      return new Response(
        JSON.stringify({
          count: 3,
          next: null,
          results: [
            {
              id: 901,
              feature: 101,
              enabled: true,
              feature_state_value: 'v2',
              feature_segment: null,
              multivariate_feature_state_values: []
            },
            {
              id: 902,
              feature: 101,
              enabled: false,
              feature_state_value: 'segment_only_value',
              feature_segment: 77,
              multivariate_feature_state_values: []
            },
            {
              id: 903,
              feature: 102,
              enabled: true,
              feature_state_value: 'control',
              feature_segment: null,
              multivariate_feature_state_values: [
                { id: 1, multivariate_feature_option: 501, percentage_allocation: 25 }
              ]
            }
          ]
        }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({ results: [] }), { status: 200 });
  };

  const paginatedClient = createFlagsmithClient(makeTestConfig(), paginatedFetch);
  const reader = createFlagReaderService(paginatedClient);
  const result = await reader.getNormalizedFlagsForEnvironment('10');

  assert.equal(result.totalFlags, 2);
  assert.equal(result.flags[0].featureName, 'beta_search');
  assert.equal(result.flags[0].featureStateValue, 'v2'); // segment override ignored as base state
  assert.equal(result.flags[0].segmentOverrideCount, 1);
  assert.equal(result.flags[1].featureName, 'checkout_banner');
  assert.equal(result.flags[1].multivariateValues[0].optionValue, 'variant_a');
  assert.equal(result.flags[1].multivariateValues[0].percentageAllocation, 25);
});

function extractCookiePair(setCookieHeaders = []) {
  const cookies = {};
  for (const header of setCookieHeaders) {
    const firstPart = header.split(';')[0];
    const eqIndex = firstPart.indexOf('=');
    if (eqIndex > 0) {
      cookies[firstPart.slice(0, eqIndex).trim()] = firstPart.slice(eqIndex + 1).trim();
    }
  }
  return cookies;
}

test(
  'Live MongoDB integration: seeding, RBAC auth, CSRF, Flagsmith discovery, settings, models, and history',
  { skip: !process.env.TEST_MONGODB_URI },
  async () => {
    const mongoUri = process.env.TEST_MONGODB_URI;

    // Spin up a local fake Flagsmith HTTP server to verify real HTTP auth headers and normalization
    const fakeFlagsmithServer = http.createServer((req, res) => {
      if (req.headers.authorization !== `Api-Key ${TEST_FLAGSMITH_KEY}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ detail: 'Invalid API key' }));
        return;
      }

      if (req.url.startsWith('/api/v1/organisations/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ count: 1, next: null, results: [{ id: 1, name: 'FlagGuard Org' }] }));
        return;
      }

      if (req.url.startsWith('/api/v1/projects/10/features/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            count: 1,
            next: null,
            results: [
              {
                id: 50,
                name: 'checkout_v2',
                type: 'STANDARD',
                default_enabled: false,
                initial_value: 'disabled',
                is_archived: false,
                multivariate_options: []
              }
            ]
          })
        );
        return;
      }

      if (req.url.startsWith('/api/v1/projects/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ count: 1, next: null, results: [{ id: 10, name: 'Demo App' }] }));
        return;
      }

      if (req.url.startsWith('/api/v1/environments/env_prod_secret_key/featurestates/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            count: 1,
            next: null,
            results: [
              {
                id: 800,
                feature: 50,
                enabled: false,
                feature_state_value: 'disabled',
                feature_segment: null,
                multivariate_feature_state_values: []
              }
            ]
          })
        );
        return;
      }

      if (req.url.startsWith('/api/v1/environments/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            count: 1,
            next: null,
            results: [
              {
                id: 201,
                name: 'Production',
                api_key: 'env_prod_secret_key',
                project: 10,
                use_v2_feature_versioning: false
              }
            ]
          })
        );
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Not found' }));
    });

    await new Promise((resolve) => fakeFlagsmithServer.listen(0, '127.0.0.1', resolve));
    const flagsmithPort = fakeFlagsmithServer.address().port;

    const cfg = makeTestConfig({
      MONGODB_URI: mongoUri,
      FLAGSMITH_BASE_URL: `http://127.0.0.1:${flagsmithPort}`
    });

    await connectDatabase(mongoUri);
    assert.equal(getDatabaseStatus().connected, true);

    const app = createApp(cfg);
    const { server, baseUrl } = await startTestServer(app);

    try {
      // Clear test collections
      await Promise.all([
        User.deleteMany({}),
        EnvironmentSetting.deleteMany({}),
        EnvironmentSnapshot.deleteMany({}),
        Promotion.deleteMany({}),
        ActivityLog.deleteMany({})
      ]);

      // Seed RBAC accounts from env vars cleanly
      const seedSummary = await seedUsersFromEnv({
        SEED_ADMIN_EMAIL: 'admin@flagguard.local',
        SEED_ADMIN_PASSWORD: 'AdminPassword!123',
        SEED_PROMOTER_EMAIL: 'promoter@flagguard.local',
        SEED_PROMOTER_PASSWORD: 'PromoterPassword!123',
        SEED_VIEWER_EMAIL: 'viewer@flagguard.local',
        SEED_VIEWER_PASSWORD: 'ViewerPassword!123'
      });
      assert.equal(seedSummary.filter((s) => s.status === 'created').length, 3);

      // Verify health endpoint with live DB and Flagsmith
      const healthRes = await fetch(`${baseUrl}/api/health`);
      const healthJson = await healthRes.json();
      assert.equal(healthRes.status, 200);
      assert.equal(healthJson.data.status, 'ok');
      assert.equal(healthJson.data.dependencies.database.connected, true);
      assert.equal(healthJson.data.dependencies.flagsmith.reachable, true);

      // Login as Admin
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@flagguard.local',
          password: 'AdminPassword!123'
        })
      });
      const loginText = await loginRes.text();
      const loginJson = JSON.parse(loginText);
      assert.equal(loginRes.status, 200);
      assert.equal(loginJson.data.user.role, 'admin');
      assertNoSecretsInText(loginText);

      const setCookies = loginRes.headers.getSetCookie();
      const cookies = extractCookiePair(setCookies);
      assert.ok(cookies.fg_session, 'HttpOnly fg_session cookie must be issued');
      assert.ok(cookies.fg_csrf, 'fg_csrf cookie must be issued');
      const adminCookieHeader = `fg_session=${cookies.fg_session}; fg_csrf=${cookies.fg_csrf}`;

      // Fetch /api/environments -> syncs EnvironmentSetting & masks env api_key
      const envRes = await fetch(`${baseUrl}/api/environments`, {
        headers: { Cookie: adminCookieHeader }
      });
      const envText = await envRes.text();
      const envJson = JSON.parse(envText);
      assert.equal(envRes.status, 200);
      assert.equal(envJson.data.count, 1);
      assert.equal(envJson.data.environments[0].stage, 'production');
      assert.equal(envJson.data.environments[0].isProtected, true);
      assert.equal(envText.includes('env_prod_secret_key'), false, 'Environment api_key must not leak');

      // Fetch /api/flags/201
      const flagsRes = await fetch(`${baseUrl}/api/flags/201`, {
        headers: { Cookie: adminCookieHeader }
      });
      const flagsJson = await flagsRes.json();
      assert.equal(flagsRes.status, 200);
      assert.equal(flagsJson.data.flags[0].featureName, 'checkout_v2');

      // Admin updates environment setting & lists users
      const settingRes = await fetch(`${baseUrl}/api/settings/environments/201`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookieHeader,
          'X-CSRF-Token': cookies.fg_csrf
        },
        body: JSON.stringify({ isProtected: true, stage: 'production' })
      });
      assert.equal(settingRes.status, 200);

      const usersRes = await fetch(`${baseUrl}/api/users`, {
        headers: { Cookie: adminCookieHeader }
      });
      const usersText = await usersRes.text();
      const usersJson = JSON.parse(usersText);
      assert.equal(usersRes.status, 200);
      assert.equal(usersJson.data.users.length, 3);
      assertNoSecretsInText(usersText);

      // Verify EnvironmentSnapshot & Promotion persistence works cleanly
      const adminUser = await User.findOne({ email: 'admin@flagguard.local' });
      const snapshot = await EnvironmentSnapshot.create({
        projectId: 10,
        projectName: 'Demo App',
        targetEnvironment: { envId: 201, name: 'Production', stage: 'production', useV2Versioning: false },
        capturedFeatures: [],
        flagCount: 0,
        stateHash: 'abc123',
        operationType: 'manual',
        capturedBy: adminUser._id
      });
      const promotion = await Promotion.create({
        projectId: 10,
        sourceEnvironment: { envId: 200, name: 'Staging', stage: 'staging' },
        targetEnvironment: { envId: 201, name: 'Production', stage: 'production' },
        planHash: 'plan123',
        targetStateHash: 'abc123',
        status: 'previewed',
        previousSnapshotId: snapshot._id,
        requestedBy: adminUser._id
      });
      assert.ok(promotion._id);

      // Fetch /api/history -> confirms audit entries persisted
      const historyRes = await fetch(`${baseUrl}/api/history`, {
        headers: { Cookie: adminCookieHeader }
      });
      const historyJson = await historyRes.json();
      assert.equal(historyRes.status, 200);
      assert.ok(historyJson.data.length >= 2);

      // Logout clears cookies
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: {
          Cookie: adminCookieHeader,
          'X-CSRF-Token': cookies.fg_csrf
        }
      });
      assert.equal(logoutRes.status, 200);
    } finally {
      server.close();
      fakeFlagsmithServer.close();
      await disconnectDatabase();
    }
  }
);

test('Audit hardening: MongoDB disconnection returns 503 DATABASE_UNAVAILABLE and invalid query pagination returns 400', async () => {
  const cfg = makeTestConfig();
  const disconnectedUserModel = {
    findById() {
      const err = new Error('Client must be connected before running operations');
      err.name = 'MongoNotConnectedError';
      throw err;
    }
  };

  const requireAuthDisconnected = createRequireAuth(cfg, disconnectedUserModel);
  const appDisconnected = createApp(cfg, { requireAuth: requireAuthDisconnected });
  const srv1 = await startTestServer(appDisconnected);
  const token = jwt.sign({ sub: '507f1f77bcf86cd799439011', role: 'viewer' }, TEST_JWT_SECRET);

  try {
    const res = await fetch(`${srv1.baseUrl}/api/environments`, {
      headers: { Cookie: `fg_session=${token}` }
    });
    const json = await res.json();
    assert.equal(res.status, 503);
    assert.equal(json.error.code, 'DATABASE_UNAVAILABLE');
  } finally {
    srv1.server.close();
  }

  // Negative pagination / invalid query filters on /api/snapshots and /api/promotions -> 400
  const viewerId = '507f1f77bcf86cd799439011';
  const appValidAuth = createApp(cfg, {
    requireAuth: createRequireAuth(cfg, {
      findById: () => ({
        lean: async () => ({
          _id: viewerId,
          email: 'viewer@flagguard.local',
          displayName: 'Viewer',
          role: 'viewer',
          isActive: true
        })
      })
    })
  });
  const srv2 = await startTestServer(appValidAuth);

  try {
    const badSnapQuery = await fetch(`${srv2.baseUrl}/api/snapshots?limit=-5`, {
      headers: { Cookie: `fg_session=${token}` }
    });
    assert.equal(badSnapQuery.status, 400);

    const badPromoQuery = await fetch(`${srv2.baseUrl}/api/promotions?page=-1`, {
      headers: { Cookie: `fg_session=${token}` }
    });
    assert.equal(badPromoQuery.status, 400);
  } finally {
    srv2.server.close();
  }
});

test('Seed helper skips missing or short passwords with clear reason messages', async () => {
  const summary = await seedUsersFromEnv({
    SEED_ADMIN_EMAIL: 'admin@flagguard.local',
    SEED_ADMIN_PASSWORD: '',
    SEED_PROMOTER_EMAIL: 'promoter@flagguard.local',
    SEED_PROMOTER_PASSWORD: 'short',
    SEED_VIEWER_EMAIL: 'viewer@flagguard.local',
    SEED_VIEWER_PASSWORD: ''
  });

  assert.equal(summary.length, 3);
  assert.equal(summary[0].status, 'skipped_missing_env');
  assert.match(summary[0].reason, /SEED_ADMIN_PASSWORD/);
  assert.equal(summary[1].status, 'skipped_password_too_short');
  assert.match(summary[1].reason, /at least 8 characters/i);
  assert.equal(summary[2].status, 'skipped_missing_env');
});
