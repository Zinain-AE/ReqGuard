# Deploying ReqGuard

Frontend on **Vercel**, backend on **Render** (free plan, one worker), database on **Supabase**.
How the background tasks behave once deployed (auto-sync, voice notes, the single-worker rule) is in
[deployment.md](deployment.md).

```
Browser ──> Vercel (Next.js, /api/backend/* proxy) ──> Render (FastAPI) ──> Supabase (PostgreSQL + pgvector)
                                                            ^
                     Google OAuth callback, GitHub Actions ─┘   (they call the backend directly)
```

The browser only talks to Vercel. The Next.js server forwards API calls to Render with the login token from an
httpOnly cookie, so tokens and secrets never reach the browser.

Placeholders used below:
- `<render-service>`: the Render service name, e.g. `reqguard-api` → `https://reqguard-api.onrender.com`
- `<vercel-project>`: the Vercel project name → `https://<vercel-project>.vercel.app`

---

## 1. Supabase (database)

The project already exists and is at the latest migration. Nothing is created by hand.

1. Supabase → your project → **Connect** → **Session pooler**. Copy the URI and change its start to
   `postgresql+psycopg://`:
   `postgresql+psycopg://postgres.<project-ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`
   URL-encode special characters in the password (`@` → `%40`, `#` → `%23`). This is `DATABASE_URL` on Render.
2. Use the **session** pooler (port 5432), not the transaction pooler (port 6543).
3. Connections: the free pooler allows 15. The backend keeps up to `DB_POOL_SIZE` + `DB_MAX_OVERFLOW` = 10 + 5.
   A local backend pointed at the same database uses the same pool, which is one more reason to keep it off (see
   section 6).
4. Migrations run automatically on Render at every start (`alembic upgrade head`). Every table gets Row Level
   Security in its migration, so Supabase's public API cannot read them.
5. The `vector` extension is already on (Database → Extensions → `vector`). Check it if you ever use a new
   Supabase project.
6. A free Supabase project **pauses after a week without use**. If `/health` fails with a database error, open
   the Supabase dashboard and press **Restore project**.

## 2. Render (backend)

The repository has a Blueprint, [render.yaml](../render.yaml), with one web service:

| Setting | Value |
|---|---|
| Runtime / plan / region | Python, Free, Singapore (same region as Supabase) |
| Root directory | `backend` |
| Build | `pip install -r requirements.txt` |
| Start | `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1` |
| Health check | `/health` (also checks the database) |
| Fixed env | `PYTHON_VERSION=3.11.9`, `SIMILARITY_ENABLED=false`, `AUTO_SYNC_ENABLED=true`, `TRANSCRIPTION_WORKER_ENABLED=true`, `KEEP_AUDIO=false` |

Steps:

1. Render dashboard → **New** → **Blueprint** → connect the GitHub repository → pick the branch to deploy.
2. Render lists every variable marked `sync: false`. Fill them in (checklist in section 4). For
   `CORS_ORIGINS` and `FRONTEND_URL`, put `http://localhost:3000` for now; you change them after step 3.
3. **Apply**. The first build takes several minutes (it installs PyTorch CPU, which is never loaded with
   similarity off).
4. Open `https://<render-service>.onrender.com/health`. Expected:
   `{"status":"ok","database":"ok","db_engine":"postgresql"}`.

Notes:
- **One worker, one instance.** The auto-sync scheduler and the transcription worker run inside the API process.
  Do not raise the worker count or add instances.
- **Similarity checks are off** (`SIMILARITY_ENABLED=false`): the embedding and NLI models need about
  1–1.2 GB of RAM and the free plan has 512 MB. Rule-based validation still runs. The duplicate, conflict and
  change-request pair checks show "Similarity checks unavailable". Trace links: only explicit links are found
  (requirement IDs written in code, tests or commits); there are no similarity-based suggestions.
- **Sleep:** a free service sleeps after about 15 minutes without requests and takes about a minute to wake. A
  sleeping backend does not auto-sync (Telegram keeps updates for about 24 hours only).
- **Email:** Render's free plan blocks outbound SMTP on ports 25, 465 and 587, so Gmail SMTP does not work
  there. Two options:
  - leave `SMTP_HOST` empty: sign-up codes and reset links are printed in the Render **Logs**, read them there; or
  - use a mail provider that also listens on port **2525** (e.g. Brevo, Mailgun, SendGrid) with `SMTP_PORT=2525`.
    That port is not on Render's blocked list. Send one test sign-up before relying on it.
- Redeploy after changing a variable (Render does it for you when you save).

## 3. Vercel (frontend)

1. Vercel → **Add New** → **Project** → import the repository.
2. **Root Directory:** `frontend`. Framework preset: **Next.js** (build `npm run build`, output default).
3. **Environment Variables** (Production and Preview): see section 4.
4. **Deploy**. [frontend/vercel.json](../frontend/vercel.json) runs the server functions in `sin1` (Singapore), next
   to Render and Supabase.
5. Back on Render, set `CORS_ORIGINS` and `FRONTEND_URL` to `https://<vercel-project>.vercel.app` (no trailing
   slash) and save.

Notes:
- `NEXT_PUBLIC_API_URL` is fixed when the app is built. After changing it, **redeploy** on Vercel.
- `PROXY_SHARED_SECRET` must be exactly the same value on Vercel and Render. Without it, every user shares the
  backend's login rate limit.
- API calls can run up to 300 s (`maxDuration` in `app/api/backend/[...path]/route.ts`). Long extractions fit.
- **Uploads over 4.5 MB fail on Vercel** (its request body limit): large voice notes and ZIP exports. Use smaller
  files for the demo. Synced messages are not affected.

## 4. Environment variables checklist

Names only. Values come from `backend/.env` / `frontend/.env.local` or are generated fresh; never commit them.

### Render (backend)

Set in `render.yaml` (no action):
- [ ] `PYTHON_VERSION`
- [ ] `SIMILARITY_ENABLED`
- [ ] `AUTO_SYNC_ENABLED`
- [ ] `TRANSCRIPTION_WORKER_ENABLED`
- [ ] `KEEP_AUDIO`

Entered in the Render dashboard:
- [ ] `DATABASE_URL`
- [ ] `JWT_SECRET`
- [ ] `PROXY_SHARED_SECRET`
- [ ] `TOKEN_ENCRYPTION_KEY`
- [ ] `CORS_ORIGINS`
- [ ] `FRONTEND_URL`
- [ ] `GROQ_API_KEY`
- [ ] `LLM_MODEL`
- [ ] `LLM_API_KEY`
- [ ] `LLM_FALLBACK_MODEL` (optional)
- [ ] `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`
- [ ] `SLACK_BOT_TOKEN`
- [ ] `TELEGRAM_BOT_TOKEN`
- [ ] `DISCORD_BOT_TOKEN`
- [ ] `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`
- [ ] `GITHUB_TOKEN`
- [ ] `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` (see the email note in section 2)

Optional, defaults are fine (add only to change them): `LLM_CHAIN`, `GROQ_MODEL`, `LLM_TIMEOUT_SECONDS`,
`LLM_EXTRACTION_THINKING`, `DB_POOL_SIZE`, `DB_MAX_OVERFLOW`, `JWT_EXPIRE_MINUTES`, `AUTH_RATE_LIMIT_PER_MINUTE`,
`WHISPER_MODEL`, `WHISPER_FALLBACK_MODEL`, `GROQ_AUDIO_RPM`, `VOICE_ALLOWED_LANGUAGES`, `GITHUB_MAX_COMMITS`,
`GITHUB_MAX_REPO_MB`, `TRACE_SIMILARITY`, `CHANGE_REQUEST_SIMILARITY`, `SIMILARITY_TOP_K`.

Keep the same `JWT_SECRET` and `TOKEN_ENCRYPTION_KEY` as the local `backend/.env` if the database already has
data: a new `TOKEN_ENCRYPTION_KEY` makes stored Gmail tokens unreadable (reconnect Gmail), and a new `JWT_SECRET`
closes open clarification links and logs everyone out.

### Vercel (frontend)

- [ ] `NEXT_PUBLIC_API_URL` = `https://<render-service>.onrender.com`
- [ ] `PROXY_SHARED_SECRET` (same value as on Render; never with a `NEXT_PUBLIC_` prefix)

### Supabase

Nothing to set. It provides `DATABASE_URL` (section 1).

### GitHub Actions in the analysed repository (optional, PR comments)

See [examples/reqguard-pr.yml](examples/reqguard-pr.yml):
- [ ] secret `REQGUARD_KEY` (from the Reports page, "Make a key")
- [ ] variable `REQGUARD_API_URL` = `https://<render-service>.onrender.com`

## 5. Integrations

### Gmail (Google Cloud OAuth)

Google Cloud Console → **APIs & Services** → **Credentials** → your OAuth 2.0 client → **Authorized redirect
URIs** → add:

```
https://<render-service>.onrender.com/oauth/gmail/callback
```

Keep `http://localhost:8000/oauth/gmail/callback` too, for local work. On Render set `GOOGLE_REDIRECT_URI` to the
exact same `https://...onrender.com/oauth/gmail/callback` value. Google redirects to the backend, which then sends
the browser to `FRONTEND_URL/sources`.

While the OAuth consent screen is in **Testing** mode, only the listed **test users** can connect, and Google
expires refresh tokens after 7 days. The Sources card then shows "Reconnect Google account".

### Telegram

The deployed backend reads the bot by **polling** (`getUpdates`), with auto-sync every 5 minutes by default.
No webhook is used.
- Polling does not work while a webhook is set. Check it once in a browser:
  `https://api.telegram.org/bot<token>/getWebhookInfo` → `"url"` must be empty. If it is not, open
  `https://api.telegram.org/bot<token>/deleteWebhook`. Do not paste the token anywhere else.
- **Only one backend may read the bot.** Reading an update confirms (deletes) it, so a second backend (your local
  one) would take messages away from the deployed one, or the other way round. See section 6.

### GitHub pull-request comments

The comment's "Open the report" link is built from `FRONTEND_URL`, so it points to the Vercel app once
`FRONTEND_URL` is set. The CI workflow calls the backend at `REQGUARD_API_URL`. A sleeping Render backend takes
about a minute to answer the first call; the example workflow waits up to 300 s.

## 6. Before a demo

1. **Stop the local backend** (or set `AUTO_SYNC_ENABLED=false` in the local `backend/.env` and don't press Sync
   locally), so the Telegram bot is read only by Render. It also frees database connections.
2. Check that Supabase is not paused (dashboard opens normally).
3. **Wake the backend** 2–3 minutes before: open `https://<render-service>.onrender.com/health` and wait for
   `"status":"ok"`.
4. Open `https://<vercel-project>.vercel.app`, log in, and open the demo project.
5. On Sources, press **Sync** on Telegram (and the other sources) once, so the latest messages are in.
6. Keep demo uploads under 4.5 MB.
7. Keep a tab with the app open during the demo. Requests keep the backend awake.
