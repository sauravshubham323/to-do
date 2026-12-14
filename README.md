# My To-Do — React + Vite + Express

A to-do app with a React (TypeScript) frontend, Vite dev server, and a small
Express API. Accounts, sessions, tasks and teams are stored as JSON files
locally, or in Postgres (Neon) when `DATABASE_URL` is set. Every account signs in
with an email and password and only sees its own tasks.

## Live deployment

| Piece | URL |
| --- | --- |
| Web app + API | <https://todo-react-ruddy-nine.vercel.app> |
| ML inference service | <https://todo-ml.vercel.app> |
| Database | Neon Postgres project `billowing-pond-16320028` (table `app_store`) |

Both run as Vercel production deployments. See [DEPLOYMENT.md](DEPLOYMENT.md)
for how they are wired together and how to redeploy.

## Product views

The sidebar is a set of saved views over the same task list, so nothing is
duplicated or stored twice:

| View | What it shows |
| --- | --- |
| **Dashboard** | Greeting, completion ring, streak, weekly chart, priority mix, upcoming deadlines, recent activity, at-risk tasks and focus areas |
| **My Tasks** | Every task with search, filters, sorting and quick add |
| **Today** | Open tasks due today, plus anything overdue |
| **Upcoming** | Open tasks with a deadline after today |
| **Completed** | Everything already finished |
| **Important** | Starred tasks (`starred` is persisted by the API) |
| **Board** | Kanban columns (To do / In progress / Done) with drag-and-drop and arrow buttons |
| **Calendar** | Month grid with task chips; click a day to create a task on that date |
| **Focus** | One task at a time with a real countdown timer, queue and complete action |
| **Settings** | Theme, reduce motion, new-task defaults, focus length, week start, export, clear completed and account |

Keyboard shortcuts: `⌘/Ctrl + K` search, `N` new task, `?` shortcut sheet,
`⌘/Ctrl + J` theme, `Esc` close/leave focus, and `G` then `D/T/B/C/F/S` to jump
to Dashboard, Tasks, Board, Calendar, Focus or Settings. Shortcuts are ignored
while typing.

## Install as an app (PWA)

The web app ships a web app manifest, maskable icons, an offline shell and a
service worker, so it installs from the browser with no store:

| File | Purpose |
| --- | --- |
| `public/manifest.webmanifest` | Name, colors, standalone display, 192/512/maskable icons |
| `public/sw.js` | Network-first navigation with `/offline.html` fallback; runtime cache for hashed `/assets` and `/icons`; **never** caches `/api/*` |
| `public/offline.html` | Branded offline screen with a retry button |
| `public/icons/*` | Generated PNG icons (`node scripts/make-icons.mjs`, needs `sharp`) |
| `src/install.ts` | Captures `beforeinstallprompt`, detects installed/standalone and platform |
| `src/components/InstallCard.tsx` | Settings → App: install button, or per-platform instructions |

Settings → **App** offers "Install app" on Android/desktop Chrome and shows
Safari/Chrome instructions when the browser cannot prompt. The service worker
registers only in production builds and keeps private API responses out of the
cache; a deploy is picked up on the next navigation because navigations are
network-first.

Android packaging (Trusted Web Activity for a Play Store `.aab`) builds on this
manifest — see [ANDROID.md](ANDROID.md).

Preferences (theme, defaults, focus length, week start, reduced motion) are
stored in `localStorage` under `mytodo.settings` and `mytodo.theme`; tasks stay
on the server.

## Requirements

- Node.js 20+ (Node 22 LTS recommended)

## Install

```bash
npm install
```

## Develop

```bash
npm run dev
```

This starts both processes:

- Frontend (Vite): http://localhost:5173
- API (Express): http://127.0.0.1:3001

Vite proxies `/api` requests to the Express server, so the browser only talks
to port 5173 during development.

The API restarts automatically when `server/index.js` changes. The watcher is
scoped to that one file on purpose: watching the whole folder made it restart
on every write to `todos.json`.

## Build & run production

```bash
npm run build
npm start
```

Then open http://127.0.0.1:3001 — Express serves the built frontend and the API
from the same origin.

## Data

### Local development

Without `DATABASE_URL`, everything lives in `server/data/` as JSON. The files are
created automatically on first run and are ignored by git.

| File            | Contents                                                        |
| --------------- | --------------------------------------------------------------- |
| `todos.json`    | Tasks, each tagged with the owning account's `userId`            |
| `users.json`    | Accounts: email plus a salted scrypt password hash               |
| `sessions.json` | Active sign-ins, stored as SHA-256 hashes of session tokens      |
| `teams.json`    | Teams, members and pending email invitations                     |

### Production (Vercel + Neon)

Set `DATABASE_URL` to a Postgres connection string and the same four documents
are stored as JSONB rows in `app_store`:

```sql
CREATE TABLE app_store (
  name text PRIMARY KEY,
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

The table is created automatically. On first run each document is seeded from
the matching `server/data/*.json` file if the row is missing; existing rows are
never overwritten. Reads are always fresh, and every write re-reads the document
inside a transaction with a Postgres advisory lock, so concurrent serverless
invocations cannot lose each other's changes. See
[`server/store.js`](./server/store.js).

`GET /api/health` reports which storage mode is active (`file` or `postgres`).

## Authentication

Accounts use an email and password, and every task belongs to the account that
created it.

- Passwords are hashed with `scrypt` (16-byte random salt, 64-byte key). The
  plain password is never written to disk.
- Signing in creates a random 32-byte session token and sets it in an
  `httpOnly`, `SameSite=Lax` cookie named `todo_session`. Only a SHA-256 hash of
  the token is saved in `sessions.json`.
- Sessions last 30 days, survive server restarts, and are removed on sign-out.
  When a session expires the API returns `401` and the UI returns to the sign-in
  screen.
- Passwords must be 8–200 characters. Emails are trimmed, lowercased and
  validated; registering a duplicate email returns `409`.
- Every `/api/todos` route requires a valid session and only reads or changes
  tasks owned by that account. Another account's task returns `404`.
- Tasks created before the first account existed have an empty `userId` and are
  adopted by the first account that registers.

| Method | Path                  | Body / notes                                          |
| ------ | --------------------- | ----------------------------------------------------- |
| POST   | `/api/auth/register`  | `{ "email": "...", "password": "..." }`, starts a session |
| POST   | `/api/auth/login`     | `{ "email": "...", "password": "..." }`, starts a session |
| POST   | `/api/auth/logout`    | Ends the current session                              |
| GET    | `/api/auth/me`        | Returns the signed-in user                            |

## API

All `/api/todos` routes require a signed-in user (see above) and operate only on
that user's tasks.

| Method | Path                    | Body / notes                                              |
| ------ | ----------------------- | --------------------------------------------------------- |
| GET    | `/api/todos`            | Returns the signed-in user's tasks                         |
| POST   | `/api/todos`            | `{ "text": "...", "dueDate": "YYYY-MM-DD", "dueTime": "HH:MM", "priority": "low\|normal\|high", "category": "Software Engineering", "starred": true }` |
| PATCH  | `/api/todos/:id`        | Any of `text`, `done`, `dueDate`, `dueTime`, `priority`, `category`, `subtasks`, `notes`, `progress`, `starred` |
| DELETE | `/api/todos/:id`        | Deletes one task                                           |
| DELETE | `/api/todos/completed`  | Deletes all of the user's completed tasks, returns `{ "removed": n }` |

`dueTime` is optional and only kept when it matches `HH:MM` (24-hour). Invalid
times and out-of-range `progress` values are dropped/clamped by the server.

### Task shape

```json
{
  "id": "uuid",
  "userId": "uuid",
  "text": "Ship the landing page",
  "done": false,
  "priority": "high",
  "category": "Software Engineering",
  "dueDate": "2026-11-10",
  "dueTime": "18:00",
  "starred": false,
  "createdAt": 1794258368665,
  "completedAt": null,
  "subtasks": [{ "id": "uuid", "text": "Draft the hero", "done": true }],
  "notes": [
    { "id": "uuid", "text": "Hero done", "createdAt": 1794258591431, "progress": 33 }
  ],
  "progress": null
}
```

- `subtasks` are the task's parts; ticking them derives a percentage.
- `progress` is `null` (derive from parts) or a manual `0`–`100` override.
- Each note stores the effective percentage at the moment it was written.
- `userId` is the owning account and is always assigned by the server.

## Progress and deadlines

- The add form takes a deadline (date plus optional time) and a priority.
- Expand a task with the chevron to edit its deadline, break it into parts,
  override the percentage with the slider, and add timestamped progress notes.
- Deadlines with no time are due at the end of that day; past-due open tasks
  show a red warning badge.

## Filters

The toolbar has four filters, each with a live count:

- **All** — every task.
- **Pending** — tasks not yet completed.
- **Overdue** — open tasks whose deadline has passed, oldest deadline first.
  The count turns red when something is overdue, and the footer shows
  `n overdue`.
- **Done** — completed tasks. They stay fully inspectable: expand one to see its
  deadline, parts, calculated/manual progress, notes and completion time — and
  you can still edit any of it.

## Project structure

```
todo-react/
├── api/
│   └── index.js          # Vercel entrypoint that exports the Express app
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vercel.json           # Vite build, /api function, SPA rewrites, SW/manifest headers
├── .env.example          # database + ML service configuration template
├── DEPLOYMENT.md         # Vercel + Neon, tunnel, Render and HF guides
├── ANDROID.md            # PWA install + Trusted Web Activity packaging
├── render.yaml           # Render Blueprint for the ML service
├── scripts/
│   └── make-icons.mjs    # regenerates public/icons from the brand mark (sharp)
├── public/
│   ├── manifest.webmanifest
│   ├── sw.js             # offline shell service worker (never caches /api)
│   ├── offline.html
│   ├── favicon.svg
│   └── icons/            # 192, 512, maskable 512, apple-touch 180
├── ml-service/           # FastAPI + scikit-learn inference service
│   ├── app.py            # REST endpoints, validation, explanations
│   ├── features.py       # shared creation-time feature engineering
│   ├── train.py          # training, chronological validation, artifacts
│   ├── deploy_hf.py      # Hugging Face Space deploy helper
│   ├── requirements.txt
│   ├── Dockerfile        # Docker image (port 7860)
│   ├── README.md         # Space card + deployment notes
│   ├── data/tasks.csv    # historical export used for training
│   └── models/           # joblib artifacts + metadata.json
├── server/
│   ├── index.js          # Express API, auth sessions + ML proxy
│   ├── store.js          # JSON-file and Postgres storage backends
│   └── data/             # generated, git-ignored
│       ├── todos.json
│       ├── users.json
│       ├── sessions.json
│       └── teams.json
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── api.ts
    ├── constants.ts
    ├── date.ts
    ├── install.ts
    ├── progress.ts
    ├── settings.ts
    ├── stats.ts
    ├── theme.ts
    ├── types.ts
    ├── styles.css
    └── components/
        ├── AddTodoForm.tsx
        ├── AuthScreen.tsx
        ├── BoardView.tsx
        ├── CalendarView.tsx
        ├── Charts.tsx
        ├── ConfirmDialog.tsx
        ├── Dashboard.tsx
        ├── FilterBar.tsx
        ├── FocusView.tsx
        ├── InstallCard.tsx
        ├── PredictionPanel.tsx
        ├── SettingsView.tsx
        ├── ShortcutsDialog.tsx
        ├── Sidebar.tsx
        ├── TaskDetails.tsx
        ├── TaskModal.tsx
        ├── TeamPanel.tsx
        ├── TodoItem.tsx
        └── Topbar.tsx
```

## Machine learning predictions

The app ships with a real, custom-trained ML service. It is not an LLM and it
does not invent estimates: every number comes from scikit-learn models loaded
from joblib artifacts.

### Models

Both models train on the historical task export (`ml-service/data/tasks.csv`,
5,000 tasks) using only information known at task creation time. Outcome
columns such as `Deadline`, `Date Shifted`, `Date Completed`,
`completion_difference_days`, `actual_duration_days` and `is_delayed` are
excluded to prevent leakage.

| Model | Target | Algorithm | Holdout metrics |
| --- | --- | --- | --- |
| A — delay classifier | `is_delayed` | Random Forest | ROC-AUC 0.9416, F1 0.7895, accuracy 0.8526 |
| B — duration regressor | `actual_duration_days` | Gradient Boosting | MAE 1.70 days, RMSE 2.29, R² 0.8979 |

Validation is chronological: the last 20% of tasks by creation date
(1,038 tasks created on/after 2025-10-18) are held out. Four classifiers and
four regressors were compared; see `ml-service/models/metadata.json` for every
candidate's metrics. The duration interval is a conformalized 10th/90th
quantile regression with 78.4% empirical coverage for the nominal 80% range.

### How the website uses it

- Typing a task (3+ characters) asks the service for a delay probability,
  estimated effort, an 80% range, and a recommended deadline.
- The add form and each expanded task show the forecast. Accepting the
  recommendation sets the deadline; the forecast is frozen for that accepted
  deadline and refreshes when any other task field changes.
- Unfinished tasks are batch-scored to show a risk badge (`low`, `moderate`,
  `high`, `critical`) in the task list.
- If the service is asleep, unreachable, or misconfigured, the UI shows an
  explicit "ML forecast unavailable" state and hides all numbers. It never
  falls back to a fake prediction.

### ML service endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness, model version, load status |
| GET | `/model-performance` | Real holdout metrics and training metadata |
| POST | `/predict-delay` | Delay probability, risk level, explanation, factors |
| POST | `/predict-duration` | Estimated days plus an 80% uncertainty range |
| POST | `/recommend-deadline` | Recommended deadline, buffer, reason |
| POST | `/predict-task` | All three predictions in one call |
| POST | `/predict-existing-tasks` | Batch predictions for unfinished tasks |
| GET | `/docs` | Interactive OpenAPI docs |

The Express server proxies these behind `/api/ml/*`, so the browser never talks
to the ML host directly and any API key stays server-side.

### Configuration

Copy `.env.example` to `.env` and set:

```bash
ML_API_BASE_URL=http://127.0.0.1:8000   # or the public host / tunnel URL
ML_API_KEY=                             # required when the service sets one
ML_TIMEOUT_MS=60000                     # free hosts can cold-start slowly
ML_RETRY_DELAY_MS=800                   # delay before the single retry
```

`ML_API_KEY` is only read by the Express server and sent as `X-API-Key`; it is
never exposed to the frontend. The backend validates input, applies a timeout,
retries once on timeouts/5xx, and returns a `503` with a machine-readable code
when the service is unavailable.

### Run locally

```bash
# terminal 1 — ML service
cd ml-service
pip install -r requirements.txt
python train.py
uvicorn app:app --host 127.0.0.1 --port 8000

# terminal 2 — web app
npm run dev
```

### Deploy the whole app

[`DEPLOYMENT.md`](./DEPLOYMENT.md) has the full step-by-step guide. The
recommended free setup is:

- **Web app + API** — Vercel, with `api/index.js` exported as a function.
- **Database** — Neon Postgres (pooled connection string in `DATABASE_URL`).
- **ML service** — a second Vercel project (`ml-service/`), or Render / Hugging
  Face Spaces / a Cloudflare Quick Tunnel.

The ML service can also run from this machine through a Cloudflare Quick Tunnel
for a demo, but that URL is ephemeral and the PC must stay on.

For any host, set `ML_API_BASE_URL` (and `ML_API_KEY` if configured) on the app
project (or in `.env` locally) and redeploy/restart. The key is never sent to the
browser.

**Free-tier limits:** free hosts sleep after inactivity, cold starts can take
tens of seconds, and there is no uptime or throughput SLA. The backend retries
once and the UI degrades gracefully instead of showing estimates. The service is
stateless and reloads the joblib artifacts on wake.

