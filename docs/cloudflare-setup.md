# Cloudflare setup

## Part 1: email

This sets up a private mailbox address that only the app reads. Nothing here is published, and the address is never written in the repo or in chat.

### 1. Give the PC access to Cloudflare

Pick one.

- **Easiest:** on the PC, open a terminal in the project folder and run `npx wrangler login`. Sign in to Cloudflare in the browser tab that opens. Done once.
- **Or an API token:** Cloudflare dashboard, My Profile, API Tokens, Create Token, use the "Edit Cloudflare Workers" template. Limit it to this account and the brandongreen.app zone. Save it on the PC in the file `%USERPROFILE%\.oos-cloudflare.env` as one line: `CLOUDFLARE_API_TOKEN=` followed by the token. Never paste the token in chat or put it in the repo.

### 2. What the agent does next

You do not need to do any of this. The agent will:

1. Create the KV namespace (the small storage the Worker writes to).
2. Deploy the spike Worker, named order-of-service.
3. Set the two secrets, INBOUND_ADDRESS and OWNER_ADDRESS. After the spike has shown what real mail looks like, it also sets BULLETIN_FROM, PASTOR_FROM and the BULLETIN_DKIM_DOMAINS, PASTOR_DKIM_DOMAINS and OWNER_DKIM_DOMAINS secrets, then flips INTAKE_MODE to "verified" (a one-line change to `vars` in wrangler.jsonc, then a deploy).
4. Make the random address and give it to you (in the terminal only).

### 3. Cloudflare dashboard

1. Open the brandongreen.app zone, then Email, then Email Routing.
2. Click enable. It adds MX and SPF records; nothing else uses mail on this domain today.
3. Destination addresses: add your Gmail address. Open the verification email in Gmail and click the link.
4. Routing rules: Create address. Custom address = the random address the agent gave you.
5. Action = "Send to a Worker", then choose order-of-service.
6. Catch-all address: set it to Drop.

### 4. Gmail

1. Gmail, Settings, See all settings, Forwarding and POP/IMAP.
2. Add a forwarding address: the random address.
3. Gmail sends a confirmation to it. The Worker passes it on to your Gmail. Click the link in that email.
4. Create a filter: From = the bulletin sender OR the pastor's address. Choose "Forward it to" the random address. Leave "Keep Gmail's copy" as it is.

### 5. Send the samples

Forward the latest bulletin and the pastor's latest worship email by hand, each twice:

1. Once normally.
2. Once with "Forward as attachment".

### 6. Tell the agent "sent"

The agent reads the logs and fills in the findings below.

### Findings (the agent fills this in)

- Authentication-Results seen, per class (bulletin, pastor, forwarded by you):
  - _pending_
- Signing domains (header.d):
  - _pending_
- CPU time per message:
  - _pending_
- Decision-gate outcome:
  - _pending_

### If the address ever leaks

1. Ask the agent for a new random address.
2. In Gmail, remove the old forwarding address, add the new one (confirm it as in step 4), and edit the filter to forward to the new one.
3. The agent updates the INBOUND_ADDRESS secret on the Worker.
4. In Cloudflare, Email Routing, delete the old routing rule and add one for the new address (same Worker action).

## Part 2: the app behind Access

This puts the app at worship.brandongreen.app, behind a Cloudflare sign-in that only your Gmail can pass. The Worker also checks the sign-in itself, so a mistake in the Access settings still keeps strangers out.

### 1. DNS

`wrangler deploy` makes the `worship` record and its certificate itself, because `wrangler.jsonc` names worship.brandongreen.app as a custom domain. Nothing to add by hand for it.

The old address, brandongreen.app/order-of-service-generator, only redirects (301) to the new one. For that the zone keeps a placeholder record: Cloudflare dashboard, the brandongreen.app zone, DNS, Records, type AAAA, Name `@`, IPv6 address `100::`, Proxy status = Proxied (orange cloud). It points nowhere real; it only makes Cloudflare route requests for the apex through the Worker. Any other path on brandongreen.app answers 404.

### 2. The Access application

1. Cloudflare dashboard, Zero Trust, Access, Applications, Add an application, Self-hosted.
2. Domain: worship.brandongreen.app, no path. Add it as a second hostname on the existing application (its AUD tag stays the same, so no secret changes) before deploying the move, and remove the old brandongreen.app path from the application once the redirect is live: Access would otherwise answer the old address with its own sign-in page, and the Worker's 301 (sent without any sign-in check) would never be reached.
3. Policy: action Allow, rule Emails = your Gmail address. Nothing else.
4. Login method: One-time PIN only.
5. Session duration: 1 month.
6. Save, then copy two things: the Application Audience (AUD) tag, and your team domain (it looks like `https://<team>.cloudflareaccess.com`). Give them to the agent in the terminal, not in chat or the repo.

### 3. Worker secrets

The agent sets these on the Worker with `wrangler secret put`: ACCESS_TEAM_DOMAIN (the team domain), ACCESS_AUD (the AUD tag) and ALLOWED_EMAILS (your Gmail address; commas separate more than one). They are never stored in the repo.

### 4. The deploy workflow's keys

1. Cloudflare dashboard, My Profile, API Tokens, Create Token, Create Custom Token.
2. Permissions: Account, Workers Scripts, Edit. Account, Workers KV Storage, Edit. Account, Account Settings, Read. Zone, Workers Routes, Edit. Zone, Zone, Read. Nothing for DNS or Access: the `worship.brandongreen.app` custom domain already exists, and a deploy that keeps it needs only Workers Scripts.
3. Resources: this account only, and the brandongreen.app zone only.
4. Set an expiry date (and put a reminder in your calendar to renew it).
5. GitHub repo, Settings, Secrets and variables, Actions, add `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (your account ID, on the dashboard's right-hand side). Also add `PRIVACY_DENYLIST`, the contents of the git-ignored `test/fixtures-private/denylist.txt`, so the workflow's privacy check uses the real list.
6. Optional: make a GitHub environment called `production` with you as a required reviewer, and add `environment: production` to the job in `.github/workflows/deploy-cloudflare.yml`. Every deploy then waits for your approval.

The workflow deploys on every push to main, after the tests and the privacy check pass. It starts working once this branch is merged to main and the secrets above exist; until then deploys are done by hand with `npx wrangler deploy`. Pushes to other branches never deploy.

### Live checks

On 11 December 2026, the private app went live at brandongreen.app/order-of-service-generator (it has since moved to [worship.brandongreen.app](https://worship.brandongreen.app/)), from the feature branch through Wrangler. A separate owner-only Allow policy inherits the application's one-month session and uses One-time PIN. The SSH policy is unchanged.

The first sign-in returned 403 because the browser came back from the Access domain. The [Worker](../worker/index.js) now allows a cross-site top-level GET of the app page to reach JWT validation. The [regression tests](../test/worker/paths.test.js) cover the return from Access, a missing token, and refusal of cross-site API, asset, iframe and POST requests.

Chrome loaded the signed-in form and downloaded a one-page landscape A4 PDF with two copies at desktop width and at 390 px. The console showed no CSP errors. A physical phone, live response headers and session expiry still need separate checks. The local Worker tests checked the headers. Email intake remains in sample mode pending forwarded messages.

- [x] Signed out, the bare path, app page, built script, deep path, hymn list, ping and email endpoints all returned 302 to the same Access application.
- [ ] After the move to worship.brandongreen.app: `https://brandongreen.app/order-of-service-generator/x?a=1` returns 301 to `https://worship.brandongreen.app/x?a=1`, with no sign-in. Other paths on brandongreen.app (for example `/order-of-service-generatorX`) return 404 or, outside the two Worker routes, 522 from the placeholder origin; neither serves the app or any data.
- [x] Cloudflare reports the Worker's `workers.dev` subdomain and preview URLs disabled.
- [ ] Signed in, the app loads and `curl -I https://worship.brandongreen.app/` with your sign-in cookie, or the browser's Network tab, shows `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Cross-Origin-Opener-Policy: same-origin`.
- [ ] Signed in on the phone and on the PC: fill in a service, press Generate PDF, and the PDF downloads. Open the browser console (PC) and confirm there are no Content Security Policy errors. If the PDF fails with a "worker-src" or "script-src" error, tell the agent; the policy needs one more allowance.
- [ ] After the session ends (or after clearing cookies), the app reports being signed out instead of showing an error.

## Part 3: notifications

The ⋮ menu at the top right of the app (worship.brandongreen.app only, never the GitHub Pages copy) has a Notifications item. Each signed-in person can have a notification sent to their phone or computer:

- **When the emails are in**: once the bulletin and the pastor's worship email with the hymns for the coming Sabbath have both arrived. The Worker checks each time it accepts an email.
- **Friday reminder**: at 7:00 am on Friday (AEST or AEDT, each person's choice) if either is still missing.

Each is sent at most once per person per Sabbath. Until the two VAPID secrets below exist, the Worker treats notifications as off: the menu does not appear, the email intake does nothing extra and the Friday check does nothing. Merging the code is safe before these steps.

### 1. Make the push keys (on the PC)

1. In the repo folder run `npm run vapid:keys`. It makes a key pair on the PC (nothing is sent anywhere) and prints two lines, `VAPID_PUBLIC_KEY=...` and `VAPID_PRIVATE_KEY=...`.
2. Keep the terminal open for the next step. Do not save the values in the repo, paste them in chat or screenshot them. If the private key leaks, make a new pair and set both again. Every device then has to turn notifications off and on again.

### 2. Set the secrets

From the repo folder, after `npx wrangler login`:

1. `npx wrangler secret put VAPID_PUBLIC_KEY`, then paste the public value at the prompt.
2. `npx wrangler secret put VAPID_PRIVATE_KEY`, then paste the private value.
3. Optional: `npx wrangler secret put VAPID_SUBJECT` with a contact the push services (Apple, Google, Mozilla) can use about problems, `mailto:` followed by an address, or an `https:` URL. Without it the Worker sends `https://worship.brandongreen.app`. Apple refuses a subject that is not a `mailto:` or `https:` URL.

Each `secret put` takes effect at once on the deployed Worker, with no new deploy. Clear both VAPID secrets (`npx wrangler secret delete ...`) to turn notifications off again.

### 3. Turn on the Friday reminder

In `wrangler.jsonc`, remove the `//` in front of the `"triggers"` line:

```jsonc
"triggers": { "crons": ["0 20 * * THU", "0 21 * * THU"] },
```

Commit and merge it; the deploy picks it up. Cron Triggers run in UTC: Thursday 20:00 UTC is Friday 7:00 am AEDT and Thursday 21:00 UTC is Friday 7:00 am AEST. Each run sends only to the people who chose that zone. The Free plan allows 5 Cron Triggers per account, and these are 2 of them, so the account's other Workers must use no more than 3. If the deploy fails on the crons, that limit is the likely cause. Without the crons, "When the emails are in" still works; only the Friday reminder (and its catch-up described below) does not run.

### 4. Turn it on on a phone

- **iPhone or iPad (iOS or iPadOS 16.4 or later)**: Web Push works only in a web app on the Home Screen ([WebKit blog](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)). In Safari, open worship.brandongreen.app, tap Share, then Add to Home Screen. Open it from the Home Screen, and sign in to Access there if it asks (a Home Screen app may keep its own sign-in, apart from Safari's). Then open ⋮, Notifications, Turn on notifications, and allow the prompt.
- **Android (Chrome), Windows, Mac**: open ⋮, Notifications, Turn on notifications in the browser and allow the prompt.
- Tap **Send test notification** to check. If it says it could not be delivered, turn notifications off and on again on that device.

A person can turn on up to 5 devices. The two choices and the time zone are per person, so changing them on one device changes them on all of that person's devices.

### What it stores and costs

All of it is in the existing `MAIL` KV namespace, on the Free plan:

- `user:<hash>`: one key per person with their choices and devices. The key is a SHA-256 of the sign-in email. The email itself is not stored.
- `sent:<ready|reminder>:<sabbath>:<hash>`: a marker that a notification went out. It expires after 10 days.
- `digest:<hash>`: a small summary of each accepted email (which Sabbath, which hymn slots are filled; no names or text from the body beyond a 120-character subject). It expires after 8 weeks.

An ordinary week writes about 10 KV keys (each accepted email, each notification marker and each settings change), far under the Free plan's 1,000 writes a day. Reading an email for its summary takes a few milliseconds of CPU, and a large bulletin can briefly take more than the Free plan's 10 ms per invocation. Cloudflare allows an occasional overrun ([limits](https://developers.cloudflare.com/workers/platform/limits/)). If a summary still fails, the mail itself is already stored, and the Friday run makes up to 3 missing summaries before it checks. Email received before the VAPID secrets were set is summarised the same way, on the first Friday run.

The Worker logs one line per check (`notify-ready`, `notify-friday`, or `...-error`) without email addresses or push endpoints. `npx wrangler tail` shows them live.

## Part 4: sending the order of service

The Cloudflare copy has a Send button beside Generate PDF (the GitHub Pages copy has none of it). The ⋮ menu's Sending item opens Sending settings, saved on each device: how Send works (From the app, Share from phone, or Both, the default), your name, the reply address (it starts as your sign-in email) and up to 10 recipients. From the app, the browser builds the PDF and the Worker emails it, through Resend, to the list in one email, with Reply-To set to your reply address. Share from phone opens the phone's share sheet with the PDF (a browser that can't share files downloads it instead). Both sends from the app and offers Share too, and shares by itself if the send fails.

### What the Worker needs

- **RESEND_API_KEY** (secret): already set on the Worker. Without it sending stays off: the Send button shares instead and the Sending settings (still in the ⋮ menu, for how Share works) say sending isn't set up.
- **SEND_FROM_LOCAL** and **SEND_FROM_DOMAIN** (vars in `wrangler.jsonc`, not secret): the From address is the two joined with an @, today `worship` at `send.brandongreen.app`, the domain verified in Resend. The email shows as "<your name or sign-in email> via Order of Service". They are two parts so no whole address sits in this public repo; change them in `wrangler.jsonc` (a dashboard edit is overwritten by the next deploy). Either missing also turns sending off.
- **DEFAULT_RECIPIENTS** (secret, optional, yours to set): the recipients a device starts with until it saves a list of its own. Comma-separated. From the project folder on the PC: `npx wrangler secret put DEFAULT_RECIPIENTS`, then paste the addresses (for example `first@example.org,second@example.org`, with the real ones) at the prompt. It is never in the repo; the Worker hands it only to a signed-in allowed user, through `GET /api/me`. A device that has already saved its own list keeps it.

### Limits

The Worker accepts a send only from a signed-in allowed user, on the app's own page (same origin), with 1 to 10 valid recipients, one valid reply address and a PDF of at most 2 MB. Each user can send 20 emails a day (UTC); the count is one small KV key per user per day under `send-count:`, named with a hash of the email, written once per sent email and gone after two days. It never logs an address, a name or the PDF: a failed send logs only Resend's status and error name (`npx wrangler tail` shows them).

### Checks after the deploy

- [ ] On the PC: Sending settings shows your sign-in email as the reply address and, once DEFAULT_RECIPIENTS is set, the two recipients.
- [ ] Send with a list of only your own address: the email arrives with the PDF, the subject reads "Order of Service — Sabbath <date>", and replying goes to your reply address.
- [ ] On the phone: Share from phone opens the share sheet with the PDF; Both sends and offers Share instead.

## Part 5: hymn history

The Cloudflare copy keeps one shared hymn history: for each service date, the songs sung and the slot each was in. Each filled song box shows when that song was last sung before the form's date (amber within 2 weeks, "Already in this service" for a repeat), and an empty song box lists overdue songs and a few never-sung hymns when tapped. The GitHub Pages copy has none of it.

### Where it lives

- One KV key, `hymn-history:v1`, in the existing `MAIL` namespace, with no expiry. It holds only dates, slots, hymn numbers and titles: no keys, no names, nothing about who saved a week.
- `GET /api/history` reads it when the page opens; `PUT /api/history/<YYYY-MM-DD>` replaces one date after a send or share. Both are behind Access. Two saves in the same minute can, rarely, lose one; the next send of that date writes it again.

### The first load

The history from January 2024 to 26 September 2026 came from the Order of Service PDFs in the owner's Gmail. The PDFs, their list, the built `history.json` and the load report stay in `~/hymn-history-load/` on the owner's PC, outside this repo, because the sheets name church members. To rebuild from that folder: `npm run history:build -- <folder> [--existing <current.json>]` (dates already in the existing file win).

### Back up and restore (from the PC)

- Back up: `npx wrangler kv key get hymn-history:v1 --binding MAIL --remote > ~/hymn-history-load/backup-<date>.json`
- Restore: `npx wrangler kv key put hymn-history:v1 --binding MAIL --remote --path ~/hymn-history-load/<file>.json`

Never put either file in this repo.

## Inspecting what the Worker stored (from the PC)

After `npx wrangler login` on the PC, these read the Worker's storage without opening the dashboard:

- List the spike captures: `npx wrangler kv key list --binding MAIL --remote --prefix spike:`
- Save one as a file (keep it in the git-ignored `test/fixtures-private/`): `npx wrangler kv key get "<key>" --binding MAIL --remote > test/fixtures-private/<name>.eml`
- List genuine mail once verified mode is on: `npx wrangler kv key list --binding MAIL --remote --prefix mail:`
- Watch the Worker's log lines live (rejection reasons, spike header summaries): `npx wrangler tail`
- List who has notifications on (hashes only) and the markers sent: `npx wrangler kv key list --binding MAIL --remote --prefix user:` and `--prefix sent:`
- Count the services in the hymn history: `npx wrangler kv key get hymn-history:v1 --binding MAIL --remote | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(Object.keys(JSON.parse(s).services).length))"`

Treat sample logs and KV metadata as private. The [sample handler](../worker/index.js) records the full From address. Keep those records out of the public repository.
