# UniFind

UniFind is a mobile-first campus lost-and-found demo built from the Phase 4 guide. It uses React + Vite, an Express API, Supabase Postgres, and Supabase Storage.

## Run locally

Install Node.js 22.13+ and create a Supabase project. In Supabase, create a **private** Storage bucket named `unifind-photos`. Copy `.env.example` to `.env` in the repository root and configure either `DATABASE_URL` with the Session pooler URI, or all five `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` values from Supabase's Session pooler. Also set the Project URL and service-role key. In PowerShell, copy the example with `Copy-Item .env.example .env`. The server initializes the database schema and sample items when it starts.

Never commit `.env` or expose `SUPABASE_SERVICE_ROLE_KEY` in frontend code. The key is server-only.

Then from this folder:

```powershell
npm install
npm run dev
```

Open the frontend at <http://127.0.0.1:5173>. The API runs at <http://127.0.0.1:4000>; `GET /api/health` checks the API and database connection. Reports, claims, messages, notifications, and flags are stored in Supabase Postgres; item photos are stored in the private Supabase Storage bucket.

Useful commands:

```powershell
npm test
npm run build
```

## Demo walkthrough

1. Open a found item, submit a claim, then use **My reports → Review claims** to review it.
2. Verify the claim, open the chat, and switch between the demo claimant and finder views. Check notifications for the claim, decision, and message.
3. Use **Report this listing** or **Report message**, switch the top-right profile button to **Admin**, then open **Moderation** to review, dismiss, hide, or restore a listing.
4. Switch back to **Student** and create a Lost or Found report with a typed location and optional photo.

The app now requires Supabase configuration and does not fall back to a local database. A fresh Supabase project is seeded with three example found items; existing records in an old local SQLite database are not imported automatically. API integration tests use an isolated in-memory Postgres emulator and do not require Supabase credentials.

## Implemented

- Responsive Home page with distinct Lost and Found actions and recent found items.
- Search found items by keyword and category; open an item detail view.
- Submit Lost reports and two-step Found reports, including server-side validation.
- Attach an optional JPEG, PNG, or WebP photo (up to 5 MB) to Lost or Found reports; previews appear before submission.
- View this demo profile's reports in Lost and Found tabs.
- Submit three-answer claims; the demo finder can verify or reject them. Verification closes the item and rejects other pending claims.
- Open a persistent, claim-gated private chat after verification. The demo can switch between claimant and finder views.
- Receive in-app notifications for claims, claim decisions, and private messages; mark notifications as read and open the related workflow.
- Flag a found listing or chat message for a demo moderator to review; flags can be marked reviewed or dismissed.
- Switch between separate Student and Admin demo profiles. Admins can review flags, hide a flagged listing from public search/details, or restore it.
- Accessible labels and selected states, visible keyboard focus, reduced-motion-aware page/card and interaction animations, inline errors, loading/retry states, empty states, and status text.

## Project scope checkpoint

The guide's core lost-and-found workflow is implemented, including reports, search, claims, chat, notifications, and a demo safety-review queue. Locations are free text, as requested. University sign-in/student-ID verification, real moderator permissions, push notifications, map/GPS, and Urdu localization are not implemented.

## Deployment

1. **Supabase:** Run `server/schema.sql` in the SQL Editor (the API also applies it at startup). Create a private Storage bucket named `unifind-photos`. Copy the Session pooler URI or its host, port, database, user, and password, plus the Project URL and service-role key.
2. **Render API:** Create a Web Service from this repository with Root Directory blank, Build Command `npm install`, and Start Command `npm start`. Add either `DATABASE_URL` or all five `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` variables, plus `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET=unifind-photos` under Environment. Set `CLIENT_ORIGINS` to the exact Vercel site origin, such as `https://your-app.vercel.app` (comma-separate origins if needed). The service binds to Render's network interface and serves the API.
3. **Vercel frontend:** Import this repository with Root Directory blank, Build Command `npm run build`, and Output Directory `client/dist`. Add `VITE_API_BASE_URL` set to the Render API origin, for example `https://your-api.onrender.com` (no trailing slash and no `/api` suffix).
4. Redeploy both services after setting variables. Check `https://your-api.onrender.com/api/health`, then test report creation, photo upload, claims, notifications, and moderation from the Vercel URL.

`VITE_API_BASE_URL` is public browser configuration, not a secret. Do not put database credentials or the Supabase service-role key in Vercel frontend variables.

## Demo limits

This is a classroom prototype, not a production service. The profile switcher previews one shared Student profile and one Admin profile; it does not create individual student accounts. The API checks a user-controlled `X-Demo-Profile` header to keep the two demo screens apart, but this is not authentication or authorization and can be changed by a user. Email sign-in is not enabled yet. Finder review, moderation actions, and claimant/finder roles are simulations, not independent verification. Safety flags are not monitored. Hiding a listing removes it from public search and details but preserves the report in the database; an Admin can restore it. Do not enter real personal or contact information. A student-ID allowlist can support a classroom demo, but an ID alone does not prove identity; use synthetic test IDs, or verify ownership of the university email before treating an account as real. The guide's real sign-in depends on a university student directory, which has not been supplied. Add verified email authentication and server-side per-user authorization before exposing student reports or messages. Map/GPS and Urdu localization are not implemented; location stays free text.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | API health check |
| GET | `/api/items?q=&category=` | Search open found-item reports |
| GET | `/api/items/:id` | Read a found-item detail |
| GET | `/api/reports` | List reports for the fixed demo profile |
| POST | `/api/reports` | Validate and save a Lost or Found report; accepts optional `photo` multipart file |
| POST | `/api/items/:id/claims` | Submit required ownership verification answers |
| GET | `/api/reports/:id/claims` | List claims for the demo finder to review |
| POST | `/api/claims/:id/decision` | Verify or reject a pending claim |
| GET | `/api/claims/:id/messages` | Read messages after claim verification |
| POST | `/api/claims/:id/messages` | Save a message from a demo participant |
| GET | `/api/notifications?role=claimant\|finder` | List notifications for a demo participant |
| POST | `/api/notifications/:id/read` | Mark a notification read for a demo participant |
| POST | `/api/safety-reports` | Submit a flag for a found listing or chat message |
| GET | `/api/moderation/flags?status=Open` | List safety flags for demo review |
| POST | `/api/moderation/flags/:id/decision` | Mark a flag Reviewed or Dismissed; hide or restore a flagged listing |

The client sends `X-Demo-Profile: student` or `X-Demo-Profile: admin` based on the profile switcher. Student workflow routes and Admin moderation routes reject the other demo profile, but this user-controlled header is only a classroom simulation—not an access-control mechanism.

## Database

`server/schema.sql` defines the Supabase Postgres tables and indexes. `reports` stores report type, item details, location/date, optional Storage object key, demo owner, status, hidden timestamp, and creation time. `claims` stores three verification answers and a review status. `chat_messages` stores claim-linked messages and demo sender roles. `notifications` stores role-targeted in-app updates and read timestamps. `content_flags` stores listing/message concerns and demo review decisions; the demo allows one flag per target. Categories, statuses, and sender roles are constrained in Postgres; queries use parameterized statements. Photos are held in a private Storage bucket and served through the API after checking that the listing is not hidden.
