# Google brand verification checklist

Status of the "Spliceit" name and logo on the Google account chooser.
Keep this file current when Google returns a new result.

Last updated: 2026-12-15

## Why this exists

The Google account chooser shows:

```text
Choose an account to continue to exilfvbkvivdvhwvdqum.supabase.co
```

That host is the Supabase OAuth redirect. Google replaces it with the app name
only after brand verification succeeds. Editing the app name alone does not
change it.

## Fixed in the app

- [x] Public home page at `https://spliceit-app.vercel.app/`. Static HTML, no
      login, no JavaScript needed. Explains what the app does.
- [x] Home page links to the privacy policy and terms.
- [x] `https://spliceit-app.vercel.app/privacy` is live.
- [x] `https://spliceit-app.vercel.app/terms` is live.
- [x] Square 512×512 PNG logo at
      `https://spliceit-app.vercel.app/logo-512.png`.
- [x] App name aligned to `Spliceit` in the manifest, meta tags and pages. The
      old `SplitInk` name caused a brand mismatch.
- [x] Google Search Console verification meta tag on `/`, `/privacy`,
      `/terms` and the app shell:
      `Zihn3d5yfXurVsvWx_lZqDQGGBFTN92aL8j_vtW-vXE`.
- [x] `robots.txt` and `sitemap.xml` allow crawling of the public pages.
- [x] App routes moved to `/dashboard`, `/groups`, `/expenses`, `/balances`,
      `/notifications`, `/settings` so `/` can stay public. The SPA shell is
      built as `app.html` and rewritten per route.

## Done in Google Cloud / Search Console

- [x] OAuth consent screen app name set to `Spliceit`.
- [x] Publishing status switched from Testing to In production.
- [x] Search Console URL-prefix property `https://spliceit-app.vercel.app/`
      verified with the HTML meta tag.

## Remaining blocker

Google still returns:

```text
The website of your home page URL "https://spliceit-app.vercel.app" is not
registered to you.
```

Checks to run, in order:

- [ ] Confirm the Google Cloud project owner and the Search Console property
      owner are the same Google account. Cloud Console and Search Console show
      the signed-in email in the top-right avatar menu.
- [ ] If they differ, add the Cloud Console email as an **Owner** in Search
      Console → Settings → Users and permissions.
- [ ] Confirm **Authorized domains** on the Branding page contains
      `spliceit-app.vercel.app`. The field is easy to leave empty.
- [ ] Wait a full 24 hours after ownership is confirmed, then click
      **Verify Branding** again.
- [ ] After a successful verify, click **Publish branding**. An approved result
      expires after 7 days if it is not published.

## Values to submit

```text
App name: Spliceit
User support email: jhonmichaelabbas0712@gmail.com
Developer contact: jhonmichaelabbas0712@gmail.com
App home page: https://spliceit-app.vercel.app
Privacy policy: https://spliceit-app.vercel.app/privacy
Terms of service: https://spliceit-app.vercel.app/terms
Authorized domain: spliceit-app.vercel.app
Logo: https://spliceit-app.vercel.app/logo-512.png
```

## If it fails again

`vercel.app` is on the Public Suffix List, so `spliceit-app.vercel.app` is a
registrable domain and the URL-prefix property is the correct type. If Google
still refuses it, the automated checker wants a DNS-verified Domain property,
and Vercel does not expose DNS for `*.vercel.app`.

Two options then:

1. Buy a domain, point it at Vercel, verify it in Search Console, update the
   Supabase redirect URLs and the Google redirect URI. Vercel Hobby allows
   custom domains; only the registrar fee applies.
2. Skip brand verification. Google sign-in keeps working, and the chooser keeps
   showing the Supabase host.

## Do not remove

- The `google-site-verification` meta tag. Removing it revokes Search Console
  ownership.
- The public content at `/`. A redirect to `/login` fails review again.
- The privacy policy and terms pages. They are required links on the consent
  screen.
