# UniFind

UniFind is a mobile-first campus lost-and-found demo built from the Phase 4 guide. It uses React + Vite, an Express API, and SQLite.

## Run locally

Install Node.js 22.13+ (the server uses Node's built-in `node:sqlite` module), then from this folder:

```powershell
npm install
npm run dev
```

Open the frontend at <http://127.0.0.1:5173>. The API runs at <http://127.0.0.1:4000>; `GET /api/health` checks that it is available. SQLite creates `server/data/unifind.sqlite` on first run and seeds three sample found items. Node may show an experimental SQLite warning, depending on its version. The database is local and is excluded from version control.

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

The local database and uploaded photos persist between runs. To start a separate classroom demo without changing your existing data, stop the current servers and launch in PowerShell with a new database path:

```powershell
$env:UNIFIND_DB_PATH = "$PWD\server\data\unifind-class-demo.sqlite"
$env:UNIFIND_UPLOAD_DIR = "$PWD\server\uploads\class-demo"
npm run dev
```

The separate database seeds the sample found items on first run. Choose a different database filename for another clean demo; uploaded photos remain local under the ignored `server/uploads/` folder.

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

## Demo limits

This is a local classroom prototype, not a production service. The profile switcher previews one shared Student profile and one Admin profile; it does not create individual student accounts. The API checks a user-controlled `X-Demo-Profile` header to keep the two demo screens apart, but this is not authentication or authorization and can be changed by a user. Email sign-in is not enabled yet. Finder review, moderation actions, and claimant/finder roles are simulations, not independent verification. Safety flags are stored locally and are not monitored. Hiding a listing removes it from public search and details but preserves the report in the database; an Admin can restore it. Do not enter real personal or contact information. A student-ID allowlist can support a classroom demo, but an ID alone does not prove identity; use synthetic test IDs, or verify ownership of the university email before treating an account as real. The guide's real sign-in depends on a university student directory, which has not been supplied. Add verified email authentication and server-side per-user authorization before exposing student reports or messages. Map/GPS and Urdu localization are not implemented; location stays free text.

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

`reports` stores report type, item details, location/date, optional local photo filename, demo owner, status, optional hidden timestamp, and creation time. Uploaded photos live under the ignored `server/uploads/` folder. `claims` stores three verification answers and a review status. `chat_messages` stores claim-linked messages and demo sender roles. `notifications` stores role-targeted in-app updates and read timestamps. `content_flags` stores listing/message concerns and demo review decisions; the demo allows one flag per target. Categories, statuses, and sender roles are constrained in SQLite; queries use bound parameters.
