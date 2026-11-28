# FlagGuard

**Detect configuration drift. Prevent unsafe releases.**

Built for **Toggle Wars: The Flagsmith Experimentation Hackathon — Track 3 (Build on Open Source Flagsmith)**.

---

## 1. Problem Statement

Engineering teams using feature flags across **Development**, **Staging**, and **Production** routinely accumulate configuration drift:

- Flags toggled on during testing in Development or Staging never match Production.
- Remote configuration strings or multivariate A/B traffic splits drift silently without visibility.
- Open-source Flagsmith ships core feature flagging, segments, and multivariate options, while governance workflows (cross-environment diffing, guarded promotions, pre-change snapshots, and safe multi-flag rollback) are either manual or gated behind enterprise tiers.
- Manually copying values in a dashboard risks overwriting unintended flags, skipping verification, or breaking Production with no reliable rollback snapshot.

---

## 2. Solution Overview

**FlagGuard** is a dedicated environment drift detection, guarded feature promotion, and snapshot rollback platform built around a **genuinely self-hosted open-source Flagsmith instance**.

Flagsmith remains the single source of truth for feature flag evaluation and state storage, while FlagGuard’s Node.js + Express MVC backend and MongoDB persistence layer provide:

- Live discovery and normalization of Flagsmith organisations, projects, environments, and feature states.
- Deterministic 2-way and 3-way configuration drift detection by stable `featureName`.
- A two-step guarded promotion workflow (Preview → Human Approval → Pre-Change Snapshot → Sequential Flagsmith Write → Live Verification).
- Conflict-aware rollback from immutable MongoDB snapshots with post-restore Flagsmith verification.
- Operator RBAC authentication (`admin`, `promoter`, `viewer`) via `HttpOnly` signed cookies and CSRF protection.

---

## 3. Key Features

- **Live Self-Hosted Flagsmith Discovery**: Discovers organisations, projects, and environments dynamically via Flagsmith's Management API (with `?project=` resolution and automatic pagination traversal).
- **2-Way & 3-Way Configuration Drift Detection**: Identifies matching flags, `enabled` state mismatches, remote config value differences, multivariate option/percentage mismatches, archived/type diffs, and missing flags while keeping segment overrides separate from base environment states.
- **Guarded Safe Promotion**: Generates persisted previews with per-flag risk levels (`low`/`medium`/`high`), validation checks (`valid`/`blocked`), SHA-256 TOCTOU state-hash verification, explicit typed confirmation for protected environments (such as Production), and automatic compensating restoration on partial failures.
- **Immutable Snapshots & Conflict-Aware Rollback**: Persists full target environment snapshots in MongoDB before any mutation, detects post-snapshot external edits (`409 ROLLBACK_CONFLICT`), preserves original snapshots after rollback, and re-fetches Flagsmith to verify restored values.
- **Chronological Activity History**: Records previews, approvals, rejections, per-flag promotion results, rollbacks, and RBAC/settings events in MongoDB.
- **Security & RBAC**: Keeps `FLAGSMITH_API_KEY` strictly on the backend, hashes passwords with `bcryptjs`, enforces JWT `HttpOnly` cookie sessions (`SameSite=Lax`), validates double-submit CSRF tokens, and rejects MongoDB `$`-operator injection.

---

## 4. Architecture Diagram

```text
+-------------------------------------------------------------------+
|                        Developer Browser                          |
|         React 19 + Vite + JSX + ES6+ + CSS3 + Fetch API           |
|     (Overview, Environments, Compare, Promote, Rollback, Logs)    |
+---------------------------------+---------------------------------+
                                  | REST JSON (HttpOnly Cookie + CSRF)
                                  v
+-------------------------------------------------------------------+
|                  FlagGuard Backend (Express MVC)                  |
|  Routes -> Middleware (Auth, CSRF, Rate Limit, Joi Validate)      |
|  -> Controllers -> Services (Drift, Promotion, Rollback, Client)  |
|  -> Views (JSON Response Envelope)                                |
+----------------+----------------------------------+---------------+
                 |                                  |
                 | Mongoose ODM                     | HTTP + Api-Key
                 v                                  v
+---------------------------------+  +------------------------------+
|            MongoDB              |  |    Self-Hosted Flagsmith     |
| - Users (RBAC + bcryptjs)       |  |    (Docker Compose :8000)    |
| - EnvironmentSettings           |  |  - Flagsmith API & Dashboard |
| - EnvironmentSnapshots          |  |  - Task Processor (:8001)    |
| - Promotions & ActivityLogs     |  |  - PostgreSQL 15.5 (:5432)   |
+---------------------------------+  +------------------------------+
```

---

## 5. Technology Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, React DOM, JavaScript ES6+, JSX, Vite 6, HTML5, CSS3, Browser Fetch API |
| **Backend** | Node.js 24, Express.js, JavaScript ES6+ (ESM), Joi, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv` |
| **Database** | MongoDB + Mongoose ODM |
| **External Engine** | Self-Hosted Open-Source Flagsmith (`docker.flagsmith.com/flagsmith/flagsmith:latest`), PostgreSQL 15.5, Docker Compose |

---

## 6. Application Screenshots

### Environment Overview Dashboard
![FlagGuard Environment Overview](docs/screenshots/overview-dashboard.png)

### Configuration Comparison (Live Drift Detection)
![FlagGuard Compare Configurations](docs/screenshots/compare-configurations.png)

### Safe Promotion Preview & Protected Environment Confirmation
![FlagGuard Promotion Preview](docs/screenshots/safe-promotion-preview.png)

![FlagGuard Confirmation Modal](docs/screenshots/promotion-confirmation-modal.png)

### Verified Snapshot Rollback
![FlagGuard Verified Rollback](docs/screenshots/rollback-verified.png)

---

## 7. Prerequisites

- **Node.js** `>= 20` (tested on Node `v24.18.0` and `npm 11.16.0`)
- **Docker** & **Docker Compose** (for self-hosted Flagsmith)
- **MongoDB** `>= 6.0` (tested on local MongoDB `v8.3.8` at `127.0.0.1:27017`)

---

## 8. Self-Hosted Flagsmith Setup

1. Start Flagsmith, PostgreSQL, and the Task Processor using the included Compose configuration:
   ```bash
   docker-compose -f docker/flagsmith.docker-compose.yml up -d
   ```
2. Bootstrap the initial Flagsmith admin user, organisation, and project:
   ```bash
   docker-compose -f docker/flagsmith.docker-compose.yml exec flagsmith flagsmith bootstrap
   ```
   Follow the password reset link printed in the command output (or open `http://localhost:8000` in your browser).
3. In the Flagsmith UI (`http://localhost:8000`):
   - Create `Development`, `Staging`, and `Production` environments inside your project if not already created.
   - Navigate to **Organisation Settings → API Access → Create API Key** (Admin permissions) and copy the generated token for your `.env` file.

---

## 9. MongoDB Setup

Ensure MongoDB is running locally on `mongodb://127.0.0.1:27017` (or set `MONGODB_URI` in `.env` to your MongoDB connection string).

---

## 10. Environment Variables

Copy `.env.example` to `.env` in the repository root and replace all placeholder values:

```bash
cp .env.example .env
```

Never commit `.env` or real secrets. Key variables in [`.env.example`](.env.example):

| Variable | Description |
| :--- | :--- |
| `PORT` | Express backend port (`5000`) |
| `FRONTEND_ORIGIN` | Allowed Vite/React origin for CORS (`http://localhost:5173`) |
| `MONGODB_URI` | MongoDB connection string (`mongodb://127.0.0.1:27017/flagguard`) |
| `JWT_SECRET` | Random secret (`>= 16` chars, recommended 32+ chars) used to sign `HttpOnly` session cookies |
| `JWT_EXPIRES_IN` | Session expiration duration (e.g. `8h`) |
| `COOKIE_SAME_SITE` | Session cookie SameSite mode (`lax` default) |
| `COOKIE_SECURE` | Set `true` behind HTTPS in production; `false` for local HTTP development |
| `FLAGSMITH_BASE_URL` | Base URL of self-hosted Flagsmith (`http://localhost:8000`) |
| `FLAGSMITH_API_KEY` | Secret Flagsmith Organisation API Key (backend only, never sent to React) |
| `FLAGSMITH_TIMEOUT_MS` | Request timeout in milliseconds (`8000`) |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | Initial Admin account seeded by `npm run seed` |
| `SEED_PROMOTER_EMAIL` / `SEED_PROMOTER_PASSWORD` | Initial Promoter account seeded by `npm run seed` |
| `SEED_VIEWER_EMAIL` / `SEED_VIEWER_PASSWORD` | Initial Viewer account seeded by `npm run seed` |

---

## 11. Backend & Frontend Installation

### Backend Installation
```bash
cd backend
npm install
npm run seed
```

### Frontend Installation
```bash
cd frontend
npm install
```

---

## 12. How to Run the Application

1. Ensure Flagsmith (`http://localhost:8000`) and MongoDB (`127.0.0.1:27017`) are running.
2. Start the Express backend:
   ```bash
   cd backend
   npm run dev
   ```
3. In a second terminal, start the Vite React frontend:
   ```bash
   cd frontend
   npm run dev
   ```
4. Open `http://localhost:5173` in your browser and sign in with one of your seeded accounts.

To create a production frontend bundle:
```bash
cd frontend
npm run build
```

---

## 13. Express API Documentation

All API responses return `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code": "...", "message": "..." } }`. Detailed request/response payloads are documented in [`docs/FRONTEND_DATA_CONTRACT.md`](docs/FRONTEND_DATA_CONTRACT.md).

| Method & Endpoint | Role Required | Description |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Express, MongoDB, and Flagsmith connectivity check |
| `POST /api/auth/login` | Public | Verifies credentials, sets `HttpOnly` `fg_session` and `fg_csrf` cookies |
| `POST /api/auth/logout` | Authenticated | Logs out and clears session + CSRF cookies |
| `GET /api/auth/me` | Authenticated | Returns active operator profile and CSRF token |
| `GET /api/environments` | Any Role | Discovers Flagsmith orgs, projects, environments, and flag counts |
| `GET /api/flags/:environmentId` | Any Role | Returns live normalized flags for an environment |
| `GET /api/compare` | Any Role | `?source=id1&target=id2` (2-way) or `?environments=id1,id2,id3` (3-way) |
| `GET /api/promotions` | Any Role | Lists persisted promotion previews and executions |
| `POST /api/promotions/preview` | `admin`, `promoter` | Generates and persists a validated promotion plan with risk & hashes |
| `POST /api/promotions/apply` | `admin`, `promoter` | Re-checks target state, saves snapshot, writes Flagsmith, verifies result |
| `GET /api/snapshots` | Any Role | Lists saved MongoDB snapshots |
| `GET /api/snapshots/:snapshotId` | Any Role | Returns full snapshot payload |
| `POST /api/rollback/:snapshotId` | `admin`, `promoter` | `confirm: false` previews diff/conflicts; `confirm: true` restores & verifies |
| `GET /api/history` | Any Role | Paginated, filterable audit timeline |
| `GET /api/users`, `POST /api/users`, `PATCH /api/users/:id` | `admin` | RBAC operator management |
| `GET /api/settings/environments`, `PATCH /api/settings/environments/:environmentId` | `admin` | Configure environment stage & protected confirmation lock |

---

## 14. Security Considerations

- **Secret Isolation**: `FLAGSMITH_API_KEY`, `JWT_SECRET`, and `passwordHash` remain strictly server-side and are redacted from error messages and logs.
- **Authentication & CSRF**: Session JWTs reside in `HttpOnly` cookies (never in `localStorage`); state-changing requests require a matching `X-CSRF-Token` header verified with `crypto.timingSafeEqual`.
- **Role Enforcement**: Every endpoint enforces RBAC server-side (`admin`, `promoter`, `viewer`).
- **TOCTOU & Duplicate Execution Guards**: Atomic status transitions (`previewed` → `applying`) prevent double approvals; live target re-hashing rejects stale previews (`409 STALE_PREVIEW`).
- **Input & Query Hardening**: Joi schemas validate bodies, params, and query parameters while rejecting prototype-pollution and `$`-prefixed MongoDB operator keys.
- **Rate Limiting**: In-memory rate limiters guard login, promotion, and rollback routes with bounded bucket pruning.

---

## 15. Testing Instructions

### Offline Unit & Safety Tests (No External DB Required)
```bash
cd backend
npm test
```

### Full Backend + Live MongoDB Integration Suite
```bash
cd backend
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/flagguard_test npm test
```
*(In PowerShell: `$env:TEST_MONGODB_URI="mongodb://127.0.0.1:27017/flagguard_test"; npm test`)*

### Frontend Production Build Check
```bash
cd frontend
npm run build
```

---

## 16. Known Limitations

- **Feature Versioning v2 Environments**: Environments with Flagsmith `use_v2_feature_versioning: true` are detected and safely blocked from legacy v1 writes (`V2_VERSIONING_UNSUPPORTED`).
- **Cross-Project Feature Creation & Segment Overrides**: Missing target features and segment override rules are flagged in comparisons and intentionally blocked from automatic mutation to avoid unintended schema or targeting changes.
- **Non-Atomic Multi-Flag Upstream Writes**: Flagsmith's Management API updates one `featurestate` per HTTP call; partial failures trigger compensating restoration for already-modified flags and report exact manual recovery status when compensation fails.
- **Single-Instance In-Memory Rate Limiter**: Rate limiting uses per-process memory buckets suitable for single-node deployments.

---

## 17. Future Improvements

1. Add native Flagsmith Feature Versioning v2 draft/publish workflow support for v2-enabled environments.
2. Add deep segment override rule comparison and controlled override promotion.
3. Add optional Flagsmith webhook receiver (`FLAG_UPDATED`) to surface real-time out-of-band drift alerts.
4. Support cross-project feature bootstrap with explicit user confirmation.
5. Add Redis-backed rate limiting and multi-approver (two-person) sign-off for Production promotions.
