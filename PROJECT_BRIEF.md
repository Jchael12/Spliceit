# SplitInk Project Brief

## Purpose

SplitInk is a mobile-first bill-splitting app for groups. It keeps groups, expenses, balances, settlements, activity, and notifications in one paper-themed workspace.

Every amount is Philippine peso (PHP). Other currencies are not supported.

## Current status

- Phases 0–7 are implemented.
- Phase 8 scope is not defined in the repository.
- Deployed on Vercel Free at `https://spliceit-app.vercel.app`.
- Supabase Free provides Auth and Postgres. Brevo sends confirmation and password-reset mail.
- Email verification, sign-in, and password reset are implemented.
- `npm test`: 27/27 passing.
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

- Shared groups: create, edit, delete, add registered member, remove member, restore member, join by code.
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
- Account deletion: from Settings, confirm with the account password and the word DELETE. The account, profile, private state, notifications, payment intents and sessions are removed. Shared groups stay with other members; groups you created pass to another active member, or are deleted when no one else belongs to them.
- Payments: demo payment requests for GCash, Maya, PayPal, bank transfer, and cash.
- PWA: installable shell with offline app caching.

### Non-functional

- Mobile-first layout with stacked controls and large tap targets.
- `viewport-fit=cover`, safe-area padding, and 16 px inputs to avoid iOS zoom.
- PHP-only formatting across UI, tests, and server validation.
- Local state capped at 4 MB.
- Receipt photo capped at 300 KB each and 2 MB total.
- Visible banner when device storage cannot save.
- Cloud sync writes are debounced 600 ms.
- Shared groups and notifications refresh every 10 seconds while the app is visible, plus on focus, tab return, and network recovery.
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
| `src/lib/api.js` | Bearer-token API client |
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
- `splitink.auth.token`: bearer token.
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

`vercel.json` builds Vite into `dist` and rewrites client routes to `/index.html`.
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

## Before Phase 8

Decide these items first:

1. Phase 8 goal and acceptance criteria.
2. Whether backend must leave demo status.
3. Whether join codes should become per-account invite delivery.
4. Whether real payment gateway integration is allowed.
5. Deployment target, HTTPS, and reverse proxy.
6. Migration plan from state version 3.
7. Device test checklist for final sign-off.

Known demo limits:

- Shared groups use join codes and registered account emails; there is no per-account invite inbox.
- Provider links open provider homepages, not real checkout sessions.
- JSON file DB is single-process and demo-grade.
- Email verification and password reset use Supabase Auth plus Brevo. The
  Supabase built-in mailer is rate-limited; friend testing needs the Brevo path
  or custom SMTP.
- Rate limits are in memory per serverless instance. Strong protection needs
  Redis or Vercel WAF.
- Bearer tokens live in `localStorage`. Production hardening should move them
  to HttpOnly cookies and add refresh-token rotation.
- Password reset does not revoke other active sessions.
- Webhook secret is random per start in development.
- Vercel private state is per user; groups sync through shared group documents.
- Free Supabase projects pause after one week of inactivity.
