<div align="center">

# 🚨 PulseOps

### When your app goes down, PulseOps is already on it.

**Incident management & uptime monitoring platform** · Web Development 3 capstone project

![Node.js](https://img.shields.io/badge/Node.js-20+-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-7+-47A248?logo=mongodb&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socket.io&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![JWT](https://img.shields.io/badge/Auth-JWT%20%2B%202FA-7c5cff)
![Tests](https://img.shields.io/badge/tests-52%20passing-22c55e)

### 🌐 [Live demo](https://pulseops-0ro7.onrender.com) · 🟢 [Public status page](https://pulseops-0ro7.onrender.com/status)

Sign in with the one-click role buttons, or as `admin@pulseops.dev` / `Pulse@123`. Then open **Chaos Lab** and crash a service.

<sub>Hosted on Render's free plan: if nobody has visited for 15 minutes, the first load takes about 50 seconds while the server wakes up.</sub>

</div>

---

## 🤔 What is PulseOps?

Imagine Instagram stops working at 2 AM. PulseOps is the tool a tech company uses to handle that moment:

1. **It notices.** It checks every part of the app every 10 seconds.
2. **It tries to fix it by itself.** If a service crashed, it restarts it automatically.
3. **If that fails, it pages the on-call engineer.** If they don't respond, it escalates to the team lead, then the admin.
4. **The team fixes it together** in a live war-room chat.
5. **Users are kept informed** on a public status page.
6. **Afterwards, AI writes a postmortem**, and dashboards show how reliable each service is.

The project includes two demo apps, **PixelGram** (Instagram-like) and **PayFlow** (payments API), plus a **Chaos Lab** to break them on purpose from the browser.

---

## 🎯 A. Problem Statement

When an app goes down, the users usually notice before the engineers do. Alerts go to a group chat where everyone assumes someone else will handle them, and nobody follows up. Simple crashes that a restart would fix still wake people up. Users see nothing but a broken app, and postmortems get skipped, so the same failures repeat.

**Target users:** software and DevOps engineers, team leads, platform admins, business stakeholders, and the end users of the monitored apps.

**Why it is needed:**
- Outages are detected in seconds, not after user complaints.
- Exactly one person is paged at a time, and escalation is automatic.
- Auto-heal fixes simple crashes without a human.
- Users get live status updates.
- AI postmortems and a tamper-proof audit log make every incident reviewable.

---

## 💡 B. Solution & Technology Stack

PulseOps is a full-stack **MVC** application: an Express REST API, MongoDB, a Socket.IO real-time layer, an internal EventEmitter event bus, and a React frontend.

### ✨ Key features
- **Five health-check types:** HTTP, keyword, TCP port, SSL certificate, and heartbeat (for cron jobs)
- **Auto-heal:** restarts crashed services through a `child_process` supervisor
- **On-call rotations and escalation** (on-call → team lead → admin), with a live paging alarm
- **War-room chat**, live presence and a live activity feed
- **Public status page** with 90-day uptime, "Not working for me" reports and email subscriptions
- **User-report spike detection** and **planned maintenance windows** (alerts paused during the window)
- **AI (Gemini, with a rules-engine fallback):** postmortems, plain-English summaries, alert classification, similar past incidents, suggested next steps, and an "Ask PulseOps" assistant
- **Chaos Lab:** break the demo apps from the browser (crash, hard crash, slow or broken component, user report spike, stuck cron job) and watch PulseOps react live
- **Analytics:** MTTA, MTTR, uptime, SLO error budgets, p50/p95/p99 latency
- **Security:** bcrypt, JWT access tokens plus rotating refresh tokens, TOTP 2FA, session management, account lockout, RBAC, API keys, and a tamper-proof audit log

| Layer | Technology |
|---|---|
| Backend | Node.js 20+, Express 4 |
| Database | MongoDB 7+, Mongoose 8 (aggregation, TTL, text and compound indexes) |
| Real-time | Socket.IO 4, EventEmitter |
| Auth | jsonwebtoken, bcryptjs, cookie-parser, qrcode |
| Config | dotenv |
| AI | Google Gemini API |
| Frontend | React 18, React Router, Vite, Axios, Recharts |
| Testing | Node test runner, Supertest (52 tests), Postman collection (80 requests) |

---

## 🚀 C. How to Run the Application

**Prerequisites:** Node.js 20+, npm, MongoDB 7+ (running locally or on Atlas), Git.

**1. Clone the repository**

```bash
git clone https://github.com/siddhiagrawal05/PulseOps.git
cd PulseOps
```

**2. Install dependencies**

```bash
npm install
```

This installs the server and client too, and creates `server/.env` from `server/.env.example`.

**3. Environment variables** (`server/.env`, the defaults work locally)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `5000` | API port |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/pulseops` | MongoDB connection string |
| `CLIENT_URL` | `http://localhost:5173` | Allowed CORS origin |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | placeholder | Token secrets (change them) |
| `JWT_ACCESS_EXPIRES` / `JWT_REFRESH_EXPIRES` | `15m` / `7d` | Token lifetimes |
| `GEMINI_API_KEY` | empty | Optional. The AI features fall back to a rules engine without it |
| `HEAL_TOKEN` | `pulseops-heal-token` | Shared secret for the restart supervisor |
| `SUPERVISOR_URL` | `http://localhost:4100` | Control API of the demo services, used by the Chaos Lab |

**4. Database setup**

Start MongoDB. Demo data loads automatically the first time the database is empty. To reset it at any time:

```bash
npm run seed
```

**5. Start everything** (demo apps, API and React app)

```bash
npm run dev
```

**6. Open** http://localhost:5173. The public status page is at http://localhost:5173/status.

**Demo accounts** (password `Pulse@123`, or use the one-click role buttons on the login page)

| Role | Email |
|---|---|
| Admin | `admin@pulseops.dev` |
| Team Lead | `lead@pulseops.dev` |
| On-call Engineer | `engineer@pulseops.dev` |
| Stakeholder | `stakeholder@pulseops.dev` |

**Simulate an outage**

Log in as Admin or Team Lead and open **Chaos Lab** in the sidebar. Pick a scenario and click **Run scenario**. You can also do it from the terminal:

```bash
npm run simulate -- --mode=crash
npm run simulate -- --mode=crash-hard
npm run simulate -- --mode=recover
```

`crash` is fixed automatically by auto-heal. `crash-hard` pages the engineer and escalates. `recover` brings the service back.

**Run tests:** `npm test`

---

## 👥 D. Actors / User Roles

| Actor | Responsibilities |
|---|---|
| **Admin** | Manages users, teams, services, health checks, escalation policies and API keys; reads the audit log |
| **Team Lead** | Sets the on-call rotation, declares incidents, assigns responders, changes severity, posts status updates, schedules maintenance, generates postmortems |
| **On-call Engineer** | Gets paged, acknowledges, investigates, chats in the war room, restarts services, resolves incidents |
| **Stakeholder** | Read-only: incidents, AI summaries, services, analytics, AI assistant |
| **Public visitor** | Views the status page, reports problems, subscribes to updates (no login) |
| **Monitored Service** | Sends alerts and heartbeats using an API key or token |

---

## 📡 E. Actor-Wise API Documentation

**Base URL:** `http://localhost:5000/api` · **Auth header:** `Authorization: Bearer <accessToken>` · **Machine auth:** `x-api-key: <key>`

### 🔑 All users (authentication)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/auth/register` | Sign up (always gets the stakeholder role) |
| POST | `/auth/login` | Log in, get an access token and refresh cookie |
| POST | `/auth/2fa/verify` | Second login step when 2FA is on |
| POST | `/auth/refresh` | New access token (rotates the refresh cookie) |
| POST | `/auth/logout` | Sign out |
| GET | `/auth/me` | Current user |
| PUT | `/auth/password` | Change password |
| GET / DELETE | `/auth/sessions` | List or sign out devices |
| POST | `/auth/2fa/setup` · `/auth/2fa/enable` · `/auth/2fa/disable` | Manage 2FA |

`POST /api/auth/login`

```json
{ "email": "engineer@pulseops.dev", "password": "Pulse@123" }
```

Response `200`:

```json
{
  "success": true,
  "message": "Logged in successfully",
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": { "name": "Kabir Singh", "email": "engineer@pulseops.dev", "role": "engineer", "team": { "name": "Platform" } }
  }
}
```

### 👑 Admin

| Method | Endpoint | Purpose |
|---|---|---|
| GET / POST | `/users` | List or create users |
| PUT / DELETE | `/users/:id` | Update (role, unlock, reset 2FA) or delete a user |
| POST / PUT | `/teams` · `/teams/:id` | Create or update teams |
| PUT | `/escalation-policies/:teamId` | Set escalation levels |
| POST / PUT / DELETE | `/services` · `/services/:id` | Manage services and auto-heal settings |
| POST / PUT / DELETE | `/services/:id/components` | Manage health-checked components |
| POST | `/services/:id/api-key` | Generate a service API key |
| GET | `/audit-logs` | Tamper-proof audit trail |

`POST /api/users`

```json
{ "name": "Ishaan Gupta", "email": "ishaan@pulseops.dev", "password": "Temp@1234", "role": "engineer" }
```

Response `201`:

```json
{
  "success": true,
  "message": "User created. They must change the temporary password when they first sign in.",
  "data": { "name": "Ishaan Gupta", "email": "ishaan@pulseops.dev", "role": "engineer", "mustChangePassword": true }
}
```

### 🧭 Team Lead

| Method | Endpoint | Purpose |
|---|---|---|
| PUT | `/teams/:id/on-call` | Change the on-call rotation |
| POST | `/incidents` | Declare an incident |
| PUT | `/incidents/:id/assign` · `/severity` · `/public-message` | Assign, change severity, post a status update |
| POST | `/incidents/:id/postmortem` | Generate the AI postmortem |
| GET / POST / PUT / DELETE | `/maintenance` | Manage maintenance windows |
| GET | `/chaos` · `/chaos/history` | Demo services' live state, scenarios and past runs |
| POST | `/chaos/run` | Run a Chaos Lab scenario (`scenario`, `service?`, `component?`, `state?`) |

`POST /api/incidents`

```json
{ "serviceId": "6b0c772cfde8ffd5eb8ca269", "title": "Image uploads failing for Android users", "severity": "SEV2" }
```

Response `201`:

```json
{
  "success": true,
  "message": "Incident declared",
  "data": { "code": "INC-1018", "title": "Image uploads failing for Android users", "severity": "SEV2", "status": "triggered", "source": "manual" }
}
```

### 🛠️ On-call Engineer

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/incidents` · `/incidents/:id` | List incidents, or one with its timeline |
| PUT | `/incidents/:id/acknowledge` | Acknowledge (stops escalation) |
| PUT | `/incidents/:id/status` · `/resolve` | Investigate or resolve |
| POST | `/incidents/:id/messages` | Post in the war room |
| POST | `/services/:id/heal` · `/check` | Restart a service or run checks now |
| GET / POST | `/incidents/:id/similar` · `/suggestions` | Similar past incidents, AI next steps |

`PUT /api/incidents/:id/acknowledge`, response `200`:

```json
{
  "success": true,
  "message": "Incident acknowledged",
  "data": { "code": "INC-1018", "status": "acknowledged", "acknowledgedAt": "2026-11-29T19:22:31.683Z" }
}
```

### 📊 Stakeholder

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/incidents/:id/summary` | Plain-English AI summary |
| GET | `/services` · `/teams` | Services and teams |
| GET | `/analytics/overview` · `/uptime` · `/slo` | MTTA, MTTR, uptime, error budgets |
| POST | `/assistant/ask` | Ask PulseOps a question |

`GET /api/incidents/:id/summary`, response `200`:

```json
{
  "success": true,
  "data": { "text": "Users had trouble using PixelGram. It has been fixed. The team will review what happened to stop it from happening again.", "generatedBy": "rules-engine" }
}
```

### 🌍 Public visitor (no login)

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/public/status` | Live status of all public services |
| GET | `/public/services/:slug/history` | Daily uptime history |
| POST | `/public/services/:slug/reports` | "Not working for me" report |
| POST | `/public/services/:slug/subscribe` | Get notified when issues are resolved |

`POST /api/public/services/pixelgram/subscribe`

```json
{ "email": "user@example.com" }
```

Response `201`:

```json
{ "success": true, "message": "You will be notified when PixelGram issues are resolved." }
```

### 🤖 Monitored Service (API key)

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/integrations/alerts` | Open an incident from an external system |
| GET / POST | `/heartbeat/:token` | Cron job check-in |

`POST /api/integrations/alerts` with header `x-api-key: po_demo_payflow_key_change_me`

```json
{ "title": "Checkout error rate above 5%", "component": "Checkout", "externalRef": "grafana-alert-123" }
```

Response `201`:

```json
{
  "success": true,
  "message": "Alert received and incident opened",
  "data": { "incident": "INC-1019", "severity": "SEV2", "deduplicated": false }
}
```

**Errors** look like `{ "success": false, "message": "..." }` with status `400` validation, `401` not logged in, `403` role not allowed, `404` not found, `409` conflict, `423` account locked, `429` rate limited.

The full Postman collection is in `postman/PulseOps.postman_collection.json`.

---

## ☁️ Deployment (Render + MongoDB Atlas)

The repo includes a `render.yaml` blueprint. In production one Render web service runs everything: the API, the built React app, Socket.IO and the two demo apps (`START_DEMO_SERVICES=true`).

1. Create a free MongoDB Atlas cluster, allow access from anywhere (`0.0.0.0/0`) and copy the connection string.
2. On Render choose **New → Blueprint**, pick this repository, and paste the connection string as `MONGO_URI`.
3. Render runs `npm install && npm run build`, then `npm run start:prod`. Demo data loads automatically the first time.

The free Render plan sleeps after 15 minutes without visits, so the first visit can take about 30 seconds.

