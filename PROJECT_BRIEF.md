# Spliceit Project Brief

## Purpose

Spliceit is a mobile-first bill-splitting app for groups. It keeps groups, expenses, balances, settlements, activity, and notifications in one paper-themed workspace.

Every amount is Philippine peso (PHP). Other currencies are not supported.

## Current status

- Phases 0–7 are implemented.
- Phase 8 covers private beta readiness. See the release gates below.
- Deployed on Vercel Free at `https://spliceit-app.vercel.app`.
- Supabase Free provides Auth and Postgres. Brevo sends confirmation and password-reset mail.
- Email verification, sign-in, and password reset are implemented.
- `npm test`: run before release alongside `npm run test:e2e`.
- `npm run build`: passing.
- API, auth, state sync, signed webhook, and payment intent smoke tests passed.
- Security audit completed: receipt XSS blocked, strict CSP, no-store API responses, bounded inputs, throttled member lookup, trusted-proxy rate-limit keys, production-only CORS LAN origins, and faster shared sync.

## Stack

| Layer | Choice |
| --- | --- |
| UI | React 19, React Router 7 |
| Styling | Tailwind CSS 4, PlopUI 0.14 |
| Icons | Lucide React |
| Build | Vite 8 |
| Tests | Node built-in test runner |
| Backend | Local Node built-ins; Vercel function + Supabase REST/Auth |
| Database | Local JSON file; Supabase Postgres in production |
| Auth | Local scrypt hashes; Supabase Auth on Vercel |
| Mail | Brevo HTTP API, with Supabase Auth mail as fallback |
| Persistence | `localStorage` cache plus Supabase cloud sync |
| Mobile shell | PWA manifest, icons, service worker |
| Runtime | Node.js 20+; developed with v26.13.1 |

Notes:

- Project modal wrapper uses PlopUI `Sheet`; `@plop-ui/react` has no `Modal` export.
- Login page uses PlopUI `Avatar` faces as a drifting backdrop, a `Loader` card while a request runs, and separate periwinkle (sign-in) and mint (registration) field tints.
- No ORM or payment SDK. Supabase JS is not required; the API uses REST with `fetch`.
- API and Vite bind `0.0.0.0` for phone access over LAN.

## Specifications

### Functional

- Shared groups: create, edit, delete, invite registered member, remove member, restore member, join by code.
- Expenses: create, edit, delete, comments, edit comment, delete comment.
- Splits: equal, exact amount, percentage, weighted shares.
- Extras: recurrence, client-side receipt photos.
- Balances: derived from expenses and settlements; suggested transfers simplify debt.
- Settlements: create, edit, delete; balances update immediately.
- Notifications: structured types, targeted filter, unread tabs, mark read, mark all read.
- Insights: six-month window, monthly spend, category breakdown, top payers, aging debts.
- Filters: expense search, category, payer, sort.
- Undo: destructive deletes and member removal.
- Accounts: required sign-in and registration. New accounts start empty and remain locked until the email link is opened.
- Password reset: request a single-use link from the sign-in page, open it, and set a new password. Unknown addresses get the same generic response, so the form does not reveal registered emails.
- Account deletion: from Settings, type DELETE and hold the delete button for three seconds. The account, profile, private state, notifications, payment intents and sessions are removed. Shared groups stay with other members; groups you created pass to another active member, or are deleted when no one else belongs to them.
- Payments: demo payment requests for GCash, Maya, PayPal, bank transfer, and cash.
- PWA: installable shell with offline app caching.

### Non-functional

- Mobile-first layout with stacked controls and large tap targets.
- `viewport-fit=cover`, safe-area padding, and 16 px inputs to avoid iOS zoom.
- PHP-only formatting across UI, tests, and server validation.
- Local state capped at 4 MB.
- Hosted JPEG uploads are capped at 300 KiB each.
- Visible banner when device storage cannot save.
- Cloud sync writes are debounced 600 ms.
- Shared groups and notifications use live events and refresh every five seconds while the app is visible, plus on focus, tab return, and network recovery.
- Payment intents refresh from server every 30 seconds.
- Polling stops while the tab is hidden to save battery and free-tier quota.
- No real money movement.

## Needs and constraints

- Node.js and npm installed.
- Phone and computer on same Wi-Fi for device testing.
- `PAYMENT_WEBHOOK_SECRET` required when `NODE_ENV=production`.
- Supabase Free account required for deployed data. Payment demo works without a gateway account.
- State schema changes require a new version key and migration path.

Security warning:

This backend is a demo implementation with a local JSON file and demo auth. Do not use real passwords or real money. Production needs hardened auth, distributed rate limits, custom SMTP, a real database, and a real payment provider.

## Architecture

```text
React pages/components
        |
        v
AppContext (single client store)
        |
        +--> localStorage: splitink.state.v3
        |
        +--> src/lib/api.js
                |
                v
        /api on server/index.js (local dev)
                |        /api on api/index.js (Vercel)
                |                |
                v                v
        server/data/splitink.json   Supabase Postgres + Auth
                |                |
                +--> signed payment webhook
```

### Frontend structure

| Path | Role |
| --- | --- |
| `src/App.jsx` | Routes and theme shell |
| `src/context/AppContext.jsx` | State, actions, auth bridge, sync, undo |
| `src/lib/balances.js` | Split math, balances, transfers |
| `src/lib/format.js` | PHP money, dates, receipts, payment methods |
| `src/lib/describe.js` | Activity and notification text |
| `src/lib/insights.js` | Dashboard insights |
| `src/lib/api.js` | Cookie renewal and local bearer API client |
| `src/pages/` | Routed screens |
| `src/components/` | Shared UI, forms, sheets, cards |
| `public/` | PWA manifest, icons, service worker |

### State model

```js
{
  version: 3,
  groups: [],
  expenses: [],
  settlements: [],
  activity: [],
  notifications: [],
  paymentIntents: [],
  profile: { id: "local-device", currency: "PHP" }
}
```

Keys:

- `splitink.state.v3`: private app state plus a local cache of shared groups.
- `splitink.sync.dirty`: unsynced local edits.
- `splitink.auth.token`: hosted cookie marker or local/legacy bearer token.
- `splitink.theme`: theme preference.
- `splitink.help.seen`: first-run guide flag.

Sync rules:

- Local writes happen first.
- Cloud writes only after sign-in.
- Dirty local edits block sign-in so remote state cannot overwrite them.
- In-flight PUT results are generation-checked; stale responses cannot clear dirty state.
- Reset account data clears private state. Shared groups stay because every member owns them.
- Webhook status changes cannot overwrite local terminal paid or cancelled intents.

### API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `POST` | `/api/auth/register` | Create account and send email confirmation |
| `POST` | `/api/auth/login` | Sign in after email confirmation |
| `POST` | `/api/auth/resend` | Resend the confirmation email |
| `GET` | `/api/auth/verify?token=...` | Confirm a local account by its single-use link token |
| `POST` | `/api/auth/password-reset` | Request a reset link |
| `POST` | `/api/auth/password-reset/confirm` | Verify a recovery token and set a new password |
| `GET` | `/api/auth/me` | Current user |
| `DELETE` | `/api/account` | Delete the signed-in account and private data |
| `GET` | `/api/state` | Read cloud state |
| `PUT` | `/api/state` | Save cloud state |
| `POST` | `/api/payments/intents` | Create intent |
| `POST` | `/api/payments/intents/:id/confirm` | Mark intent paid |
| `GET` | `/api/payments/intents` | List intents |
| `POST` | `/api/payments/webhook` | Signed provider callback |

Auth flow:

1. Register creates an unconfirmed Supabase Auth user and sends a confirmation link.
2. Sign-in is rejected until `email_confirmed_at` is set.
3. Password reset asks Supabase for a `recovery` link. With Brevo, the API sends its own link with the single-use `hashed_token`; otherwise Supabase sends the recovery mail.
4. The reset link opens `/login?reset=1&token=...`. The page removes the token from the address bar immediately, then asks for a new password.
5. The API verifies the recovery token with Supabase, updates the password with the short-lived user session, and returns a generic success response.
6. Unknown or unconfirmed addresses receive the same request response and no mail, so email enumeration is limited.

Payment flow:

1. User opens Pay from Balances or GroupDetail.
2. Client creates local intent and posts it to `/api/payments/intents`.
3. Provider link opens for GCash, Maya, PayPal, or bank transfer. Cash shows in-person hint.
4. Mark paid writes a settlement and updates balances.
5. Webhook can mark pending intents paid or cancelled using HMAC SHA256.
6. Terminal intent status is preserved; duplicate create posts cannot reset paid to pending.

## Instructions

### First run

```bash
npm install
npm run server
```

Second terminal:

```bash
npm run dev
```

Open the URL printed by Vite. Use the LAN URL for phone testing. Example: `http://192.168.1.12:5173`.

### Vercel deployment

`vercel.json` builds Vite into `dist` and rewrites client routes to `/app.html`.
The phone opens the public HTTPS URL. No LAN setup is needed.

```bash
npx vercel --prod
```

Vercel uses Supabase Free for auth, state sync, and demo payment intents.
`api/index.js` keeps the existing `/api` contract and uses a server-side
service-role key. Setup steps live in `SUPABASE_SETUP.md`. Sign-in is required;
new accounts start empty.

### Checks

```bash
npm test
npm run build
npm run preview
```

### Production-style API

```bash
export PAYMENT_WEBHOOK_SECRET="replace-with-random-secret"
NODE_ENV=production npm run server
npm run build
npm run preview
```

Webhook signature header: `x-payment-signature: sha256=<HMAC_SHA256(rawBody)>`.

### App usage

- Create a cloud account or sign in from `/login`. Sign-in is required.
- Use **Forgot password?** on the sign-in page to request a reset link, then set a new password.
- Create group, add members, add expense, then settle from Balances.
- Open Account for Sync now or Sign out.
- Settings has Clear my data, theme, surface, profile, and notification preferences.
- Removed members keep historical balances visible on Balances and can be restored.

## Phase 8 release gates

Keep Vercel and Supabase, state version 3, PHP and external wallet transfers.
No gateway checkout is included. Preserve legacy storage keys and inline receipts.

1. Apply both SQL files in [setup order](SUPABASE_SETUP.md). Verify the schema and private bucket. Record a database backup and a separate private media recovery plan before enabling cleanup.
2. Run `npm test`, `npm run build` and `npm run test:e2e`. Check the preview build with `SPLICEIT_CHECK_LIVE=1`. Verify health, a permitted request and a denied maintenance request.
3. Use a test account with existing version 3 groups, balances and receipts. Compare totals and access before and after signing out, renewing and reconnecting. Confirm concurrent edits survive.
4. On Android Chrome and installed iPhone Safari PWA, test sign-in, invitations, receipt capture, OCR correction, wallet review, push delivery, downloads, offline launch and reconnection. Record OS and browser versions.
5. Verify Brevo confirmation, reset and old session behavior across two devices. Confirm Google branding in [the verification checklist](GOOGLE_VERIFICATION.md). Verify account deletion with a disposable account and a second group member.
6. Review preview results before production promotion. Confirm the production health endpoint, daily maintenance logs and API error rates. On regression restore the previous Vercel deployment and leave additive SQL in place.

A release passes when these checks have evidence, balances match and no unresolved data loss or access failures remain. Offline installation caches the shell. Account verification and shared writes still require connectivity.
