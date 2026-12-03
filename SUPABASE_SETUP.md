# Supabase Setup

Supabase Free supplies Postgres, auth, storage, and edge functions. SplitInk uses Postgres and auth. Vercel calls Supabase through `api/index.js` with a service-role key. Browser code never sees that key.

## 1. Create project

1. Go to <https://supabase.com/dashboard> and create a project.
2. Pick the region closest to you.
3. Open **Project Settings > API** (or **API Keys** in newer dashboards).
4. Copy **Project URL**.
5. Copy the **secret key**. It starts with `sb_secret_...`. Newer dashboards call the browser-safe value **publishable**; do not use it. If you only see publishable keys, open the **Legacy API keys** tab and copy **service_role** instead. Both work in `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Add tables

1. Open **SQL Editor**.
2. Paste all of `supabase/schema.sql`.
3. Run it.

This creates:

- `user_states`: one versioned private snapshot per user.
- `payment_intents`: demo payment requests.
- `profiles`: public display name and sign-in email for each account.
- `groups`: one shared document per group with metadata, expenses, settlements and activity. It carries a revision number for conflict checks and a soft-delete timestamp.
- `group_members`: who can open each shared group. Former members keep history but lose access.
- RLS enabled on every table, with no public policies. The service-role key bypasses RLS.
- Explicit grants to `service_role`, because newer Supabase projects no longer grant new tables automatically.

If your tables already existed before shared groups, run the whole schema file again. It adds missing `profiles`, `groups` and `group_members` tables, plus the `revision` and `deleted_at` columns on `groups`. If only grants are missing, the `grant` block is enough.

## 3. Configure auth

1. Open **Authentication > Providers**.
2. Enable **Email**.
3. Turn **Confirm email** on or off. Registration code creates users pre-confirmed, so both work.
4. Keep default password minimum at 6 characters or more.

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
2. Register a test account.
3. In Supabase, open **Table Editor > user_states**. One row should exist for the new user. Its state should be empty: no groups, expenses, settlements, activity or notifications.
4. Add an expense in the app. Wait a moment, then reload. Data should remain.
5. Create a payment request from **Balances**. In **Table Editor > payment_intents**, status should be `pending`.
6. Sign out, sign back in. Data should reload from Supabase.
7. Open a group and copy its **Join code**. Register a second test account, open **Groups > Join group**, and enter the code. The same group, expenses and balances should appear for both accounts.
8. Edit the display name in **Settings** on the second account. The first account should show the new name after the next refresh.
9. In **Table Editor > groups**, one row should exist per shared group. `revision` should increase after an edit. In **group_members**, each active member should have `status = active`.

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

`npm run dev` still uses the local JSON API on port `8787`. `vercel dev` uses the Supabase function.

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

Keep the secret key or service_role key out of frontend code, git, screenshots, and chat. If leaked, rotate it in Supabase dashboard. Use the publishable or anon key only if you later add direct browser access with RLS policies. Add rate limits before public release. Use real passwords only for test accounts. Demo payments move no money.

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

If it still fails, open browser DevTools > Network > click register > open the `register` request > **Response**. Also check Vercel **Deployments > latest > Runtime Logs**.

## Sharing limits

Shared groups sync through the API. A group can be opened by its active members only. The group creator can delete it; any active member can add expenses, settlements or other registered accounts. Former members keep their historical balances but lose access to future changes.

Join codes are six characters and are unique per group. Treat a join code like an invitation: anyone with the code and a SplitInk account can join. There is no per-account invite inbox or email delivery yet.

Only registered SplitInk accounts can be added. Ask a friend to register first, then add them from the group page or share the join code.
