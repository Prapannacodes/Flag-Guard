# FlagGuard Frontend Data Contract (Day 2 APIs)

All responses use the standard FlagGuard JSON envelope (`Cache-Control: no-store` on live Flagsmith reads and comparisons):

```json
{
  "success": true,
  "data": { ... }
}
```

Error envelope:

```json
{
  "success": false,
  "error": {
    "code": "FLAGSMITH_PARTIAL_FAILURE",
    "message": "Human-readable error description",
    "details": { ... }
  }
}
```

---

## 1. `GET /api/environments`
Lists discovered Flagsmith organisations and environments along with live flag counts and sync health. Never exposes `FLAGSMITH_API_KEY` or environment SDK keys.

```json
{
  "success": true,
  "data": {
    "count": 3,
    "organisations": [
      { "id": 1, "name": "FlagGuard Org" }
    ],
    "environments": [
      {
        "environmentId": 1,
        "name": "Development",
        "projectId": 1,
        "projectName": "FlagGuard Demo",
        "organisationId": 1,
        "organisationName": "FlagGuard Org",
        "stage": "development",
        "isProtected": false,
        "useV2Versioning": false,
        "syncStatus": "ok",
        "syncError": null,
        "flagCount": 4,
        "enabledCount": 3,
        "lastSyncedAt": "2026-11-25T08:15:00.000Z"
      }
    ],
    "lastSyncedAt": "2026-11-25T08:15:00.000Z",
    "hasPartialFailures": false,
    "failedCount": 0
  }
}
```

If an individual environment fails to load upstream feature states, `syncStatus` becomes `"error"`, `syncError` holds `{ code, message }`, `flagCount` and `enabledCount` are `null`, and `hasPartialFailures` is `true`.

---

## 2. `GET /api/flags/:environmentId`
Returns live normalized flags for a single Flagsmith environment (`environmentId` accepts Flagsmith's numeric ID or environment key). Segment overrides are separated from base environment states.

```json
{
  "success": true,
  "data": {
    "environment": {
      "environmentId": 1,
      "name": "Development",
      "projectId": 1,
      "projectName": "FlagGuard Demo",
      "useV2Versioning": false,
      "lastSyncedAt": "2026-11-25T08:15:00.000Z"
    },
    "totalFlags": 2,
    "enabledCount": 1,
    "flags": [
      {
        "featureId": 10,
        "featureName": "new_payment",
        "featureType": "STANDARD",
        "description": "Enables redesigned checkout",
        "isArchived": false,
        "presentInEnvironment": true,
        "featureStateId": 101,
        "enabled": true,
        "featureStateValue": "stripe_v2",
        "multivariateValues": [],
        "segmentOverrideCount": 0,
        "hasEnvironmentState": true
      },
      {
        "featureId": 11,
        "featureName": "hero_cta_test",
        "featureType": "MULTIVARIATE",
        "description": "",
        "isArchived": false,
        "presentInEnvironment": true,
        "featureStateId": 102,
        "enabled": true,
        "featureStateValue": "control",
        "multivariateValues": [
          {
            "featureStateValueId": 50,
            "optionId": 21,
            "optionValue": "variant_a",
            "percentageAllocation": 50
          }
        ],
        "segmentOverrideCount": 0,
        "hasEnvironmentState": true
      }
    ]
  }
}
```

---

## 3. `GET /api/compare`
Supports:
- **Two-environment comparison**: `GET /api/compare?source=1&target=3`
- **Three-environment comparison**: `GET /api/compare?environments=1,2,3` (or `GET /api/compare?source=1&staging=2&target=3`)

```json
{
  "success": true,
  "data": {
    "mode": "two_way",
    "comparedAt": "2026-11-25T08:15:10.000Z",
    "environments": [
      {
        "environmentId": 1,
        "name": "Development",
        "projectId": 1,
        "projectName": "FlagGuard Demo",
        "stage": "development",
        "isProtected": false,
        "useV2Versioning": false,
        "totalFlags": 3,
        "enabledCount": 2,
        "lastSyncedAt": "2026-11-25T08:15:10.000Z"
      },
      {
        "environmentId": 2,
        "name": "Production",
        "projectId": 1,
        "projectName": "FlagGuard Demo",
        "stage": "production",
        "isProtected": true,
        "useV2Versioning": false,
        "totalFlags": 3,
        "enabledCount": 2,
        "lastSyncedAt": "2026-11-25T08:15:10.000Z"
      }
    ],
    "summary": {
      "totalFlags": 3,
      "matchingCount": 1,
      "mismatchCount": 2,
      "missingCount": 0,
      "driftedCount": 2,
      "byDifferenceCode": {
        "MISSING_IN_ENVIRONMENT": 0,
        "ENABLED_STATE_DIFF": 2,
        "VALUE_DIFF": 0,
        "MULTIVARIATE_DIFF": 0,
        "FEATURE_TYPE_DIFF": 0,
        "ARCHIVED_STATE_DIFF": 0,
        "SEGMENT_OVERRIDE_DIFF": 0
      }
    },
    "features": [
      {
        "featureName": "new_payment",
        "featureType": "STANDARD",
        "description": "",
        "status": "MISMATCH",
        "isDrifted": true,
        "differences": [
          {
            "code": "ENABLED_STATE_DIFF",
            "field": "enabled",
            "summary": "Development: ON | Production: OFF"
          }
        ],
        "environments": [
          {
            "environmentId": 1,
            "environmentName": "Development",
            "present": true,
            "featureId": 10,
            "featureStateId": 101,
            "featureType": "STANDARD",
            "enabled": true,
            "value": null,
            "multivariateValues": [],
            "isArchived": false,
            "segmentOverrideCount": 0
          },
          {
            "environmentId": 2,
            "environmentName": "Production",
            "present": true,
            "featureId": 10,
            "featureStateId": 201,
            "featureType": "STANDARD",
            "enabled": false,
            "value": null,
            "multivariateValues": [],
            "isArchived": false,
            "segmentOverrideCount": 0
          }
        ]
      }
    ]
  }
}
```

### Status & Error Codes Reference
- Feature `status`: `"MATCH"` | `"MISMATCH"` | `"MISSING"`
- Difference `code`: `"MISSING_IN_ENVIRONMENT"` | `"ENABLED_STATE_DIFF"` | `"VALUE_DIFF"` | `"MULTIVARIATE_DIFF"` | `"FEATURE_TYPE_DIFF"` | `"ARCHIVED_STATE_DIFF"` | `"SEGMENT_OVERRIDE_DIFF"`
- Upstream/Validation errors: `400 VALIDATION_ERROR`, `401 AUTH_REQUIRED`, `404 ENVIRONMENT_NOT_FOUND`, `502 FLAGSMITH_AUTH_FAILED`, `502 FLAGSMITH_UNREACHABLE`, `502 FLAGSMITH_PARTIAL_FAILURE`, `503 FLAGSMITH_NOT_CONFIGURED`, `504 FLAGSMITH_TIMEOUT`.

---

## 4. `POST /api/promotions/preview`
Requires `admin` or `promoter` role + `X-CSRF-Token`. Generates and persists a pending `Promotion` preview with per-flag risk and validation checks.

**Request Body**
```json
{
  "sourceEnvId": "2",
  "targetEnvId": "3",
  "flagNames": ["new_payment", "checkout_banner"]
}
```
*(Omitting `flagNames` includes all drifted flags.)*

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "promotionId": "6744...",
    "status": "previewed",
    "previewedAt": "2026-11-25T09:00:00.000Z",
    "sourceEnvironment": { "envId": 2, "name": "Development", "stage": "development" },
    "targetEnvironment": { "envId": 3, "name": "Production", "stage": "production", "isProtected": true },
    "planHash": "sha256...",
    "targetStateHash": "sha256...",
    "canApply": true,
    "hasBlockedChanges": false,
    "requiresProtectedConfirmation": true,
    "summary": { "totalSelected": 2, "validCount": 2, "blockedCount": 0, "noChangeCount": 0 },
    "proposedChanges": [
      {
        "featureName": "new_payment",
        "featureType": "STANDARD",
        "targetEnvironment": { "envId": 3, "name": "Production", "stage": "production" },
        "changeType": "enabled_mismatch",
        "riskClassification": "high",
        "validationStatus": "valid",
        "blockReason": null,
        "beforeState": { "enabled": false, "featureStateValue": "v1", "multivariateValues": [] },
        "afterState": { "enabled": true, "featureStateValue": "v1", "multivariateValues": [] }
      }
    ]
  }
}
```

---

## 5. `POST /api/promotions/apply`
Requires `admin` or `promoter` role + `X-CSRF-Token`. Validates promotion identity, re-fetches live target state (TOCTOU guard), captures and verifies a pre-promotion `EnvironmentSnapshot`, writes selected changes to Flagsmith, attempts compensating rollback if partially failed, and verifies final target state.

**Request Body (Approve or Reject)**
```json
{
  "promotionId": "6744...",
  "approved": true,
  "planHash": "sha256...",
  "targetStateHash": "sha256...",
  "flagNames": ["new_payment"],
  "confirmTargetName": "Production",
  "notes": "Verified in staging"
}
```
*(Pass `"approved": false` to explicitly reject and cancel a pending promotion.)*

**Response (`200 OK`)**
```json
{
  "success": true,
  "data": {
    "promotionId": "6744...",
    "status": "succeeded",
    "snapshotId": "6745...",
    "sourceEnvironment": { "envId": 2, "name": "Development", "stage": "development" },
    "targetEnvironment": { "envId": 3, "name": "Production", "stage": "production" },
    "executionResults": [
      {
        "featureName": "new_payment",
        "action": "update_state",
        "status": "succeeded",
        "beforeState": { "enabled": false, "featureStateValue": "v1", "multivariateValues": [] },
        "afterState": { "enabled": true, "featureStateValue": "v1", "multivariateValues": [] },
        "errorMessage": null
      }
    ],
    "compensation": null,
    "verification": {
      "verified": true,
      "verifiedAt": "2026-11-25T09:01:02.000Z",
      "mismatchedFeatures": []
    },
    "completedAt": "2026-11-25T09:01:02.000Z"
  }
}
```

---

## 6. `POST /api/rollback/:snapshotId`
Requires `admin` or `promoter` role + `X-CSRF-Token`. Supports two-step preview (`confirm: false`) and verified restore (`confirm: true`). Original snapshots are never deleted.

**Step 1 — Rollback Preview (`"confirm": false`)**
```json
{ "confirm": false }
```
Returns `currentTargetStateHash`, `changesRequired`, `conflicts` (post-snapshot modifications), `requiresConflictAcknowledgement`, and `requiresProtectedConfirmation`.

**Step 2 — Confirmed Rollback (`"confirm": true`)**
```json
{
  "confirm": true,
  "expectedTargetStateHash": "sha256...",
  "confirmTargetName": "Production",
  "acknowledgeConflicts": false,
  "notes": "Reverting hotfix regression"
}
```
Returns `status`, `preRollbackSnapshotId`, `verified` (`true` only after re-fetching Flagsmith and confirming every restored value matches the snapshot), `verificationChecks`, and `results`.

---

## 7. `GET /api/history`, `GET /api/snapshots` & `GET /api/promotions`
- `GET /api/history?page=1&limit=20&actionType=...&status=...&environmentId=...` returns paginated `ActivityLog` entries (`promotion_preview`, `promotion_approve`, `promotion_reject`, `promotion_apply`, `rollback_preview`, `rollback`, etc.) with actor metadata and never exposes secrets.
- `GET /api/snapshots` and `GET /api/snapshots/:snapshotId` allow authenticated operators to inspect preserved snapshots.
- `GET /api/promotions?status=previewed&page=1&limit=20` returns persisted `Promotion` records (used by the Overview pending promotions count and Safe Promotion pending previews table).
