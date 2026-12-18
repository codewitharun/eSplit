# EzySplit: status & roadmap

_Last updated: 25 Oct 2026, checked against the code · Owner: Arun Kumar (Techtiten)_

This is the single planning doc for EzySplit, the same as `ROADMAP.md` in the app repo. It replaces MIGRATION.md, PERSONAL_EXPENSE_PLAN.md and PHASE_2_FEASIBILITY.md, which have been deleted.

## Where things stand

| | |
|---|---|
| Live version | **2.5.0** releasing 25 Oct 2026 (production, 100%). Force update to 2.5.0 by **1 Nov** (see Domain move). |
| Package | `com.techtitens.ezysplit` |
| App repo | `github.com/codewitharun/eSplit` → local folder `EzySplit-Expo` |
| Backend | `github.com/codewitharun/esplit-backend` (Express 5 + TypeScript on Vercel, prod deploys `main`) |
| Web / API domain | **`ezysplit.techtiten.com`** (API, AI, invites, privacy, delete-account, support, admin). The old `ezysplit.arun.codes` is served directly by the same deployment until it expires on **5 Nov 2026**. |
| Firebase | prod `esplit-d362c` (live users) · dev `ezysplit-dev` |

### Shipped in 2.5.0 (25 Oct)
- New domain `ezysplit.techtiten.com` (`src/config/urls.ts`). App Links claim both hosts. The backend allows both origins (`LEGACY_ORIGIN` in `src/app.ts`).

### Shipped in 2.4.0
- Edit tracking: "Edited" / amber "Edited after settle-up" chips, Changes timeline in expense details
- Confirm before changing or deleting an expense older than the last settle-up
- Deletion log (`groups/{id}/deletedExpenses`), "Changes since settle-up" card on Balances
- Home "This month" insight card, compact Quick stats (the Personal tab has its own stats)
- Rebranded PDF report, Excel export with a full Expenses sheet
- UPI ID pencil/save flow, ES notification icon on brand blue, bug fixes

## Domain move: what's left
- [ ] Play Console: privacy, delete-account and website URLs → `https://ezysplit.techtiten.com/...` (once 2.5.0 is live)
- [ ] Admin: min version = **2.5.0** by 1 Nov, while arun.codes still works
- [ ] After 5 Nov: remove `LEGACY_ORIGIN` (backend `src/app.ts`), `LEGACY_WEB_BASE_URL` (app `src/config/urls.ts`) and the arun.codes host in `app.config.ts`, and remove the domain from Vercel

## Rules that never change

1. **One prod database with real users.** Data changes are additive only: new optional fields or collections. Never rename, reshape, delete or backfill existing docs. Older app versions must keep working.
2. **No prod scripts, admin writes or migrations** without Arun's explicit OK. Test risky flows on the dev build (`ezysplit-dev`) first.
3. `android/` and `ios/` are generated. Native changes go in `app.config.ts` or `plugins/*.js`.
4. Only `src/data/*` imports `@react-native-firebase/*`. `doc()` parents must be `db()` or a CollectionReference.
5. Force update only after Play shows the build live: admin → min = latest = new version name.
6. Backend dependency upgrades: run `vercel build` and load with `node --no-experimental-require-module` before deploying (firebase-admin 14 broke prod; stay on 13.x).
7. Pushes to `main` ship to Production at 100% (app CI and Vercel). Always go through a branch and PR.

## Release routine

1. Test on dev: `npm run prebuild` (add `--clean` only when native config changed), `npm run android`.
2. Bump `version` in `package.json` (`app.config.ts` reads it). versionCode comes from CI (`run_number + 11`).
3. Update `distribution/whatsnew/whatsnew-en-US` (≤ 500 chars). Other languages live in `distribution/translations/` until they're added on Play.
4. Branch → PR → merge. CI (`.github/workflows/build-android.yml`) builds prod and uploads to Production at 100%. To retry a cancelled run: `gh workflow run build-android.yml --ref main`.
5. After it's live: force update, announcement push, in-app card.

## Roadmap, by priority

### P0: security and safety (next, before new features)
- [ ] **Lock down Firestore rules.** `firestore.rules` is still `allow read, write: if true` (checked 25 Oct). Members-only read/write per group; only an expense's creator edits or deletes it; members can write `deletedExpenses`; `aiAccess`/`aiUsage` are read-own, write-never. Test on dev, then deploy to prod.
- [ ] **Protect `POST /send-notification`.** It doesn't check a token today. The app sends the Firebase ID token first (one release), then the backend enforces it.
- [ ] **Firestore backups.** Move prod to Blaze with a budget alert, and enable daily backups + PITR.
- [ ] **Git history cleanup.** Old keystore passwords (old `ESplit_App/android/gradle.properties`) and service-account keys are in history. Consider a Play upload-key reset, purge with `git filter-repo`, and delete old local key files (the keys are already revoked).
- [ ] Backend tests: `tests/adminEnv.test.ts` has 2 tests that fail when dev Firebase credentials exist on the machine. Make them skip in that case.

### Done 25 Oct (night, uncommitted until Arun pushes)
- **Admin v2 look** (FitPrep-style, EzySplit brand): self-hosted Sora/Manrope (`public/fonts`), skin layer at the end of `public/css/admin.css`, sidebar grouped (Overview / People / Messages / Support / App), "ES" mark.
- **New Dashboard** (read-only, 5-min cache, `?refresh=1`): KPIs (users + sign-ups this week from Firebase Auth, active today/7d/30d from `lastSeenAt`, groups, expenses and settle-ups in 30 days, push reach, open feedback, app version), 30-day bar charts (expenses vs settle-ups, sign-ups vs new groups), funnel (signed up → in a group → added an expense → settled up), app versions + platform, busiest groups. Server-rendered SVG (`src/lib/svgCharts.ts`, no chart library, CSP-safe), data in `src/lib/adminDashboard.ts`.
- **Personal notifications kept 7 days:** app hides older ones (`src/data/adminNotifications.ts`), backend deletes them daily via `GET|POST /cron/cleanup-notifications` (x-api-key = `CRON_API_KEY`), new docs also get `expireAt`. Needs `CRON_API_KEY` in Vercel + a daily cron-job.org job.

### P1: admin, the rest of the revamp (backend only)
Done already: login (scrypt password, session cookie), dashboard counts, users list with last seen and app version, per-user AI access, CSV export, custom notifications to chosen users, announcements, force update, data requests, a Prod/Dev switch, AI usage, groups.
Still to do (copy from `FitPrep/packages/api`: `lib/push.ts`, `lib/scheduled.ts`, `lib/cron.ts`, `routes/cronRunner.ts`):
- [ ] Login rate limit (5 failed tries per IP → 15-minute lock)
- [ ] Notification composer with audiences (everyone, active N days, gone quiet N days, new users, old app version, no group yet, owes / is owed, picked users), live reach count, templates, `{name}`, deep link, phone preview
- [ ] Scheduled notifications plus a runner (cron route base now exists: `src/routes/cron.ts`), like FitPrep
- Push copy ideas (7 Oct): win-back ("Who owes you money? 💸", "Still splitting on WhatsApp? 😅", "Settle up in one tap ⚡", "Your group misses you 👋"), features, timely (month end, Friday evening, trip, rent day). Max 1–2 pushes a week, 7–9 pm.

### P1: next app release (2.6.0)
- [ ] **Payment reminder nudge to the person who owes** (best growth lever)
- [ ] Spending breakdown screen behind the insight card (categories by month, all / groups / personal)
- [ ] Play in-app review prompt after a successful settle-up
- [ ] Invite link previews (title + image in WhatsApp)
- [ ] Finish the recurring-expense toggle; reopen the last-used group on launch
- [ ] Grouped amount on the Home hero (₹15,000, not ₹15000.00)

### P2: store and growth (no app build needed)
- [ ] Upload `distribution/translations/ezysplit-store-listing-translations.csv` (en-US, en-GB, en-IN, hi-IN), then move the `whatsnew-*` files into `distribution/whatsnew/`
- [ ] Optional: retake store screenshots with demo data. The UPI ID in the current ones has been deleted, so this is cosmetic only.
- [ ] Developer page: icon + header in `distribution/developer-page/`
- [ ] Blog on techtiten.com. Posts: meet-ezysplit, why-i-rebuilt-ezysplit, ezysplit-split-any-way, ezysplit-split-bills-with-friends, and a new draft "Split bills, settle with UPI" (25 Oct, in `Personal/Blog-Posts`; its Expo section overlaps why-i-rebuilt-ezysplit, so trim it before posting)

### P3: bigger bets (later)
- [ ] **Ask EzySplit (AI assistant)** rollout: built and working on Gemini; needs billing on the Google project (the free tier may train on data), a privacy policy + Data safety entry naming Google, and per-user access via admin
- [ ] Backend dev mode (accept dev-project tokens) so AI and web work against `ezysplit-dev`
- [ ] Web build for own testing
- [ ] iOS / App Store (needs a paid Apple developer account)
- [ ] Group features: comments on expenses, admin removes a member, notification preferences, QR-scan join, contacts invite
- [ ] **Scan a bill to fill an expense** (on-device ML Kit OCR, no cloud AI, no image upload; the user reviews before saving)
- [ ] **Insights page** like FitPrep's: spend per month/category charts, month vs month, top groups and friends, settle-up speed, milestones. Read-only, computed on the phone.
- [ ] Full-colour logo as the large icon on in-app notifications

### Watch list (dates)
- **1 Nov 2026:** force update to 2.5.0 (Arun is away 2–13 Nov)
- **5 Nov 2026:** `ezysplit.arun.codes` expires
- **Dec 2026:** Firebase CocoaPods registry goes read-only (iOS only)
- **1 Feb 2027:** Play 16 KB page-size requirement; verify with `zipalign -c -P 16`

## Decisions log
- Keep Excel export (PDF to share, Excel to reconcile).
- Multi-item expenses: name + price only; no quantity, no per-item split (use Exact split).
- Data layer stays on Firebase; sensitive writes can move to backend endpoints one by one later.
- Notification icon: ES (Sora ExtraBold, overlap) in green on brand blue `#0082B0`.
- No public blog view counter at current scale (Clarity covers it privately).
- 25 Oct 2026: domain moved to `ezysplit.techtiten.com` (arun.codes expires 5 Nov). No redirect on the old domain: a redirect drops the `Authorization` header and breaks App Links verification.
