---
title: Refresh button and the worship.brandongreen.app address
date: 2026-12-18
status: planned
---

# Refresh button and the worship.brandongreen.app address

## What happened first (done 2026-12-18)

The app showed only the 12 Dec bulletin because the Worker was still in its spike mode: the pastor's
emails of 15 and 17 Dec and the 19 Dec bulletin arrived but were kept as `spike:` captures, which the
app does not read. All three carried `dkim=pass` from their own domains in Cloudflare's results.
The sender secrets were set, `INTAKE_MODE` was flipped to `verified`, the Worker was deployed, and the
three captures were run through `classifyMessage` and stored as `mail:` entries. The app's own reader
fills 16 fields for 19 Dec from them.

There is no scheduled sync: Gmail forwards each email to the Worker as it lands.

## Choices (owner may veto)

1. **Refresh re-reads the Worker's store; it does not sign in to Gmail.** Owner's choice, 2026-12-18.
   Giving the Worker a Gmail key was ruled out on 2026-12-11.
2. **Refresh keeps the never-overwrite rule.** A refreshed email that differs from what is typed shows
   the existing "Apply" suggestion; it never replaces the owner's edits.
3. **The old address redirects.** `brandongreen.app/order-of-service-generator/*` answers with a 301 to
   the same path on `worship.brandongreen.app`, so saved links and the home-screen icon keep working.
4. **The device draft moves with a fresh start.** A draft lives in the browser per origin, so the new
   address starts without it. Prefill fills the form again; no draft migration is built.
5. **A pastor email that is not about worship is skipped, not reported.** The 15 Dec "Prayer Meeting"
   email shows "Couldn't read the pastor's email" today; it should be ignored quietly.

## Unit 1: Refresh button with progress

- `src/prefill/client.js`: `loadPrefill` takes an `onProgress({ done, total, stage })` callback. Stages:
  `checking` (ping), `listing` (email list), `reading` (each email fetched and parsed, `done` of `total`),
  `filling` (assembly and merge). The email fetches already run in parallel; each one's finish ticks `done`.
- The form header gets a **Refresh** button beside the prefill summary (Cloudflare build only; the
  GitHub Pages build drops it with `__PREFILL__`). While running: a thin bar and a line such as
  "Reading emails 2 of 4", the button disabled; a second press while running does nothing.
- On finish: "Up to date, 2 new" or "Up to date, nothing new" for a few seconds; the summary card
  re-renders with the new sources. Errors use the existing signed-out and network messages.
- Tests: progress order and counts in `test/prefill/client.test.js`; the button's states in a
  happy-dom component test; the Pages build has no Refresh (`test/build-variants.test.js`).

## Unit 2: Skip non-worship pastor emails

- `src/prefill/assemble.js`: a pastor email whose subject and body have no worship markers (no hymn,
  no Sabbath date for worship) is left out without an "unreadable" notice. A real failure to parse
  still reports.
- Test with an anonymised "prayer meeting tonight" fixture.

## Unit 3: Move to worship.brandongreen.app

Code (one PR):
- `vite.config.js`: the `cf` build's `base` becomes `/`.
- `worker/routing.js`: `PREFIX` becomes empty, so the app lives at the root; the path checks and tests
  in `test/worker/paths.test.js`, `access.test.js`, `api.test.js`, `test/prefill/client.test.js` and
  `test/build-variants.test.js` follow.
- `wrangler.jsonc`: `routes` becomes a custom domain, `{ "pattern": "worship.brandongreen.app",
  "custom_domain": true }`; `assets.base_path` goes. A second small route keeps
  `brandongreen.app/order-of-service-generator*` on this Worker only to send the 301 (choice 3).
- `README.md`, `docs/cloudflare-setup.md` and `PrefillSummary.jsx`'s setup link name the new address.

Cloudflare (at deploy, owner's OK first):
- `wrangler deploy` creates the `worship` DNS record and certificate for the custom domain.
- **Access first:** the Access application's domain must cover `worship.brandongreen.app` *before* the
  deploy, or the new address is open. Add it as a second hostname on the existing Access app (its AUD
  tag stays the same, so no secret changes), then deploy, then check signed-out requests are refused,
  then drop the old path from the Access app once the redirect is live.
- The apex `AAAA 100::` record stays while the redirect needs it.

Order: Unit 2, Unit 1, Unit 3. Units 1 and 2 can ship on the current address.
