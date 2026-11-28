# FlagGuard

**Spot feature flag drift early. Promote safely. Roll back fast.**

FlagGuard is a developer tool built for **Toggle Wars: The Flagsmith Experimentation Hackathon — Track 3 (Build on Open Source Flagsmith)**. It connects to a real, self-hosted open-source Flagsmith instance to keep **Development**, **Staging**, and **Production** in sync without guesswork.

---

## Contents

- [Why We Built This](#why-we-built-this)
- [How FlagGuard Uses Flagsmith](#how-flagguard-uses-flagsmith)
- [What You Can Do in FlagGuard](#what-you-can-do-in-flagguard)
- [Screenshots](#screenshots)
- [How It Fits Together](#how-it-fits-together)
- [What You Need Before Starting](#what-you-need-before-starting)
- [Fresh Computer Setup Guide](#fresh-computer-setup-guide)
- [Check That Everything Works](#check-that-everything-works)
- [Quick Example: Compare, Promote & Roll Back](#quick-example-compare-promote--roll-back)
- [Roles & Security](#roles--security)
- [Running Tests](#running-tests)
- [API Endpoints](#api-endpoints)
- [Common Setup Fixes](#common-setup-fixes)
- [Known Limits](#known-limits)

---

## Why We Built This

When teams test features in Development and Staging, flags get toggled on, remote values get tweaked, and A/B splits get adjusted. Over time, Development, Staging, and Production stop matching.

Fixing this by hand inside a dashboard is risky:
- You can miss a changed value or toggle the wrong flag in Production.
- There is no clear preview of what will change before you click save.
- If a change breaks Production, there is no saved snapshot to undo all modified flags together.

**FlagGuard fixes this.** Flagsmith still stores and evaluates your feature flags. FlagGuard adds a safety layer on top: it compares your environments side by side, asks a human to review and confirm changes, saves a backup snapshot in MongoDB first, applies the update through Flagsmith, checks that the update landed, and lets you undo the release if needed.

---

## How FlagGuard Uses Flagsmith

FlagGuard talks directly to a self-hosted Flagsmith server over Flagsmith's Management API. Nothing is faked or hardcoded.

- **Dynamic Discovery (`backend/services/flagsmith/discoveryService.js`):** Fetches organisations (`/api/v1/organisations/`), projects (`/api/v1/projects/`), and environments (`/api/v1/environments/?project=<id>`), following paginated pages automatically.
- **Live Flag Reading (`backend/services/flagsmith/flagReaderService.js`):** Fetches project feature definitions and per-environment feature states (`/api/v1/environments/<api_key>/featurestates/`). Segment and identity overrides are tracked separately so base environment comparisons stay accurate.
- **Safe Writing (`backend/services/flagsmith/flagWriterService.js`):** Sends `PATCH` updates for standard flags and full `PUT` updates when multivariate percentages change (as required by Flagsmith's API). Environments using Flagsmith Feature Versioning v2 are detected and safely blocked from v1 writes.
- **Post-Change Verification:** After every promotion or rollback, FlagGuard fetches the target environment from Flagsmith again to confirm the live values actually match what was requested.

---

## What You Can Do in FlagGuard

- **Overview Dashboard:** See live connection health (MongoDB + Flagsmith), flag counts across Development, Staging, and Production, drift status, and recent actions.
- **Environment Inspector:** Browse every discovered Flagsmith environment and search live flags, enabled states, values, and multivariate options.
- **2-Way and 3-Way Compare:** Pick any two environments (or compare three at once) to see which flags **Match**, have a **Mismatch**, or are **Missing**.
- **Safe Promotion:** Select mismatched flags, review a preview showing old vs new values and risk levels (`low`, `medium`, `high`), type the environment name (for protected environments like `Production`), save a pre-change backup in MongoDB, apply changes, and verify the live result.
- **Snapshot Rollback:** Preview any saved snapshot, check whether someone edited Flagsmith manually after the snapshot was taken (conflict check), confirm the rollback, restore previous states, and verify Flagsmith again.
- **Activity History:** View a timestamped log of comparisons, previews, promotions, failures, rollbacks, and user/setting updates.
- **Role-Based Login:** Separate **Admin**, **Promoter**, and **Viewer** permissions enforced on the backend.

---

## Screenshots

### Overview Dashboard
![FlagGuard Overview Dashboard](docs/screenshots/overview-dashboard.png)

### Compare Environments (Drift View)
![FlagGuard Compare Configurations](docs/screenshots/compare-configurations.png)

### Safe Promotion Preview & Confirmation Modal
![FlagGuard Safe Promotion Preview](docs/screenshots/safe-promotion-preview.png)

![FlagGuard Protected Confirmation Modal](docs/screenshots/promotion-confirmation-modal.png)

### Verified Snapshot Rollback
![FlagGuard Verified Rollback](docs/screenshots/rollback-verified.png)

---

## How It Fits Together

```text
+-------------------------------------------------------------------+
|                        Developer Browser                          |
|         React 19 + Vite + JSX + ES6+ + CSS3 + Fetch API           |
|              http://localhost:5173 (FlagGuard UI)                 |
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
|        127.0.0.1:27017          |  |    http://localhost:8000     |
| - Users (RBAC + bcryptjs)       |  | - Flagsmith API & UI         |
| - EnvironmentSettings           |  | - Task Processor (:8001)     |
| - EnvironmentSnapshots          |  | - PostgreSQL 15.5            |
| - Promotions & ActivityLogs     |  |   (Docker Compose)           |
+---------------------------------+  +------------------------------+
```

| Part | Built With |
| :--- | :--- |
| **Frontend** | React 19, React DOM, JavaScript (ES6+), JSX, Vite 6, HTML5, CSS3, Fetch API |
| **Backend** | Node.js, Express.js, JavaScript (ES6+ ESM), Joi, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv` |
| **Database** | MongoDB + Mongoose |
| **Feature Flag Engine** | Self-Hosted Open-Source Flagsmith (`docker.flagsmith.com/flagsmith/flagsmith:latest`) + PostgreSQL 15.5 |

---

## What You Need Before Starting

On a fresh computer, install these tools first:

1. **Git** — to clone the code.
2. **Docker Desktop** (Windows/Mac) or **Docker + Docker Compose** (Linux) — to run self-hosted Flagsmith.
3. **Node.js v20 or newer** (includes `npm`) — to run the FlagGuard backend and frontend.
4. **MongoDB 6.0 or newer** — to store FlagGuard users, promotion history, snapshots, and logs. *(If you do not want to install MongoDB locally, you can run it in Docker with one command shown in Step 3 below.)*

Quick check in your terminal to confirm they are installed:

```bash
git --version
docker --version
docker compose version
node -v
npm -v
```

*(Note: Make sure Docker Desktop is open and running before you run Docker commands.)*

---

## Fresh Computer Setup Guide

Follow these steps in order. It takes about 5 minutes.

### Step 1: Clone the Repository

```bash
git clone https://github.com/Prapannacodes/Flag-Guard.git
cd Flag-Guard
```

### Step 2: Start Self-Hosted Flagsmith with Docker Compose

1. Start Flagsmith, its Postgres database, and its task worker:

   ```bash
   docker compose -f docker/flagsmith.docker-compose.yml up -d
   ```

   *(If your system uses the older hyphen command, run `docker-compose -f docker/flagsmith.docker-compose.yml up -d`.)*

2. Wait about 20–30 seconds for database migrations to finish, then check container status:

   ```bash
   docker compose -f docker/flagsmith.docker-compose.yml ps
   ```

   You should see `flagguard_flagsmith_api`, `flagguard_flagsmith_worker`, and `flagguard_flagsmith_postgres` running (`Up`), and `migrate-db` exited cleanly (`Exited (0)`).

3. Create your initial Flagsmith admin user, organisation, and project:

   ```bash
   docker compose -f docker/flagsmith.docker-compose.yml exec flagsmith flagsmith bootstrap
   ```

   The command prints a password-reset URL like:
   `http://localhost:8000/password-reset/confirm/...`

4. Open that URL in your browser, set your Flagsmith password, and log into **http://localhost:8000**.

5. Inside the Flagsmith web UI:
   - Open your project (`FlagGuard Demo`) and make sure you have three environments: **`Development`**, **`Staging`**, and **`Production`**. *(Flagsmith creates `Development` and `Production` automatically; click **Create Environment** in the sidebar to add `Staging` if needed.)*
   - Go to **Organisation Settings → API Access → Create API Key** (give it **Admin** permission), copy the API key, and keep it handy for Step 4.

### Step 3: Start MongoDB

- **Option A — Local MongoDB installed:** Make sure the MongoDB service is running on `127.0.0.1:27017`.
- **Option B — No local MongoDB? Run it with Docker:**

  ```bash
  docker run -d --name flagguard-mongo -p 27017:27017 mongo:7
  ```

### Step 4: Configure FlagGuard (`.env`)

Copy `.env.example` to `.env` in the main project folder:

**macOS / Linux (`bash`):**
```bash
cp .env.example .env
```

**Windows (`PowerShell`):**
```powershell
Copy-Item .env.example .env
```

Generate a random 64-character string for `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Open `.env` in any text editor and update these values:

```env
# Required security & database settings
MONGODB_URI=mongodb://127.0.0.1:27017/flagguard
JWT_SECRET=<paste_the_random_string_you_generated>

# Connect FlagGuard to your self-hosted Flagsmith
FLAGSMITH_BASE_URL=http://localhost:8000
FLAGSMITH_API_KEY=<paste_your_flagsmith_organisation_api_key>

# Passwords for initial local users (minimum 8 characters each)
SEED_ADMIN_EMAIL=admin@flagguard.local
SEED_ADMIN_PASSWORD=<choose_an_admin_password>
SEED_PROMOTER_EMAIL=promoter@flagguard.local
SEED_PROMOTER_PASSWORD=<choose_a_promoter_password>
SEED_VIEWER_EMAIL=viewer@flagguard.local
SEED_VIEWER_PASSWORD=<choose_a_viewer_password>
```

> **Important Security Note:** Never commit `.env`, API keys, or real passwords to GitHub. `.env` is already listed in `.gitignore`. Keep only placeholder text inside `.env.example`.

### Step 5: Install Dependencies and Seed Login Accounts

**Backend setup + user seed:**
```bash
cd backend
npm install
npm run seed
```

You should see a JSON summary showing `admin`, `promoter`, and `viewer` accounts created. *(Any role whose `SEED_*_PASSWORD` was left empty is skipped safely.)*

**Frontend setup:**
```bash
cd ../frontend
npm install
cd ..
```

### Step 6: Start FlagGuard

Open **two terminal windows** in the project root folder:

**Terminal 1 — Backend API (`http://localhost:5000`):**
```bash
cd backend
npm run dev
```

**Terminal 2 — Frontend UI (`http://localhost:5173`):**
```bash
cd frontend
npm run dev
```

---

## Check That Everything Works

1. **Test the backend health endpoint** in a third terminal or browser:
   Open **http://localhost:5000/api/health** (or run `curl http://localhost:5000/api/health`).

   You want to see `"status": "ok"` and both dependencies connected:
   ```json
   {
     "success": true,
     "data": {
       "service": "flagguard-backend",
       "status": "ok",
       "dependencies": {
         "database": { "connected": true, "state": "connected" },
         "flagsmith": { "configured": true, "reachable": true, "status": "connected", "organisationCount": 1 }
       }
     }
   }
   ```

2. **Open FlagGuard in your browser:**
   - **FlagGuard App:** **http://localhost:5173**
   - **Flagsmith Dashboard (for comparison):** **http://localhost:8000**

3. On the FlagGuard Login page, confirm the two top status dots show **MongoDB Connected** and **Flagsmith Connected**, then sign in with your `SEED_ADMIN_EMAIL` (`admin@flagguard.local`) and the password you set in `.env`.

---

## Quick Example: Compare, Promote & Roll Back

Try this 2-minute walkthrough to see FlagGuard working directly with your local Flagsmith instance:

### 1. Create a Real Configuration Difference in Flagsmith
1. Open **http://localhost:8000** and select your project (`FlagGuard Demo`).
2. Create a feature named `checkout_banner` with initial value `"off"` (disabled by default).
3. Switch to **Development** in Flagsmith, turn `checkout_banner` **ON**, and set its value to `"holiday_sale"`.
4. Leave `checkout_banner` **OFF** (`"off"`) in **Production**.

### 2. Spot the Drift in FlagGuard
1. Open **http://localhost:5173** and click **Compare** in the left sidebar.
2. Select **Source:** `Development` and **Target:** `Production`, then click **Compare**.
3. `checkout_banner` appears as **`MISMATCH`** (`false / "off"` in Production vs `true / "holiday_sale"` in Development).

### 3. Promote Safely to Production
1. Check the box next to `checkout_banner` and click **Promote Selected**.
2. On the **Safe Promotion** page, review the change table (previous state, new state, change type, risk level, and validation status).
3. Click **Apply Approved Promotion**. Because `Production` is protected, type `Production` in the popup box to confirm.
4. FlagGuard saves a pre-change backup snapshot in MongoDB, pushes the update to Flagsmith, and re-fetches Flagsmith to show **`Target Verified`**.
5. Refresh Flagsmith at **http://localhost:8000** -> **Production**: `checkout_banner` is now actually **ON** with value `"holiday_sale"`.

### 4. Roll Back from the Saved Snapshot
1. Click **Rollback** in FlagGuard's left sidebar.
2. Pick the snapshot created just before the promotion and click **Preview Rollback**.
3. Confirm the target name (`Production`) and execute the rollback.
4. FlagGuard restores `checkout_banner` in Flagsmith, verifies the live state (`Restored & Verified`), and keeps the snapshot + audit entry in **Activity History**.
5. Refresh Flagsmith (`Production`) again — `checkout_banner` is back to **OFF** (`"off"`).

---

## Roles & Security

| Role | What They Can Do |
| :--- | :--- |
| **`admin`** | Full access: view dashboards, compare, promote, roll back, manage users, edit environment locks |
| **`promoter`** | View dashboards, compare environments, preview/apply promotions, run rollbacks (cannot manage users or settings) |
| **`viewer`** | Read-only access to dashboards, comparisons, snapshots, and activity history |

Key security protections built into the backend:
- **API Key Isolation:** `FLAGSMITH_API_KEY` stays inside Node.js and is never sent to React or logged in errors.
- **Session & CSRF Protection:** Login sessions use `HttpOnly` signed JWT cookies (nothing stored in `localStorage` or `sessionStorage`). Write endpoints verify a matching `X-CSRF-Token` header.
- **Stale State Checks:** Before applying a promotion, FlagGuard hashes the live target state to reject stale previews (`409 STALE_PREVIEW`). Before rolling back, it checks for manual post-snapshot changes (`409 ROLLBACK_CONFLICT`).
- **Input & Query Checks:** Joi schemas validate bodies, params, and query parameters, and block `$`-prefixed MongoDB operator keys.
- **Rate Limiting:** Login, promotion, and rollback routes enforce per-window request limits.

---

## Running Tests

### Backend Unit & Safety Tests (No MongoDB Needed)
```bash
cd backend
npm test
```

### Full Backend + Live MongoDB Integration Tests
Make sure MongoDB is running first, then set `TEST_MONGODB_URI` to a separate test database:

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

### Frontend Production Build Check
```bash
cd frontend
npm run build
```

---

## API Endpoints

All routes return `{ "success": true, "data": ... }` or `{ "success": false, "error": { "code": "...", "message": "..." } }`. Full schemas are documented in [`docs/FRONTEND_DATA_CONTRACT.md`](docs/FRONTEND_DATA_CONTRACT.md).

| Endpoint | Access | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Backend, MongoDB, and Flagsmith connectivity check |
| `POST /api/auth/login` | Public | Signs in user and sets `HttpOnly` session + CSRF cookies |
| `POST /api/auth/logout` | Logged in | Clears session and CSRF cookies |
| `GET /api/auth/me` | Logged in | Returns active user role and CSRF token |
| `GET /api/environments` | Any role | Lists discovered Flagsmith orgs, projects, environments, and flag counts |
| `GET /api/flags/:environmentId` | Any role | Reads live normalized flags for one environment |
| `GET /api/compare` | Any role | 2-way (`?source=id1&target=id2`) or 3-way (`?environments=id1,id2,id3`) diff |
| `POST /api/promotions/preview` | `admin`, `promoter` | Validates selected changes and stores a promotion preview |
| `POST /api/promotions/apply` | `admin`, `promoter` | Saves snapshot, writes changes to Flagsmith, and verifies result |
| `GET /api/promotions` | Any role | Lists saved promotion previews and past runs |
| `GET /api/snapshots` | Any role | Lists pre-promotion backup snapshots |
| `GET /api/snapshots/:snapshotId` | Any role | Reads one full snapshot |
| `POST /api/rollback/:snapshotId` | `admin`, `promoter` | `confirm: false` previews conflicts; `confirm: true` restores & verifies |
| `GET /api/history` | Any role | Filterable audit log of all actions |
| `GET/POST/PATCH /api/users` | `admin` | Create or update RBAC operator accounts |
| `GET/PATCH /api/settings/environments` | `admin` | Set environment stage labels and confirmation locks |

---

## Common Setup Fixes

- **`flagsmith` container shows `unhealthy` or refuses connection right after `up -d`:** Wait ~20–30 seconds for `migrate-db` to finish first-run migrations, then retry `flagsmith bootstrap`.
- **Lost the `flagsmith bootstrap` password link:** You can reset the Flagsmith user password directly with:
  ```bash
  docker compose -f docker/flagsmith.docker-compose.yml exec flagsmith flagsmith changepassword admin@flagguard.local
  ```
- **`/api/health` shows `database.connected: false`:** Start local MongoDB (or run the Docker MongoDB container from Step 3) and double-check `MONGODB_URI` in `.env`.
- **`/api/health` shows Flagsmith error (`401` / `403`):** Make sure `FLAGSMITH_API_KEY` in `.env` came from **Organisation Settings → API Access** (not an Environment client key) and has **Admin** permissions.
- **`npm run seed` says `skipped_missing_env`:** Add passwords (at least 8 characters) for `SEED_ADMIN_PASSWORD`, `SEED_PROMOTER_PASSWORD`, and `SEED_VIEWER_PASSWORD` in `.env`, then re-run `npm run seed`.
- **Port already in use (`5000`, `5173`, or `8000`):** Stop any other process using that port, or change `PORT` in `.env` (keep `frontend/vite.config.js` proxy in sync if you change the backend port).

---

## Known Limits

- **Feature Versioning v2 Environments:** Environments with Flagsmith `use_v2_feature_versioning: true` are detected and blocked from legacy v1 writes (`V2_VERSIONING_UNSUPPORTED`).
- **Missing Features & Segment Overrides:** Missing target features and segment override rules are highlighted in comparisons and blocked from silent writes so existing targeting rules are never altered by accident.
- **Non-Atomic Multi-Flag Writes:** Flagsmith updates one feature state per API request. If a multi-flag promotion fails midway, FlagGuard attempts compensating rollbacks on earlier flags and reports exact per-flag status.
- **Single-Node Rate Limiter:** Request limits use in-memory storage suited for single-instance hosting rather than multi-node Redis clusters.
