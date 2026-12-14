# Deployment

The app has two deployable pieces:

| Piece | Folder | Runtime | Production host |
| --- | --- | --- | --- |
| Web app + Express API | `todo-react/` | Node.js (Vite build + Vercel Function) | Vercel |
| ML inference service | `todo-react/ml-service/` | Python 3.14 (FastAPI) | Vercel (separate project) |
| Database | — | Postgres | Neon (free tier) |

The browser and the API share one origin (`https://<app>.vercel.app`), so the
session cookie works without CORS. The Express server talks to the ML service
server-side, so `ML_API_KEY` never reaches the browser.

Locally, when `DATABASE_URL` is empty, data still lives in `server/data/*.json`.
In production, set `DATABASE_URL` and the API stores the same documents in a
Postgres table (`app_store`). No feature or API route changes between the two
modes.

### Current production URLs

| Piece | URL |
| --- | --- |
| Web app + API | <https://todo-react-ruddy-nine.vercel.app> |
| ML inference service | <https://todo-ml.vercel.app> |

Neon project `billowing-pond-16320028`, branch `production`. The app project has
`DATABASE_URL`, `ML_API_BASE_URL` and `ML_API_KEY` set for Production and
Preview; the ML project has `ML_API_KEY`.

---

## Option A — Vercel + Neon (recommended, free)

This gives a permanent `https://<project>.vercel.app` URL. No Git repository is
required; the Vercel CLI uploads the folder directly.

### What you need

1. A free [Vercel](https://vercel.com/signup) account and a personal token from
   <https://vercel.com/account/tokens> (scope: your personal account).
2. A free [Neon](https://neon.tech) account and a **pooled** connection string.

Keep the token and connection string private. Do not paste them into source
files or commit them.

### 1. Create the Neon database

1. In Neon, create a project (any region close to your users).
2. Open **Connect** and copy the **Pooled connection** string. It looks like:

   ```text
   postgresql://user:password@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require
   ```

   Use the `-pooler` host. The API uses transaction-scoped advisory locks, which
   are safe through Neon's PgBouncer.

3. Nothing else is needed. On the first request the API creates:

   ```sql
   CREATE TABLE IF NOT EXISTS app_store (
     name text PRIMARY KEY,
     data jsonb NOT NULL,
     updated_at timestamptz NOT NULL DEFAULT now()
   );
   ```

   It then seeds `todos`, `users`, `sessions` and `teams` from
   `server/data/*.json`, so the accounts and tasks on this machine are carried
   over. Seeding only happens when a row is missing; redeploys never overwrite
   live data.

### 2. Deploy the ML service (separate Vercel project)

The ML service must be its own project: deploying Express and FastAPI together
would make the Python preset capture every route.

```powershell
cd ml-service

# First deploy (creates the project and prints the URL)
npx vercel@latest --prod --yes

# Add the API key, then redeploy so the function picks it up
"<long-random-key>" | npx vercel env add ML_API_KEY production
npx vercel@latest --prod --yes
```

Notes:

- `.python-version` pins Python 3.14. `requirements.txt` is installed by Vercel.
- `vercel.json` bundles `models/**` and excludes the training CSV and helper
  scripts. The joblib artifacts are ~8.4 MB, well under the bundle limit.
- `maxDuration` is 60 seconds. The first request after a cold start may take a
  few seconds while joblib loads the models.
- Copy the deployment URL from the output, for example
  `https://todo-ml-xxxx.vercel.app`.

Verify it before wiring the app:

```powershell
curl.exe -s https://<ml-project>.vercel.app/health
# expect 200 with "models_loaded": true
```

### 3. Deploy the web app

From the repository root (`todo-react/`):

```powershell
# First deploy (creates the project)
npx vercel@latest --prod --yes

# Production environment variables
"postgresql://...-pooler...neon.tech/neondb?sslmode=require" | npx vercel env add DATABASE_URL production
"https://<ml-project>.vercel.app" | npx vercel env add ML_API_BASE_URL production
"<the same long-random-key>" | npx vercel env add ML_API_KEY production

# Redeploy with the variables applied
npx vercel@latest --prod --yes
```

What Vercel builds:

- `npm run build` → static frontend in `dist/`.
- `api/index.js` → Express app as a Vercel Function.
- `vercel.json` rewrites `/api/*` to the function and every other path to
  `index.html` (client-side routing).
- `.vercelignore` excludes `node_modules`, `.env` and the local build output.

### 4. Verify end to end

```powershell
# Storage should report "postgres"
curl.exe -s https://<app-project>.vercel.app/api/health

# Real ML health through the Express proxy (requires a signed-in cookie)
# The simplest check is the UI: sign in, open a task, confirm the forecast card.
```

Then:

1. Sign in with an existing account from `server/data/users.json`.
2. Confirm the existing tasks appear.
3. Create, edit, complete and delete a task.
4. Confirm the ML forecast shows a probability, effort range and deadline.
5. Redeploy the app and confirm the data is still there.

### 5. Redeploy later

```powershell
# App
npx vercel@latest --prod --yes

# ML service
cd ml-service
npx vercel@latest --prod --yes
```

Changing an environment variable requires a redeploy for the running function to
see it.

### Free-tier behaviour

- **Neon** free projects scale to zero after a few minutes of inactivity. The
  first query wakes them (usually under a second).
- **Vercel Hobby** functions have a 60-second maximum duration and may cold-start.
- **ML service** cold starts reload the joblib models; the app retries once and
  shows “ML forecast unavailable” instead of inventing numbers.
- The API is stateless. Any number of function instances can serve requests;
  Postgres is the only shared state.

---

## Option B — Local Cloudflare Quick Tunnel (testing only)

This exposes the FastAPI service running on this machine. It is useful for a
demo, but it is **not** proper hosting: the URL changes on every restart and the
PC must stay on.

```powershell
# Terminal 1 — ML service
cd ml-service
$env:ML_API_KEY = Get-Content "$env:TEMP\ml-api-key.txt" -Raw
python -m uvicorn app:app --host 127.0.0.1 --port 8000

# Terminal 2 — tunnel
& "$env:TEMP\cloudflared.exe" tunnel --url http://127.0.0.1:8000 --no-autoupdate
```

Copy the printed `https://<random-words>.trycloudflare.com` URL into `.env`:

```bash
ML_API_BASE_URL=https://<random-words>.trycloudflare.com
ML_API_KEY=<value from %TEMP%\ml-api-key.txt>
```

Restart Express after changing `.env`. Quick Tunnel URLs are public, so the
service requires `X-API-Key`; requests without it get `401`.

---

## Option C — Render (ML service only)

`render.yaml` at the repository root builds `ml-service/Dockerfile` on Render's
free plan. This needs a free Render account and the project in a Git repository.

1. Push the project to GitHub (`.env` is ignored).
2. In Render, choose **New > Blueprint** and select the repository.
3. Set `ML_API_KEY` when prompted.
4. Wait for the build and copy the service URL.
5. Set `ML_API_BASE_URL` and `ML_API_KEY` in the Vercel app project (or `.env`
   for local development) and redeploy.

Free Render web services spin down after 15 minutes without traffic; the next
request cold-starts the container (often ~50 seconds). The API already uses a
60-second timeout and one retry.

---

## Option D — Hugging Face Spaces (ML service only)

The service is packaged for a Docker Space (port 7860).

1. Create a free account at <https://huggingface.co/join>.
2. Create a **Write** token at <https://huggingface.co/settings/tokens>.
3. Set `$env:HF_TOKEN` or save the token to `ml-service/.hf_token`, then run:

   ```powershell
   python ml-service/deploy_hf.py --repo-id <username>/task-ml-predictor --api-key "<long-random-string>"
   ```

4. Set `ML_API_BASE_URL=https://<username>-task-ml-predictor.hf.space` and the
   same `ML_API_KEY` in the Vercel app project, then redeploy.

Free CPU Spaces sleep after inactivity; cold starts can take tens of seconds.

---

## Verify any ML deployment

```powershell
# Liveness + model version (expect 200 and "models_loaded": true)
curl.exe -s https://<ml-host>/health

# Real metrics from the holdout set
curl.exe -s -H "X-API-Key: <key>" https://<ml-host>/model-performance

# A real prediction
curl.exe -s -H "Content-Type: application/json" -H "X-API-Key: <key>" `
  -d '{"task_name":"Test task","priority":"high","category":"Software Engineering","created_date":"2026-11-10","due_date":"2026-11-20"}' `
  https://<ml-host>/predict-delay
```

Then open the site, start typing a task, and confirm the forecast card shows a
real delay probability, estimated effort, 80% range, and recommended deadline.
Create the task and confirm the risk badge appears. Stop the ML service and
confirm the UI switches to “ML forecast unavailable” with no numbers.

---

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `/api/health` reports `"storage":"file"` in production | `DATABASE_URL` is missing on the Vercel project. Add it and redeploy. |
| `relation "app_store" does not exist` | The first request creates it. If the DB user cannot create tables, run the `CREATE TABLE` statement from step 1 manually. |
| `password authentication failed` / `ENOTFOUND` | Use the **pooled** Neon string and keep `?sslmode=require`. Check for quotes or a trailing space in the Vercel env value. |
| Data disappears after a redeploy | The API is still in file mode. Confirm `DATABASE_URL` is set in the **Production** environment and redeploy. |
| `configured: false` from `/api/ml/health` | `ML_API_BASE_URL` is empty on the Vercel project. Add it and redeploy. |
| `502 Bad Gateway` from a tunnel URL | The tunnel is up but the origin is down/restarting. Confirm `http://127.0.0.1:8000/health` returns 200, then retry. |
| `401 Invalid or missing API key` | `ML_API_KEY` differs between the app and the ML project. Set the same value on both. |
| Site says “ML service is unreachable” | Wrong URL, cold start, or the ML deployment failed. Check `/health` directly. |
| Vercel build fails on `pip install` | Check the ML project build log. `requirements.txt` pins versions that need Python 3.14; `.python-version` must be present. |
| Vercel function size limit | `ml-service/vercel.json` excludes the training CSV. Keep `models/` small and avoid adding large dependencies. |
