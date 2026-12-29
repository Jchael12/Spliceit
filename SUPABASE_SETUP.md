# Supabase Setup

Supabase Free supplies Postgres, auth, storage, and edge functions. Spliceit uses Postgres and auth. Vercel calls Supabase through `api/index.js` with a service-role key. Browser code never sees that key.

## 1. Create project

1. Go to <https://supabase.com/dashboard> and create a project.
2. Pick the region closest to you.
3. Open **Project Settings > API** (or **API Keys** in newer dashboards).
4. Copy **Project URL**.
5. Copy the **secret key**. It starts with `sb_secret_...`. Newer dashboards call the browser-safe value **publishable**; do not use it. If you only see publishable keys, open the **Legacy API keys** tab and copy **service_role** instead. Both work in `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Add tables

1. Open **SQL Editor**.
2. Paste all of `supabase/schema.sql`.
3. Run it. Then run `supabase/phase8.sql` before deploying the API. Missing shared limits return HTTP 503 on throttled routes. Existing deployments should apply `supabase/avatars.sql` before deploying avatar support.

This creates:

- `user_states`: one versioned private snapshot per user.
- `payment_intents`: demo payment requests.
- `profiles`: display name, avatar and private sign-in email for each account. Group members receive display names and avatars only.
- `groups`: one shared document per group with metadata, expenses, settlements and activity. It carries a revision number for conflict checks and a soft-delete timestamp.
- `group_members`: who can open each shared group. Former members keep history but lose access.
- RLS enabled on every table, with no public policies. The service-role key bypasses RLS.
- Explicit grants to `service_role`, because newer Supabase projects no longer grant new tables automatically.

If your tables already existed before shared groups, run the whole schema file again. It adds missing `profiles`, `groups` and `group_members` tables, plus the `revision` and `deleted_at` columns on `groups`. If only grants are missing, the `grant` block is enough.

## 3. Configure auth

1. Open **Authentication > Providers**.
2. Enable **Email**.
3. Enable **Google** for Gmail sign-in and account creation:
   1. In the Google Cloud Console, create an **OAuth client ID** of type
      **Web application**.
   2. Add this **Authorized redirect URI**:
      `https://<project-ref>.supabase.co/auth/v1/callback`.
   3. Paste the client ID and client secret into **Authentication >
      Providers > Google**, then save.
   4. Google sign-in uses Supabase's implicit flow, so keep the URL
      configuration below allow-listed. A first Google sign-in creates the
      Spliceit account automatically; later sign-ins reuse it.
4. Turn **Confirm email** **on**. New accounts stay locked until the emailed
   link is opened. The API also checks `email_confirmed_at`, so a project with
   confirmations off still cannot sign in before verification.
5. Open **Authentication > URL Configuration**. Set **Site URL** to your app
   URL, for example `https://spliceit-app.vercel.app`. Add these **Redirect
   URLs**:
   - `https://spliceit-app.vercel.app/login`
   - `https://spliceit-app.vercel.app/login?reset=1`
   - `https://spliceit-app.vercel.app/login?oauth=1`
   - `http://localhost:5173/login`
   - `http://localhost:5173/login?oauth=1`
6. Set the password minimum to 8 characters. The API enforces 8 to 128
   characters for new and reset passwords.

The confirmation link returns to `/login?verified=1`, so the sign-in page can
show a success message. If the redirect URL is not allow-listed, Supabase sends
the user to the Site URL instead; the email is still confirmed.

**Email limits:** Supabase's built-in email service is rate-limited and meant
for testing. With more than a couple of testers, configure a free mail sender.

- **Option A: Supabase SMTP.** Set a provider in **Authentication > SMTP
  Settings**. Brevo uses host `smtp-relay.brevo.com`, port `587`, the Brevo
  SMTP login as username, the Brevo SMTP key as password, and a verified sender.
- **Option B: Brevo HTTP API.** Set `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and
  optionally `BREVO_SENDER_NAME` in Vercel. The API then creates the
  confirmation link with Supabase and sends the mail through Brevo's HTTP API.
  Supabase SMTP is not used. Use this when SMTP DNS or credentials fail. Create
  the key under **SMTP & API > API Keys**, then set **Transactional email** to
  **All**; sending needs write access.

With neither option, confirmation and resend requests can return `429`.

Password reset uses the same sender. With the Brevo HTTP API, the API builds a
single-use recovery link and sends it through Brevo. Without Brevo, Supabase
sends the recovery mail, so the Supabase **Reset password** email template must
keep the `{{ .ConfirmationURL }}` link.

Accounts are required. The app sends unauthenticated users to `/login`, and new
accounts start with empty state. Registration ignores any state sent by the
client, so demo or old device data cannot attach to a new account.

## 4. Add Vercel environment variables

In Vercel project **Settings > Environment Variables**, add:

| Name | Value |
| --- | --- |
| `SUPABASE_URL` | Project URL from step 1 |
| `SUPABASE_SERVICE_ROLE_KEY` | secret key or legacy service_role key from step 1 |
| `PAYMENT_WEBHOOK_SECRET` | Long random string, 32+ characters |
| `APP_URL` | Public app URL, no trailing slash, for example `https://spliceit-app.vercel.app` |
| `CORS_ORIGINS` | Optional comma-separated extra browser origins. The app URL and localhost are allowed by default. Private LAN origins are allowed only outside production. |
| `BREVO_API_KEY` | Optional. Brevo **API key** (not SMTP key). Enables the Brevo HTTP mailer. |
| `BREVO_SENDER_EMAIL` | Optional. A sender verified in Brevo. Required with `BREVO_API_KEY`. |
| `BREVO_SENDER_NAME` | Optional sender name. Defaults to `Spliceit`. |

Apply to **Production**, **Preview**, and **Development** if you use all three. Redeploy after adding them.

Generate a secret:

```bash
openssl rand -hex 32
```

## 5. Deploy

Push to `main` or run:

```bash
npx vercel --prod
```

Open the deployed URL on the phone. No LAN setup needed.

## 6. Verify

1. Open `/login` on the deployed site.
2. Register a test account. The app should **not** sign in yet. It should say
   to check the inbox.
3. Open the confirmation email and click the link. It should return to
   `/login?verified=1`.
4. Sign in. In Supabase, open **Table Editor > user_states**. One row should
   exist for the new user. Its state should be empty: no groups, expenses,
   settlements, activity or notifications.
5. Add an expense in the app. Wait a moment, then reload. Data should remain.
6. Create a payment request from **Balances**. In **Table Editor > payment_intents**, status should be `pending`.
7. Sign out, sign back in. Data should reload from Supabase.
8. Open a group and copy its **Join code**. Register and verify a second test account, open **Groups > Join group**, and enter the code. The same group, expenses and balances should appear for both accounts.
9. Edit the display name in **Settings** on the second account. The first account should show the new name after the next refresh.
10. In **Table Editor > groups**, one row should exist per shared group. `revision` should increase after an edit. In **group_members**, each active member should have `status = active`.

Check health:

```text
https://YOUR-PROJECT.vercel.app/api/health
```

Expected response:

```json
{"ok":true,"version":2,"backend":"supabase","configured":true}
```

If `configured` is `false`, Vercel env vars are missing. Redeploy after adding them.

## Local testing of the deployed API

Copy `.env.example` to `.env.local`, fill the values, then run:

```bash
npx vercel dev
```

`npm run dev` still uses the local JSON API on port `8787`. The local API has no
mailer, so it creates the account unverified and prints the single-use
verification link in the API terminal. The app also shows the link after
registration. Sign-in stays blocked until that link is opened. `vercel dev` uses
the Supabase function and sends the real confirmation email.

## Webhook callbacks

Signature header:

```text
x-payment-signature: sha256=<HMAC_SHA256(rawBody)>
```

Use the same `PAYMENT_WEBHOOK_SECRET` when signing. Demo only. No real payment provider is connected.

## Free tier limits

- 50,000 monthly active users.
- 500 MB database, 1 GB file storage, 5 GB egress.
- 500,000 edge function invocations per month.
- Two active projects.
- Free projects pause after one week of inactivity. Open the project once to resume before testing.

## Security

Keep the secret key or service_role key out of frontend code, git, screenshots, and chat. If leaked, rotate it in Supabase dashboard. The browser only calls the same-origin `/api`; the key stays on Vercel. Use the publishable or anon key only if you later add direct browser access with RLS policies. Use real passwords only for test accounts. Demo payments move no money.

Current protections:

- Every table has RLS enabled with no public policies. Only the server's
  service-role key can read or write.
- Session JWTs are verified with Supabase on every protected request.
- Registration creates unconfirmed users and blocks login until the email is
  verified, even if the Supabase **Confirm email** setting is off.
- New passwords require at least 8 characters.
- Sign-in failures use the same message for wrong passwords and unverified
  accounts, so the API does not confirm whether an email exists.
- Supabase confirmation links can carry temporary tokens in the URL fragment.
  `/login` removes that fragment immediately and does not store those tokens.
- Group members receive display names and avatars only. Sign-in email stays private to its
  owner.
- API CORS is an allowlist: the app URL and localhost, plus private LAN
  origins outside production. Add custom domains through `CORS_ORIGINS`.
- Login, registration, resend, and join-by-code have a basic per-IP throttle.
  The address comes from `x-real-ip`, or the last `x-forwarded-for` hop, so a
  caller cannot rotate the key with a forged header.
- Upstream 5xx error text is not forwarded to clients.
- Vercel sends `X-Frame-Options: DENY`, a frame-blocking CSP, HSTS, a strict
  referrer policy, and disables camera, microphone, geolocation and payment
  APIs.
- `.env`, local JSON data, and `dist/` are git-ignored.

## Phase 8 operations

- Hosted sessions use Secure HttpOnly cookies and rotate through `/api/auth/refresh`. Legacy bearer sessions continue until sign-out. Password reset requests global session revocation. Test existing devices separately.
- The API calls `spliceit_take` for atomic, per-action limits across instances. Only keyed digests of client addresses and actions are stored. A denied request returns 429. A counter outage returns 503.
- Storage initializes a private `spliceit-private-v1` bucket. Keep it private. It contains receipts, proofs, QR images, push subscriptions and VAPID keys. Never expose the service key to the browser.
- Generate a random production `CRON_SECRET` for Vercel. Daily maintenance at 19:00 UTC expires counters and tracks unreferenced media. Review the eligible count using `select count(*) from public.spliceit_sweep();` in the SQL editor. This updates tracking without deleting images.
- Leave `SPLICEIT_DELETE_ORPHANS` unset for dry runs. After reviewing retention and backups, set it to `1` in production and redeploy to enable deletion. Each run rechecks up to 20 media paths first observed unreferenced over seven days ago. System files and subscriptions are excluded. Disable the flag and redeploy to stop deletion.
- Use `SPLICEIT_CHECK_LIVE=1` on a preview build for broadcast, private storage round trip, invitation query and shared limit checks. The probe creates and removes a temporary object and can initialize the bucket.
- Keep Brevo configured for production email delivery. Verify confirmation and recovery using a test mailbox.

## Registration fails

`/api/health` returning `configured:true` only means the env vars exist.

If nested endpoints return Vercel's HTML `404: NOT_FOUND` while `/api/health` returns JSON, the API router is not receiving nested paths. This project avoids that with `api/index.js` plus the `/api/(.*)` rewrite in `vercel.json`. Keep both. Vercel does not support `[...path].js` catch-all functions outside Next.js.

If register fails with `permission denied for table user_states`, the database role has no table grant. Newer Supabase projects revoke automatic grants on new tables. Run this in the SQL Editor:

```sql
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.user_states to service_role;
grant select, insert, update, delete on table public.payment_intents to service_role;
grant select, insert, update, delete on table public.profiles to service_role;
grant select, insert, update, delete on table public.groups to service_role;
grant select, insert, update, delete on table public.group_members to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
```

Check these in order:

1. **Key type**: `SUPABASE_SERVICE_ROLE_KEY` must start with `sb_secret_` or `eyJ` (legacy `service_role`). A `sb_publishable_` value cannot create users.
2. **Tables**: In **Table Editor**, `public.user_states`, `public.payment_intents`, `public.profiles`, `public.groups` and `public.group_members` must exist. If missing, run `supabase/schema.sql` in the SQL Editor.
3. **Email provider**: In **Authentication > Providers**, make sure **Email** is enabled.
4. **Leftover user**: A failed registration can create the auth user before state write fails. Delete that user in **Authentication > Users**, or use a new test email.
5. **Project URL**: `SUPABASE_URL` must be only `https://xxxx.supabase.co`, not the REST URL and not a path.
6. **Confirmation email**: If registration says the email is delayed, wait
   for the hourly limit to reset and use **Resend verification email**.
   Supabase's built-in mailer allows only two messages per hour. Check
   **Authentication > Users** shows the account as waiting for confirmation.
   To finish manually, open the user menu and confirm the email, then sign in.
   For real testing, add custom SMTP.

If it still fails, open browser DevTools > Network > click register > open the `register` request > **Response**. Also check Vercel **Deployments > latest > Runtime Logs**.

## Sharing limits

Owners invite registered accounts by email. Invitations appear in the recipient’s inbox and require acceptance. Members may share a six-character join code or QR link. Anyone signed in with the code can join. Former members retain historical balances and lose access to new changes. Owners can restore them.
