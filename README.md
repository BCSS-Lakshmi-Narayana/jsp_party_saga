# JSP Political Watch

Social-media and news intelligence for the **Jana Sena Party** and its president
**Pawan Kalyan**, Deputy Chief Minister of Andhra Pradesh. It tracks posts, mentions,
sentiment, alerts and grievances across X, YouTube, Facebook, Instagram and the
Andhra Pradesh press.

Sentiment is relative to the client. Jana Sena is "ours"; its NDA coalition
partners (TDP, BJP) are allies; the YSRCP, the Congress and the Left are the
opposition. An attack on the YSRCP reads as **pro client**, and an attack on Pawan
Kalyan or Jana Sena as **anti client**.

The codebase is a clone of Karnataka Political Watch. Everything state-specific
lives in the data and config files listed below.

## Layout

| Folder | What it is |
|---|---|
| `frontend/` | React (CRA + craco) SPA. Branding is in `src/config/partyMedia.js`, party colours in `src/config/partyColors.js`, and the roster in `src/data/stateMLAs.js` / `stateMPs.js` (generated). |
| `backend/` | Node/Express API and background jobs. Deployment facts are in `src/config/deployment.js`, the political roster in `src/config/politicalData.js` → `politicalEntities.js`, and the state datasets in `src/data/state_*.json`. |
| `Blura-Engine/` | Python RSS engine for Andhra Pradesh news. It writes into the same MongoDB. Config is in `political_config.py`. |

## Setup

1. **MongoDB.** Use the dedicated database `jsp_saga` and its own user
   `jsp_saga_app`, scoped to that database only. Never point this app at
   another deployment's database.
2. **`backend/.env`.** The backend runs on port 8006 and the frontend on 3006,
   so this copy runs alongside the other deployments. At a minimum, check
   these keys:

   | Key | Notes |
   |---|---|
   | `MONGODB_URI`, `DB_NAME="jsp_saga"` | |
   | `JWT_SECRET` | Long random string, different from every other deployment's. |
   | `BLUGATE_API_KEY`, `BLUGATE_CLIENT_CODE` | All platform calls go through BluGate under client code `JSP_SAGA`. Keep `BLUGATE_FALLBACK_ENABLED=false`. |
   | `OLLAMA_URL`, `OLLAMA_MODEL`, `PRIMARY_LLM_PROVIDER="ollama"` | The shared GPU server. `OLLAMA_CONCURRENCY` (default 2) sets how many requests run at once. |
   | `MLA_MP_EMAIL_DOMAIN` | Domain for the generated MLA/MP logins. |
   | `CORS_ORIGINS`, `PORT`, `AWS_S3_FOLDER` | |

3. **`Blura-Engine/`.** Install with `pip install -r requirements.txt`. The
   engine reads its own `.env` and falls back to `backend/.env`.
4. **Seed** (from `backend/`, in this order):

   ```
   npm run seed:rbac             # page permissions and the first superadmin
   npm run seed:constituencies   # 175 assembly constituencies with their MLA and Lok Sabha MP
   npm run seed:accounts         # logins for Jana Sena MLAs and MPs only (--all-parties for everyone)
   npm run seed:policies         # the 14 content categories the AI classifier picks from
   npm run seed:sources          # profile monitoring list (Settings → Sources)
   npm run seed:tracking         # Mentions: tagged official handles + tracking keywords
   ```

   Each seed script accepts `--dry-run` to show the plan without writing.

5. **Run.**
   - Backend: `npm run dev` (or `npm start`), from `backend/`.
   - Frontend: `npm start`, from `frontend/`.
   - Engine: `python political_main.py`, from `Blura-Engine/`. Add `--once` for a single pass.
6. **Test.** `npm run test:sentiment`, from `backend/`.

## Where the monitoring lists live

| List | File | Page |
|---|---|---|
| Profile monitoring (critics, opposition, troll pages) | `backend/src/data/sources_list.json` | Settings → Sources, feeds Alerts |
| Tagged official handles | `backend/scripts/seed_grievance_tracking.js` (`SOURCES`) | Mentions |
| Tracking keywords | `backend/src/data/active_keywords.json` (`groups`; `reserve` is not seeded) | Mentions |
| Leader and party handles (identity) | `backend/src/data/state_leader_handles.json` | used by stance and author alignment |

Every active keyword is a paid search on every fetch cycle, so keep the list
short and aimed at Pawan Kalyan and Jana Sena. Place names are not needed:
location tagging is built in (`state_geo.json`).

## Useful maintenance scripts (from `backend/`)

| Script | What it does |
|---|---|
| `node scripts/cleanup_orphan_source_pois.js --dry-run` | Lists POI records left behind by deleted sources; run without `--dry-run` to remove them. |
| `node src/scripts/backfill-grievance-topics.js` | Re-labels the issue topic on stored Mentions. |

## Known limitations

- Analysis runs on a shared GPU (Ollama, qwen2.5:7b), so new posts appear only
  after their analysis completes.
- The 7B model sometimes misreads Telugu sarcasm ("Package Star" as praise).
  The stance step catches most cases. Review a sample after each new batch.
- jsPDF does not shape Telugu, so conjuncts can render incorrectly in PDF
  exports. Use the CSV export for Telugu text.
- Image credits are in `frontend/public/image-credits.txt`.
