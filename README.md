# FlagGuard

**Spot feature flag drift early. Review before release. Roll back from saved snapshots.**

FlagGuard is a feature-release safety tool built for **Toggle Wars: The Flagsmith Experimentation Hackathon — Track 3 (Build on Open Source Flagsmith)**. It connects directly to a self-hosted open-source Flagsmith server to help developers compare **Development**, **Staging**, and **Production**, approve changes before anything is overwritten, and undo releases from saved MongoDB snapshots.

- **Demo Video:** https://youtu.be/B7QK9cO7KgQ
- **Public Repository:** https://github.com/Prapannacodes/Flag-Guard

---

## Contents

- [The Problem FlagGuard Solves](#the-problem-flagguard-solves)
- [How FlagGuard Builds on Self-Hosted Flagsmith](#how-flagguard-builds-on-self-hosted-flagsmith)
- [What Another Developer Can Reuse](#what-another-developer-can-reuse)
- [Core Features & Screenshots](#core-features--screenshots)
- [Architecture & Tech Stack](#architecture--tech-stack)
- [Fresh Computer Setup Guide](#fresh-computer-setup-guide)
- [Check That Everything Works](#check-that-everything-works)
- [Working Example: Compare, Promote & Roll Back](#working-example-compare-promote--roll-back)
- [Roles & Security](#roles--security)
- [Running Tests & Build Checks](#running-tests--build-checks)
- [API Endpoints](#api-endpoints)
- [Common Setup Fixes](#common-setup-fixes)
- [Known Limits](#known-limits)

---

## The Problem FlagGuard Solves

When teams test features in Development and Staging, flags get turned on, remote values get edited, and multivariate percentage splits change. Over time, **Development**, **Staging**, and **Production** drift apart.

Fixing that drift manually inside a dashboard creates real release mistakes:
- You can overlook a changed value or toggle the wrong flag in Production.
- There is no side-by-side preview showing every change and risk level before clicking save.
- If a release causes trouble in Production, there is no saved snapshot of all touched flags to restore together.

**FlagGuard adds a safety workflow around Flagsmith.** Flagsmith remains the system that stores and serves your feature flags. FlagGuard compares live environment states, requires explicit human review (including typing `Production` on protected targets), saves a full target snapshot in MongoDB before modifying Flagsmith, re-fetches Flagsmith to confirm updates landed, and restores saved snapshots with conflict detection.

---

## How FlagGuard Builds on Self-Hosted Flagsmith

FlagGuard connects to a genuine self-hosted Flagsmith instance through Flagsmith's Management API. Environments and flags are not mocked or hardcoded.

- **Dynamic Discovery (`backend/services/flagsmith/discoveryService.js`):** Queries `/api/v1/organisations/`, `/api/v1/projects/`, and `/api/v1/environments/?project=<id>` and follows paginated responses automatically.
- **Normalized State Reading (`backend/services/flagsmith/flagReaderService.js`):** Fetches project feature definitions (`/api/v1/projects/<id>/features/`) alongside environment feature states (`/api/v1/environments/<api_key>/featurestates/`). Segment overrides (`feature_segment !== null`) and identity overrides (`identity !== null`) are kept separate so base environment parity comparisons stay accurate.
- **Guarded Flagsmith Writes (`backend/services/flagsmith/flagWriterService.js`):** Updates Flagsmith using `PUT /api/v1/environments/<api_key>/featurestates/<id>/` with full state payloads (including `multivariate_feature_state_values` allocations when updating multivariate flags). Environments with `use_v2_feature_versioning: true` are detected during both preview and execution and blocked from direct v1 writes.
- **Live Verification After Every Write:** After promotions and rollbacks, FlagGuard fetches the target environment from Flagsmith again to check whether the actual live states match the approved or restored target state.

---

## What Another Developer Can Reuse

The repository is structured so other Flagsmith users and hackathon builders can reuse parts independently:

- **Flagsmith Client & Reader/Writer Modules (`backend/services/flagsmith/`):** Drop-in ES modules (`flagsmithClient.js`, `discoveryService.js`, `flagReaderService.js`, `flagWriterService.js`) with pagination, `AbortController` timeouts, `429` retry handling, origin validation on `next` links, and injectable `fetch` + config for unit tests.
- **2-Way / 3-Way Drift Engine (`backend/services/driftService.js`):** Pure `compareNormalizedEnvironments()` function that computes `MATCH`, `MISMATCH`, and `MISSING` diffs (`ENABLED_STATE_DIFF`, `VALUE_DIFF`, `MULTIVARIATE_DIFF`, `FEATURE_TYPE_DIFF`, `ARCHIVED_STATE_DIFF`, `SEGMENT_OVERRIDE_DIFF`, `MISSING_IN_ENVIRONMENT`).
- **Pre-Change Snapshot & Rollback Pattern (`backend/services/snapshotService.js`, `promotionService.js`, `rollbackService.js`):** Canonical SHA-256 hashing (`computeCanonicalStateHash`), immutable pre-change MongoDB snapshots, compensating restores on partial failures, and conflict detection on rollbacks.
- **Local Self-Hosted Flagsmith Compose File (`docker/flagsmith.docker-compose.yml`):** Local PostgreSQL 15.5 + Flagsmith `2.295.2` + task processor setup with no static fallback secrets in Compose YAML.
- **REST API Contract (`docs/FRONTEND_DATA_CONTRACT.md`):** Documented JSON request/response shapes so another UI, CLI, or CI check can talk to the same backend.

---

## Core Features & Screenshots

- **Overview:** Live MongoDB & Flagsmith status, flag counts across environments, drift indicators, pending previews, and recent activity.
- **Environments:** View all discovered Flagsmith environments and search live base flag states.
- **Compare Configurations:** 2-way comparison or 3-way matrix with text search, status tabs (`All`, `Drifted Only`, `Matching`, `Mismatching`, `Missing`), diff-type filter, raw JSON inspector, and flag selection for promotion.
- **Safe Promotion:** Generates persisted previews with risk levels (`low`, `medium`, `high`), blocks missing/archived/v2/type-mismatched writes during preview with clear error messages, checks target hashes against stale edits (`409 STALE_PREVIEW`), requires typing protected environment names (such as `Production`), captures a MongoDB snapshot first, applies changes, and re-verifies Flagsmith.
- **Rollback History:** Lists preserved snapshots, lets operators preview changes and detect post-snapshot edits (`409 ROLLBACK_CONFLICT`) or v2 targets during preview, saves a safety `pre_rollback` snapshot, restores values in Flagsmith, and verifies the live result.
- **Activity History & Settings:** Filterable audit timeline plus admin-only user management and protected-environment lock toggles.

### Overview Dashboard
![FlagGuard Overview Dashboard](docs/screenshots/overview-dashboard.png)

### Compare Configurations (Drift View)
![FlagGuard Compare Configurations](docs/screenshots/compare-configurations.png)

### Safe Promotion Preview & Confirmation Modal
![FlagGuard Safe Promotion Preview](docs/screenshots/safe-promotion-preview.png)

![FlagGuard Protected Confirmation Modal](docs/screenshots/promotion-confirmation-modal.png)

### Verified Snapshot Rollback
![FlagGuard Verified Rollback](docs/screenshots/rollback-verified.png)

---

## Architecture & Tech Stack

```text
+-------------------------------------------------------------------+
|                        Developer Browser                          |
|         React 19 + Vite + JSX + ES6+ + CSS3 + Fetch API           |
|              http://localhost:5173 (Vite Dev Server)              |
+---------------------------------+---------------------------------+
                                  | REST JSON (HttpOnly Cookie + CSRF)
                                  v
+-------------------------------------------------------------------+
|                  FlagGuard Backend (Express MVC)                  |
|            http://localhost:5000/api (Node.js + Joi)              |
+----------------+----------------------------------+---------------+
                 |                                  |
                 | Mongoose ODM                     | HTTP + Api-Key Header
                 v                                  v
+---------------------------------+  +------------------------------+
|            MongoDB              |  |    Self-Hosted Flagsmith     |
|        127.0.0.1:27017          |  |    http://127.0.0.1:8000     |
| - Users (RBAC + bcryptjs)       |  | - Flagsmith API & UI         |
| - EnvironmentSettings           |  | - Task Processor (internal)  |
| - EnvironmentSnapshots          |  | - PostgreSQL 15.5            |
| - Promotions & ActivityLogs     |  |   (Docker Compose)           |
+---------------------------------+  +------------------------------+
```

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, React DOM, JavaScript (ES6+), JSX, Vite 6, HTML5, CSS3, Browser Fetch API |
| **Backend** | Node.js, Express.js, JavaScript (ES6+ ESM), Joi, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv` |
| **Database** | MongoDB + Mongoose |
| **Feature Engine** | Self-Hosted Open-Source Flagsmith (`docker.flagsmith.com/flagsmith/flagsmith:2.295.2`) + PostgreSQL 15.5 |

---

## Fresh Computer Setup Guide

Setup time depends on Docker image downloads, package installs, and your machine.

### Prerequisites

Install these tools on your machine before starting:

1. **Git**
2. **Docker Desktop** (Windows/macOS) or **Docker Engine + Docker Compose** (Linux) — needed for self-hosted Flagsmith
3. **Node.js v20 or newer** (includes `npm`)
4. **MongoDB 6.0 or newer** — either installed locally or run via Docker (shown in Step 4)

Confirm they are available in your terminal:

```bash
git --version
docker --version
docker compose version
node -v
npm -v
```

*(Make sure Docker Desktop is running before executing Docker commands, and ensure host ports `5000`, `5173`, `8000`, and `27017` are free.)*

---

### Step 1: Clone the Repository

```bash
git clone https://github.com/Prapannacodes/Flag-Guard.git
cd Flag-Guard
```

### Step 2: Create Your Local `.env` File and Generate Secrets

Because `docker/flagsmith.docker-compose.yml` does not ship hardcoded fallback secrets, create `.env` from `.env.example` **before** starting Flagsmith or the backend. (`backend/config/env.js` reads `backend/.env` first if present, otherwise root `.env`.)

**macOS / Linux (`bash`):**
```bash
cp .env.example .env
```

**Windows (`PowerShell`):**
```powershell
Copy-Item .env.example .env
```

Generate unique random strings locally (run this four times — once each for `JWT_SECRET`, `FLAGSMITH_POSTGRES_PASSWORD`, `FLAGSMITH_DJANGO_SECRET_KEY`, and `FLAGSMITH_WAREHOUSE_SECRET`):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Open `.env` in an editor and set your values:

```env
NODE_ENV=development
PORT=5000
FRONTEND_ORIGIN=http://localhost:5173
MONGODB_URI=mongodb://127.0.0.1:27017/flagguard

# Minimum 16 characters required
JWT_SECRET=<paste_generated_random_hex_string_1>
JWT_EXPIRES_IN=8h
COOKIE_SAME_SITE=lax
COOKIE_SECURE=false

# Flagsmith API config (fill FLAGSMITH_API_KEY after Step 3)
FLAGSMITH_BASE_URL=http://localhost:8000
FLAGSMITH_API_KEY=replace_with_flagsmith_organisation_api_key
FLAGSMITH_TIMEOUT_MS=8000

# Flagsmith Docker Compose secrets (required by docker/flagsmith.docker-compose.yml)
FLAGSMITH_POSTGRES_PASSWORD=<paste_generated_random_hex_string_2>
FLAGSMITH_DJANGO_SECRET_KEY=<paste_generated_random_hex_string_3>
FLAGSMITH_WAREHOUSE_SECRET=<paste_generated_random_hex_string_4>

# Initial RBAC users created by `npm run seed`
# Set a password of at least 8 characters for each role you want created
SEED_ADMIN_EMAIL=admin@flagguard.local
SEED_ADMIN_NAME=FlagGuard Admin
SEED_ADMIN_PASSWORD=<choose_local_admin_password_min_8_chars>
SEED_PROMOTER_EMAIL=promoter@flagguard.local
SEED_PROMOTER_NAME=Release Promoter
SEED_PROMOTER_PASSWORD=<choose_local_promoter_password_min_8_chars>
SEED_VIEWER_EMAIL=viewer@flagguard.local
SEED_VIEWER_NAME=Audit Viewer
SEED_VIEWER_PASSWORD=<choose_local_viewer_password_min_8_chars>
```

> **Security Reminder:** Never commit `.env`, API keys, or real passwords to Git. `.env` is ignored in `.gitignore`. Keep `.env.example` containing only blank password slots and placeholder text.

### Step 3: Start Self-Hosted Flagsmith with Docker Compose

Pass `--env-file .env` so Docker Compose reads your root `.env` variables cleanly (Flagsmith binds locally on `127.0.0.1:8000`, and `flagsmith-task-processor` runs internally on the Compose network without exposing a host port):

1. Start PostgreSQL, database migrations, Flagsmith API/UI (`2.295.2`), and the task processor:

   ```bash
   docker compose --env-file .env -f docker/flagsmith.docker-compose.yml up -d
   ```

   *(If using legacy v1 Compose, replace `docker compose` with `docker-compose`.)*

2. Wait until PostgreSQL passes its health check and migrations finish (timing depends on download speed and your machine), then check container status:

   ```bash
   docker compose --env-file .env -f docker/flagsmith.docker-compose.yml ps
   ```

   `flagguard_flagsmith_api`, `flagguard_flagsmith_worker`, and `flagguard_flagsmith_postgres` should show `Up` / healthy, and `migrate-db` should show `Exited (0)`.

3. Bootstrap the initial Flagsmith superuser (`admin@flagguard.local` unless overridden via `FLAGSMITH_ADMIN_EMAIL`), organisation (`FlagGuard Org`), and project (`FlagGuard Demo`):

   ```bash
   docker compose --env-file .env -f docker/flagsmith.docker-compose.yml exec flagsmith flagsmith bootstrap
   ```

   Copy the `http://localhost:8000/password-reset/confirm/...` link printed in the output.

4. Open that reset link in your browser, set a Flagsmith password, and log into **http://localhost:8000**.

5. In the Flagsmith dashboard:
   - Open **FlagGuard Demo**. Flagsmith creates `Development` and `Production` environments automatically. Optionally click **Create Environment** to add **`Staging`** (the 3-environment matrix requires 3+ environments). Keep **Feature Versioning v2** disabled on target environments so v1 promotion/rollback writes work.
   - Go to **Organisation Settings → API Access → Create API Key** (grant **Admin** permissions), copy the key, and paste it into `FLAGSMITH_API_KEY=` in your `.env` file.

### Step 4: Ensure MongoDB Is Running

- **Option A — Local MongoDB service:** Ensure MongoDB is running at `mongodb://127.0.0.1:27017`.
- **Option B — Run MongoDB with Docker instead:**
  ```bash
  docker run -d --name flagguard-mongo -p 27017:27017 mongo:7
  ```

### Step 5: Install Dependencies & Seed RBAC Users

Make sure you set passwords of **at least 8 characters** in `.env` first (`SEED_ADMIN_PASSWORD` is blank in `.env.example` by design).

**Backend:**
```bash
cd backend
npm install
npm run seed
```

`npm run seed` prints a JSON summary showing `"status": "created"` (or `"already_exists"`). If a role password is empty or under 8 characters, the command prints `[Seed Notice] Skipped role ...`; if zero usable accounts exist after running, `npm run seed` prints `[Seed Error]` and exits with code `1`.

**Frontend:**
```bash
cd ../frontend
npm install
cd ..
```

### Step 6: Start FlagGuard in Development Mode

The documented commands below run the **Vite development server** on port `5173`, which reads `PORT` from `.env` (defaulting to `5000`) and proxies `/api` requests to `http://127.0.0.1:<PORT>`.

Open **two terminal windows** in the repository root:

**Terminal 1 — Backend API (default `http://localhost:5000`):**
```bash
cd backend
npm run dev
```

**Terminal 2 — Frontend Vite Dev Server (`http://localhost:5173`):**
```bash
cd frontend
npm run dev
```

*(Note: Running `npm run build` in `frontend/` only checks and builds static files into `frontend/dist/`. It does not start a server, serve the built UI, or deploy the app by itself.)*

---

## Check That Everything Works

1. **Check the backend health API** in a browser or third terminal at **http://localhost:5000/api/health** (or `curl http://localhost:5000/api/health`):
   ```json
   {
     "success": true,
     "data": {
       "service": "flagguard-backend",
       "status": "ok",
       "environment": "development",
       "timestamp": "...",
       "dependencies": {
         "database": { "connected": true, "state": "connected" },
         "flagsmith": { "configured": true, "reachable": true, "status": "connected", "organisationCount": 1 }
       }
     }
   }
   ```

2. **Open the local web interfaces:**
   - **FlagGuard App:** **http://localhost:5173**
   - **Self-Hosted Flagsmith UI:** **http://localhost:8000** (or **http://127.0.0.1:8000**)

3. On FlagGuard's login page (**http://localhost:5173**), check that the bottom badges read **MongoDB OK** and **Flagsmith Live**. Sign in using `SEED_ADMIN_EMAIL` (`admin@flagguard.local`) and the password you set in `.env`. After signing in, the top navigation bar shows **Flagsmith Connected**.

---

## Working Example: Compare, Promote & Roll Back

Follow this walkthrough after login to verify live Flagsmith integration end-to-end:

### 1. Create a Real Mismatch in Flagsmith
1. Open **http://localhost:8000** and select **FlagGuard Demo**.
2. Create a standard feature named `promo_banner` with initial value `"off"` (disabled by default).
3. In Flagsmith's **Development** environment, turn `promo_banner` **ON** and set its value to `"holiday_sale"`.
4. Keep `promo_banner` **OFF** (`"off"`) in **Production**.

### 2. Compare Environments in FlagGuard
1. Open **http://localhost:5173** and click **Compare Configurations** in the sidebar.
2. Select **Source Environment:** `Development` and **Target Environment:** `Production` (click **Compare Live** to trigger a manual refresh if needed).
3. `promo_banner` appears as **`MISMATCH`** (`ENABLED_STATE_DIFF` and `VALUE_DIFF`: `true / "holiday_sale"` in Development vs `false / "off"` in Production).

### 3. Review & Confirm a Protected Production Promotion
1. Check the box next to `promo_banner` and click **Promote Selected (1)**.
2. On **Safe Promotion**, verify **Previous Value (`Production`)**, **Proposed Value (`Development`)**, **Change Type**, **Risk** (`HIGH`), and **Validation** (`VALID`), then click **Approve & Apply (1)**.
3. Because `Production` is protected, type `Production` into the confirmation modal and click **Apply to Production**.
4. FlagGuard verifies live target state against `targetStateHash`, persists a pre-promotion snapshot in MongoDB, updates Flagsmith, and displays **`Target Verified`**.
5. Refresh **Production** inside Flagsmith (**http://localhost:8000**): `promo_banner` is now **ON** with value `"holiday_sale"`.

### 4. Restore the Saved Snapshot
1. Click **Rollback History** in FlagGuard's sidebar.
2. On the `pre_promotion` snapshot row for `Production`, click **Restore** to generate a **Rollback Preview** showing current live state vs saved snapshot state (plus any post-snapshot conflicts).
3. Click **Confirm & Restore Snapshot**, type `Production` in the modal, and click **Execute Rollback**.
4. FlagGuard saves a `pre_rollback` safety snapshot, restores Flagsmith, preserves the original snapshot, and displays **`Restored & Verified`**.
5. Refresh **Production** in Flagsmith (**http://localhost:8000**) to confirm `promo_banner` returned to **OFF** (`"off"`).

---

## Roles & Security

| Role | Allowed Actions |
| :--- | :--- |
| **`admin`** | Full access: read dashboards/history, compare, preview/apply promotions, execute rollbacks, manage RBAC users, update environment settings |
| **`promoter`** | Read dashboards/history, compare environments, preview/apply promotions, preview/execute rollbacks (blocked from `/api/users` and `/api/settings`) |
| **`viewer`** | Read-only access across overview, environments, comparisons, snapshots, promotions list, and activity history |

Security measures in backend middleware & services:
- **Backend-Only Flagsmith Secret:** `FLAGSMITH_API_KEY` stays on the server and is scrubbed by `redactSecrets` before error responses.
- **HttpOnly Cookies + CSRF:** Login sets an `HttpOnly` JWT cookie (`fg_session`) and CSRF cookie (`fg_csrf`) rather than `localStorage`; state-changing routes validate `X-CSRF-Token` with `crypto.timingSafeEqual`.
- **Concurrency & Drift Guards:** Atomic promotion claim (`previewed` -> `applying`) blocks duplicate approvals; live target hash comparison rejects stale promotion previews (`409 STALE_PREVIEW`) and stale rollback previews (`409 STALE_ROLLBACK_PREVIEW`).
- **Validation & Rate Limits:** Joi validates request bodies, params, and queries while blocking `$`-prefixed object keys; login, promotion, and rollback routes apply in-memory rate limits.

---

## Running Tests & Build Checks

### Backend Tests (Offline Unit & Mocked API Tests)
```bash
cd backend
npm test
```
Runs unit tests (`drift.test.js`, `promotionRollback.test.js`) and HTTP/client/seed tests (`backend.test.js`) using mocked stores and local test servers. Without `TEST_MONGODB_URI`, the live MongoDB integration test is skipped automatically.

### Backend Tests with Live MongoDB Integration Test
Ensure MongoDB is running, then pass a dedicated test database URI:

**macOS / Linux (`bash`):**
```bash
cd backend
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/flagguard_test npm test
```

**Windows (`PowerShell`):**
```powershell
cd backend
$env:TEST_MONGODB_URI="mongodb://127.0.0.1:27017/flagguard_test"
npm test
```

*(Clear or omit `TEST_MONGODB_URI` if you only want offline tests afterward.)*

### Frontend Build Check (Static Bundle Only)
```bash
cd frontend
npm run build
```
Verifies that Vite compiles static assets into `frontend/dist/`. To use the app locally, run the development servers in Step 6 (`npm run dev`), or configure your own static server/reverse proxy to serve `frontend/dist/` alongside `/api` forwarding to the Express backend.

---

## API Endpoints

All endpoints return `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code": "...", "message": "..." } }`. Full payloads are in [`docs/FRONTEND_DATA_CONTRACT.md`](docs/FRONTEND_DATA_CONTRACT.md).

| Endpoint | Roles Allowed | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Express, MongoDB, and Flagsmith connectivity check |
| `POST /api/auth/login` | Public | Verify password and set `HttpOnly` session + CSRF cookies |
| `POST /api/auth/logout` | Authenticated | Clear session and CSRF cookies |
| `GET /api/auth/me` | Authenticated | Return active user profile and CSRF token |
| `GET /api/auth/csrf` | Authenticated | Refresh CSRF token cookie and return token |
| `GET /api/environments` | `admin`, `promoter`, `viewer` | Discover Flagsmith orgs, projects, environments, and flag counts |
| `GET /api/flags/:environmentId` | `admin`, `promoter`, `viewer` | Fetch normalized live flags for one environment |
| `GET /api/compare` | `admin`, `promoter`, `viewer` | 2-way (`?source=id1&target=id2`) or 3-way (`?environments=id1,id2,id3`) diff |
| `POST /api/promotions/preview` | `admin`, `promoter` | Validate selected diffs and save a pending preview |
| `POST /api/promotions/apply` | `admin`, `promoter` | Save pre-change snapshot, write Flagsmith states, verify result |
| `GET /api/promotions` | `admin`, `promoter`, `viewer` | List promotion previews and execution outcomes |
| `GET /api/snapshots` | `admin`, `promoter`, `viewer` | List saved MongoDB snapshots |
| `GET /api/snapshots/:snapshotId` | `admin`, `promoter`, `viewer` | Read one preserved snapshot |
| `POST /api/rollback/:snapshotId` | `admin`, `promoter` | `confirm: false` previews conflicts/v2 blocks; `confirm: true` restores & verifies |
| `GET /api/history` | `admin`, `promoter`, `viewer` | Paginated, filterable activity audit timeline |
| `GET/POST/PATCH /api/users` | `admin` | List, create, and update RBAC operator accounts |
| `GET/PATCH /api/settings/environments` | `admin` | Read/update environment stage and protected confirmation lock |

---

## Common Setup Fixes

- **Compose complains about unset `FLAGSMITH_*` variables:** Make sure `.env` exists in the repo root (Step 2) with all `FLAGSMITH_POSTGRES_PASSWORD`, `FLAGSMITH_DJANGO_SECRET_KEY`, and `FLAGSMITH_WAREHOUSE_SECRET` values filled in, and pass `--env-file .env` to `docker compose`.
- **Flagsmith not responding right after `up -d`:** Wait for PostgreSQL health check and `migrate-db` (`Exited (0)`) to finish before running `flagsmith bootstrap`.
- **Lost the `flagsmith bootstrap` reset link:** Reset the local Flagsmith password via CLI (`admin@flagguard.local` or your `FLAGSMITH_ADMIN_EMAIL`):
  ```bash
  docker compose --env-file .env -f docker/flagsmith.docker-compose.yml exec flagsmith flagsmith changepassword admin@flagguard.local
  ```
- **`/api/health` shows `database.connected: false`:** Start local MongoDB (or the Docker MongoDB container from Step 4) and check `MONGODB_URI` in `.env`.
- **`/api/health` shows Flagsmith `401` / `403` (`FLAGSMITH_AUTH_FAILED`):** Ensure `FLAGSMITH_API_KEY` in `.env` was created under **Organisation Settings → API Access** with **Admin** access (not an environment SDK client key).
- **`npm run seed` skips roles or fails with `[Seed Error]`:** Add passwords of at least 8 characters for `SEED_ADMIN_PASSWORD` (and any other roles you want) in `.env`, then re-run `npm run seed`.
- **Port conflict (`5000`, `5173`, `8000`, or `27017`):** Free the conflicting port, or change `PORT` in `.env` (`frontend/vite.config.js` reads `PORT` automatically for the Vite dev proxy).

---

## Known Limits

- **Feature Versioning v2 Environments:** Environments with Flagsmith `use_v2_feature_versioning: true` are detected during both promotion preview and rollback preview (as well as during writes) and blocked from direct v1 writes (`V2_VERSIONING_UNSUPPORTED`).
- **Missing Target Features & Segment Overrides:** Missing features and segment/identity override differences are reported during comparisons and blocked from automatic overwrites.
- **Non-Atomic Multi-Flag Upstream Writes:** Flagsmith's API updates one feature state per HTTP request. If a multi-flag promotion fails midway, FlagGuard attempts compensating rollbacks for earlier modified flags and logs per-flag outcomes.
- **Single-Process Rate Limiting & Development Proxy:** Rate limiting uses in-memory buckets (`Map`), and local UI-to-API routing uses the Vite dev server proxy (`frontend/vite.config.js`). Serving the compiled `frontend/dist/` bundle in production requires hosting it behind your own web server or reverse proxy.
