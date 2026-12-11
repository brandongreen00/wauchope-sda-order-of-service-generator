---
title: "feat: Email-prefilled Order of Service on Cloudflare"
type: feat
status: active
date: 2026-12-11
origin: docs/brainstorms/2026-12-11-order-of-service-email-prefill-requirements.md
deepened: 2026-12-11
---

# feat: Email-prefilled Order of Service on Cloudflare

## Overview

This adds a private copy of the generator at `brandongreen.app/order-of-service-generator` that opens with the form already filled in from two weekly emails:
- the bulletin's roster;
- the pastor's hymns and children's story.

One Cloudflare Worker on the free plan does three jobs:
- it serves the app;
- it receives the forwarded emails, checks that they are genuine and keeps them for 8 weeks;
- it hands them to the signed-in browser.

The browser reads the emails and fills the form. The PDF is built on the device exactly as today. The public GitHub Pages copy keeps working from the same code, with no prefill.

## Problem Frame

Each week the owner types the roster and hymns into the generator by hand, although they already arrive by email (see origin: docs/brainstorms/2026-12-11-order-of-service-email-prefill-requirements.md). The owner decided the following:
- Gmail forwards only the two senders to Cloudflare, and nothing logs in to Gmail.
- Hosting is on Cloudflare's free tier, with no Raspberry Pi.
- Cloudflare Access protects the copy with an email allow-list.
- The public repo and the GitHub Pages backup stay.

## Requirements Trace

- R1, R4, R5 — Gmail filter-forwards the two senders, the owner can hand-forward, and no Google credentials are stored anywhere (Units 3, 8, 11).
- R2, R3 — The intake accepts only signed mail from the allowed senders, at a random address kept out of the repo, and keeps it for 8 weeks (Units 3, 8).
- R6–R8 — Bulletin roster mapping, the NEXT WEEK fallback, and placeholders copied and flagged (Units 5, 7).
- R9–R13 — Selecting the pastor's worship email, the three hymn slots, hymnal matching, "to be chosen", and the children's story (Units 6, 7).
- R14, R15, R17, R18 — The path on brandongreen.app, auto-fill on open, empty start, the PDF unchanged, and prefill never blocking (Units 2, 4, 9, 10).
- R16, R23 — Phone-friendly summary and inline flags, and text-only rendering of email content with a strict content security policy (Units 4, 10).
- R19, R20 — Access on the path, a Worker-side token check on every request, workers.dev and preview addresses off, a one-time PIN, and month-long sessions (Units 4, 8, 11).
- R21, R22 — The GitHub Pages backup from the same code, and a public repo with no private data (Units 1, 2, 11).
- Success criteria — the two-minute Thursday flow, correct roster on 5 sample bulletins, nothing wrong without a flag on 6 sample pastor emails, $0 cost, and no access around the sign-in (Units 1, 5–7, 11).

## Scope Boundaries

- No Raspberry Pi, no Gmail API and no AI model (see origin).
- No change to the PDF layout or content. One fix is in scope: the filename year will come from the Sabbath date.
- No prefill for the Invocational hymn, Praise & Worship songs, the Kids Song, or any key or modulation.
- No history of past orders of service, and no emailing or sharing the PDF.
- No backfill of emails from before setup.
- No "check for new emails" button. A reload re-reads the emails under the merge rule in Unit 9.
- No cross-device draft sync. The draft lives on one device.

### Deferred to Separate Tasks

- Writing up the email-verification and Workers lessons with `/ce-compound` once this is live.

## Context & Research

### Relevant Code and Patterns

- `src/App.jsx`
  - All form state sits in one `useState(DEFAULT_STATE)`, and sections replace whole slices through `onChange`.
  - DEFAULT_STATE holds last May's demo values.
  - The PDF filename uses `new Date().getFullYear()`.
- `src/components/*Section.jsx` are controlled components that take `value`/`onChange`. New flag display takes a `flags` prop in the same style.
- `src/components/HymnSearchInput.jsx`
  - It loads `${import.meta.env.BASE_URL}hymns.json` once.
  - It builds a number→hymn map and a Fuse index (title, threshold 0.3).
  - A valid number overwrites the title.
  - Unit 6 moves the loading into a shared module.
- `src/pdf/OrderOfServicePDF.jsx` renders safely from an empty but well-shaped state. It needs objects for `date`, `people`, `classes`, `kidsSong` and each `hymns.*`, and an array for `praiseWorship`. `childrensStory` prints unless it is explicitly `false`.
- `public/hymns.json`
  - It has 695 entries `{number, title}`, numbered 1–695 with no gaps.
  - 13 titles appear twice (e.g. "Holy, Holy, Holy" 73/661, "Just As I Am" 313/314).
  - 20 titles contain U+2019.
- `vite.config.js` hard-codes the Pages `base`. Only `HymnSearchInput` and the PDF font loader use `BASE_URL`, so changing `base` per build needs no other code changes.
- `src/styles.css` is plain CSS with variables (`--muted`, `--accent`, `--danger`) and BEM-ish names, with breakpoints at 720 px and 380 px. `.toggle-row__hint` is the closest pattern for flag text.
- There is no test framework, linter or test file today. `scripts/preview-pdf.mjs` renders the PDF in Node via `FONT_BASE_OVERRIDE`.

### Institutional Learnings

- None. This repo and its siblings have no `docs/solutions/` entries on these topics.

### External References

- Workers static assets: `assets.base_path` (Wrangler 4.148+) serves `dist/` under a URL prefix, and `run_worker_first` sends chosen paths to the Worker first. developers.cloudflare.com/workers/static-assets/routing/advanced/serving-a-subdirectory/
- A Worker route on the bare apex needs a proxied DNS record; `AAAA 100::` is the usual placeholder. Route patterns support only `*`. developers.cloudflare.com/workers/configuration/routing/routes/
- `workers_dev: false` and `preview_urls: false` both need setting. developers.cloudflare.com/workers/configuration/previews/
- Access JWT:
  - the Worker reads the `Cf-Access-Jwt-Assertion` header;
  - it verifies against the team certs URL with `jose`'s `createRemoteJWKSet`;
  - it checks issuer and audience.

  developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- Email Workers:
  - `message.from` is the envelope sender and `raw` is a single-use stream.
  - `forward()` sends only to verified destinations, and inbound mail is limited to 25 MiB.
  - Email Routing rejects mail that fails both SPF and DKIM, honours DMARC policy, and adds `Authentication-Results: mx.cloudflare.net; …`.
  - The docs say to parse `raw` and trust only the first such field.

  developers.cloudflare.com/email-routing/email-workers/ and /email-routing/postmaster/
- Whether the free plan's 10 ms CPU limit applies to email handlers is not confirmed; waiting on I/O does not count. developers.cloudflare.com/email-routing/limits/
- KV free plan:
  - per day: 100k reads, 1k writes, 1k lists and 1k deletes;
  - values up to 25 MiB and metadata up to 1 KiB;
  - `expirationTtl` has no documented maximum.

  developers.cloudflare.com/kv/platform/limits/
- Deploy: `cloudflare/wrangler-action` v4 (Wrangler 4.x), `wrangler.jsonc`, and the account ID as a secret. developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/
- Gmail filter-forwarding relays the original message unchanged, so the original DKIM signature should still verify. It rewrites the envelope sender to `owner+caf_=…@gmail.com` and adds Google ARC headers. This is from prior knowledge, not confirmed in docs; Unit 3 confirms it on real mail.
- `postal-mime` parses MIME in the browser. `DOMParser.parseFromString(…, 'text/html')` returns an inert document: scripts don't run and resources don't load.

## Key Technical Decisions

- **One Worker does everything** (assets, API and email intake), with one KV namespace. That gives one deploy, one set of secrets, and a KV binding that needs no API token.
- **The Worker stores the raw email and the browser reads it.**
  - Parsing a 150 KB MIME message in the Worker risks the free 10 ms CPU limit. Header checks plus a KV write are cheap and mostly I/O.
  - Browser parsing also lets the readers change without redeploying the Worker, and be unit-tested against fixtures.
  - *Rejected:* storing only the extracted fields. That would put CPU-heavy parsing in the Worker, and lose the source lines R16 shows.
  - *Refinement of R23:* the stored copy is the raw email, which is private, sits behind Access, is size-capped and expires. "Plain text before it is shown" holds absolutely.
- **Trust rule for incoming mail.** Unit 3's spike confirms each part. In order:
  1. The recipient is the random address, which lives only in Cloudflare.
  2. Exactly one `From` header holding exactly one address, extracted with a real address parser. Display names are ignored, the domain is compared case-insensitively, and the local part exactly. The match is on the header From, not the envelope, which Gmail rewrites.
  3. The first `Authentication-Results` field has authserv-id exactly `mx.cloudflare.net` and shows `dkim=pass` for a signing domain (`header.d`) on that class's allow-list.
     - DMARC is recorded but not required. MailerLite may sign with its own domain, which doesn't align with the From address, and Gmail's forwarding breaks SPF alignment.
     - `bestguesspass`, `temperror`, `neutral` and `none` count as failures.
     - ARC results are never trusted.
  4. The sender class is one of:
     - *bulletin* — the bulletin address, signed by an allow-listed MailerLite signing domain;
     - *pastor* — the pastor's address, signed by the church domain;
     - *forward* — the owner's Gmail, signed by gmail.com; the browser decides what it contains;
     - *Gmail confirmation* — `forwarding-noreply@google.com`, signed by google.com, with a subject matching Gmail's confirmation pattern and at most 3 a day. It is forwarded to the owner and never stored.

  - *Threat model:* a stranger needs the random address *and* a mailbox that can produce a passing signature from the allowed signing domain with the exact From address. The *forward* class relies on the owner's Gmail account security.
  - The MailerLite sending domain is shared by all MailerLite customers. The exact local part is derived from the church's own verified sender address, and the random address sits in front, which together cover that risk (Risks table).
  - *Decision gate* (Unit 3, at least one genuine message of each class):
    - **Every class** shows Cloudflare's `dkim=pass` with an identifiable `header.d` on its allow-list: Unit 8 uses Cloudflare's header.
    - **Any class** lacks that, but the original signature is still in the forwarded message: Unit 8 verifies DKIM itself (WebCrypto plus DNS-over-HTTPS) for all classes, with the same allow-lists.
    - **Originals no longer verify at all** after Gmail's forwarding: stop and bring it back to the owner. The options are trusting Google's ARC seal, or the random address alone. Both are weaker, and the choice is the owner's.
- **Exact routes, and the Worker checks the sign-in token everywhere.**
  - Two routes: `brandongreen.app/order-of-service-generator` (redirects to the trailing slash) and `brandongreen.app/order-of-service-generator/*`. A proxied placeholder `AAAA 100::` sits on the apex.
  - `assets.base_path` is `/order-of-service-generator`, and `run_worker_first` covers the whole prefix.
  - The Worker therefore validates the Access JWT before serving any asset or API response. If the Access app were ever misconfigured, the copy fails closed.
  - Free-tier request counts are far below the limits.
  - *Fallback* if `base_path` misbehaves: build into `dist-cf/order-of-service-generator/`.
- **JWT validation** with `jose`:
  - RS256 only;
  - `exp`, `iss` (the team URL) and `aud` (the app tag) required;
  - 60 s of clock tolerance;
  - the `email` claim must be on an allow-list kept as a Worker secret, matching the Access policy;
  - the token is read only from the `Cf-Access-Jwt-Assertion` header.
- **Two builds from one source.**
  - `build` is the Pages build: Pages base, prefill compiled out.
  - `build:cf` uses base `/order-of-service-generator/`, a prefill flag and `outDir: dist-cf`.
  - The prefill code loads by dynamic `import()` behind the build-time constant, so the Pages bundle ships no API calls, `postal-mime` or prefill readers.
  - *Rejected:* a runtime probe. It would make the public copy call a missing API.
- **Every copy starts empty** (resolves the review's empty-start item). The sample data goes from both builds, and R21 reads as "as today, except it starts empty".
- **Draft and merge state** live in a `usePrefillDraft` hook (`src/prefill/draft.js`) that owns `{form, prefilled, flags}`.
  - `App` keeps passing `state`/`setState` to `OrderForm`, plus one `flags` prop.
  - Prefill is applied through a pure `merge(form, prefilled, incoming) → {form, prefilled, flags}` inside one functional `setState`, so typing during "Loading" can't race it.
  - `prefilled` records which paths prefill has filled, and with what.
  - **Prefill fills a field only if it is empty and has never been prefilled in this draft. It never overwrites.** A value the owner has checked can't change under them, and a field they deliberately cleared stays clear.
  - If a newer email gives a different value for a filled field, the field keeps its value. A suggestion appears under it, e.g. "Newer email says #305 Trust and Obey — Apply", with a line in the summary. Tapping Apply is the only way an email changes a filled field.
  - A flag clears when its field's value changes, or when the owner taps "Looks right" (Unit 10). Section handlers don't need to change.
  - **The draft is saved in `localStorage`:**
    - only form values, prefilled values and flag kinds, never raw email text or quoted source lines;
    - keyed by build and Sabbath date;
    - past Sabbaths are deleted, and any draft older than 14 days;
    - a "Clear saved draft" control (Unit 10) removes it.
  - The draft is kept, rather than dropped as a simplification, for two reasons:
    - phone browsers often reload a tab after the owner switches apps;
    - the sign-in navigation reloads the page.

    It is therefore not deleted when sign-out is detected.
  - *Rejected:* `sessionStorage`, which a sign-in navigation can lose on some phones, and a server-side draft, which is more infrastructure than the problem needs.
- **Hymn slots and field paths.** Prefill owns only `hymns.<slot>.number` and `hymns.<slot>.title`, as one unit. It never touches `key` or `modulation`, and never touches `invocational`, `praiseWorship` or `kidsSong`.

  | Email says | Form slot |
  |---|---|
  | "Opening" / "Hymn 1" / first listed | `hymns.postOffering` (printed as the first "Hymn:") |
  | "Before the sermon" / "Hymn 2" / second listed | `hymns.beforeSermon` |
  | "Closing" / "Hymn 3" / third listed | `hymns.closing` |

- **The API answers in JSON and never redirects.**
  - Endpoints:
    - `GET …/api/ping` returns `{ok: true}`;
    - `GET …/api/emails` returns metadata from the last 21 days, with no client-supplied prefix or cursor;
    - `GET …/api/emails/<id>` returns raw bytes, where `id` must be 64 lowercase hex characters.
  - Every API response carries `Cache-Control: no-store` and `Cross-Origin-Resource-Policy: same-origin`.
  - Raw responses also carry `Content-Disposition: attachment`, `nosniff` and `Content-Security-Policy: sandbox; default-src 'none'`.
  - Requests with `Sec-Fetch-Site: cross-site` are refused, and no CORS headers are sent.
  - The browser treats an `opaqueredirect`, 401/403, non-JSON or a failed ping as "signed out". Access answers expired sessions with a redirect before the Worker runs.
- **Rules only, no AI model.** The six sample formats plus the hymnal list are enough. Workers AI stays a documented fallback.
- **Tests run in plain Vitest** (happy-dom for `DOMParser`), with Worker logic in pure functions tested against fake message and KV objects. Inertness and the CSP are confirmed in a real browser in Unit 4.

## Open Questions

### Resolved During Planning

- *How is the path served on the bare domain?* Exact routes plus `assets.base_path`, `run_worker_first` on the whole prefix, and a proxied placeholder record.
- *Where are the emails read?* In the browser. The Worker only checks headers and stores.
- *How does Gmail's forwarding confirmation reach the owner?* The Worker forwards it, subject-checked and rate-capped, to the owner's verified Email Routing destination. There's no loop, because the Gmail filter matches only the two senders.
- *How is genuine mail told apart?* By the trust rule above, with a measurable decision gate for the DKIM fallback.
- *Rules or AI?* Rules.
- *Date edge cases.*
  - Everything uses Australia/Sydney through `Intl`.
  - The "coming Sabbath" is today if it is Saturday, otherwise next Saturday.
  - The filename year comes from the Sabbath date.
- *App states (review item).* The state table in Unit 10.
- *Empty start versus the backup copy (review item).* Both start empty.
- *Hymn title rule (review item).*
  - **Number given and between 1 and 695:** fill the hymnal title, with no flag when the email's own title (if any) matches after normalising. Normalising means case, punctuation, apostrophes and a leading "The/A"; either title may also be a prefix of the other. Otherwise flag "email says '…'".
  - **Number outside 1–695:** keep the email's text as the title with no number, and flag it.
  - **Title only, exact normalised match to one hymn:** fill it with no flag.
  - **Title only, matching a title that appears twice:** fill the lower number and flag "two hymns share this title (#a, #b)".
  - **Title only, close Fuse match:** fill the best match and flag "best guess for '…'".
  - **No match:** the title as written, no number, flag "not in the hymnal".
  - **Never** fill from a fuzzy match without a flag.
- *Which store?*
  - KV under `mail:<sha256 hex of Message-ID>` (or of the raw bytes if there's no Message-ID), so repeats overwrite.
  - Metadata holds the class, received time, a truncated subject and the Date header. The TTL is 4,838,400 s (8 weeks).
  - Mail over 5 MB is rejected at intake.
  - **Rejected mail is not stored.** The Worker writes one Workers Logs line per rejection with the reason and the From domain, never the recipient or the body. Spam to the address therefore can't use up the free 1,000 KV writes a day.
  - **If reading the email or writing to KV fails, the handler throws.** Email Routing then reports a delivery failure and Gmail bounces to the owner, so a failure is visible rather than silent.

### Deferred to Implementation

- **Real forwarded mail (Unit 3 spike, decision gate above).** Three things to see on real mail:
  - Cloudflare's actual `Authentication-Results` for each class;
  - the real signing domains;
  - the header order when the message already carries a forged `Authentication-Results`.
- Email-handler CPU time on a 150 KB message (Unit 3, from Workers Logs).
- **Live Cloudflare behaviour (Unit 4 shell).** How `assets.base_path` behaves with exact routes and `run_worker_first`, and whether `public/_headers` applies under `base_path`. Setting CSP headers from the Worker is the fallback.
- **The CSP needed by `@react-pdf/renderer` (Unit 4 shell).**
  - Script and worker allowances: possibly `'wasm-unsafe-eval'`, `blob:` and `worker-src`.
  - Whether `style-src 'self'` suffices, because React's style props use the CSSOM.
  - Keep `script-src` strict.
- The Fuse threshold for "close match", tuned on the sample titles.
- The exact response Access gives a same-origin fetch after expiry (Unit 4 shell).
- The exact minimal API-token permissions for `wrangler deploy`, recorded after the first deploy.

## Output Structure

    wrangler.jsonc
    worker/
      index.js            # fetch + email entry points, path guard
      intake.js           # trust rule, storage, confirmation forward
      headers.js          # raw header block, From, Authentication-Results
      access.js           # Access JWT verification
      api.js              # ping, list, raw
    src/prefill/
      sabbath.js          # coming Sabbath (Sydney), date fields, year
      mime.js             # postal-mime + inert HTML -> text lines
      bulletin.js         # roster reader
      hymnal.js           # catalogue loader + pure matcher
      pastor.js           # worship-email reader
      assemble.js         # selection, classification of forwards, flags, notices
      client.js           # API calls, signed-out detection
      draft.js            # usePrefillDraft, merge, localStorage
    src/data/emptyState.js
    src/components/PrefillSummary.jsx
    src/components/FieldFlag.jsx
    public/_headers
    test/
      fixtures/{bulletins,pastor,forwarded,rejected}/*.eml   # anonymised, headers too
      prefill/*.test.js
      worker/*.test.js
    scripts/check-privacy.mjs
    docs/cloudflare-setup.md
    .github/workflows/test.yml
    .github/workflows/deploy-cloudflare.yml

## High-Level Technical Design

> *This illustrates the intended approach and is directional guidance for review, not implementation specification. The implementing agent should treat it as context, not code to reproduce.*

```mermaid
sequenceDiagram
  participant G as Owner's Gmail
  participant ER as Cloudflare Email Routing
  participant W as Worker (email + fetch)
  participant KV as KV (raw mail, 8 weeks)
  participant AC as Cloudflare Access
  participant B as Browser app

  G->>ER: filter-forward (bulletin / pastor) or hand-forward
  ER->>W: email(message) — adds Authentication-Results
  W->>W: random address? one From? allowed sender? first A-R dkim=pass from an allowed domain?
  alt wrong recipient
    W-->>ER: setReject (nothing stored or logged)
  else Gmail forwarding confirmation (subject + daily cap)
    W->>G: forward() to owner's verified address (not stored)
  else genuine (≤ 5 MB)
    W->>KV: put mail:<id> raw + metadata, TTL 8 weeks (throws on failure → Gmail bounce)
  else anything else
    W->>W: Workers Logs line: reason + From domain (nothing stored)
  end
  B->>AC: open /order-of-service-generator/ (sign-in once a month)
  AC->>W: any request under the prefix (+ Cf-Access-Jwt-Assertion)
  W->>W: verify JWT (RS256, iss, aud, exp, email allow-list)
  W-->>B: assets / ping / email list JSON / raw bytes (sandboxed)
  B->>B: parse → choose → fill empty fields, suggest newer values → flags + summary
  B->>B: PDF built on the device (unchanged)
```

Prefill decision for each field:

| Situation | Field gets | Flag |
|---|---|---|
| This week's bulletin present | Its THIS WEEK value | Only for placeholders (TBA, "Musicians", empty) |
| Only last week's bulletin | Its NEXT WEEK value | "From last week's bulletin — may change" on each of the 7 fields |
| No usable bulletin | Empty | Summary: "No bulletin for 19 Dec yet" |
| Hymn slot "to be chosen" | Empty | "To be chosen by the music team" (informational) |
| Story declined | Switch off | "Email says no children's story unless someone offers" |
| Story not mentioned | Switch on | "Children's story not mentioned — check" |
| Field already filled (by the owner or an earlier prefill) | Unchanged | A differing newer value shows as an "Apply" suggestion |

## Implementation Units

```mermaid
flowchart TB
  U1[U1 Tests, fixtures, privacy check] --> U2[U2 Two builds + empty start]
  U2 --> U4[U4 Deployed shell behind Access]
  U3[U3 Email intake spike] --> U8[U8 Worker: intake + API]
  U4 --> U8
  U1 --> U5[U5 Sabbath, MIME, bulletin reader]
  U2 --> U5
  U1 --> U6[U6 Hymnal + pastor reader]
  U5 -. line normalisation .-> U6
  U5 --> U7[U7 Prefill assembly]
  U6 --> U7
  U7 --> U9[U9 Draft, merge, client]
  U2 --> U9
  U9 --> U10[U10 Summary, flags, states UI]
  U8 --> U11[U11 Go-live]
  U10 --> U11
```

U3 and U4 need the owner in the Cloudflare and Gmail dashboards. U1, U2, U5, U6 and U7 don't, and can run while the owner does them.

### Releases

The owner gets value from the roster first, and the hymns follow.

- **Release 1: roster prefill live.**
  - Units 1–5, then Units 7–10 limited to the bulletin path, then Unit 11's live checks for the roster.
  - The first real Wednesday bulletin should fill AV, pianist, song team and the four classes on the owner's phone.
  - This also proves the riskiest Cloudflare parts (the forwarding trust rule, Access on the path, the CSP with the PDF) on real use.
- **Release 2: hymns and children's story.**
  - Unit 6, plus the worship parts of Unit 7 and the hymn and story flags in Unit 10, then Unit 11's live checks again on a real worship email.
  - Unit 6 can be built any time; it just doesn't ship until Release 2.

### Phase 1 — Foundations and early risk

- [ ] **Unit 1: Test harness, anonymised fixtures and privacy check**

**Goal:** Set up testing and safe sample emails before any reader is written.

**Requirements:** R22, success criteria (5 bulletins, 6 pastor emails).

**Dependencies:** None.

**Files:**
- Modify: `package.json` (Vitest, happy-dom, `@testing-library/react` and `@testing-library/jest-dom` dev dependencies; `test`, `check:privacy` scripts), `.gitignore` (`test/fixtures-private/`, `dist-cf/`, `.dev.vars`, `.wrangler/`)
- Create: `vitest.config.js`, `test/fixtures/bulletins/*.eml` (5), `test/fixtures/pastor/*.eml` (6), `test/fixtures/forwarded/*.eml` (an owner hand-forward inline and as an attachment), `test/fixtures/rejected/*.eml`, `test/fixtures/README.md`, `scripts/check-privacy.mjs`, `.github/workflows/test.yml`
- Test: `test/privacy.test.js`

**Approach:**
- **Bulletin fixtures:** the real HTML bodies of the 5 sample bulletins with every person's name invented. Keep every quirk:
  - NBSPs and `&amp;`;
  - the colon inside or outside `<strong>`;
  - empty `<strong></strong>`;
  - "Studio/Visual" and U+2019;
  - the split "Back Adult Class Leader";
  - CRLF line endings.
- **Pastor fixtures:** the six formats from the origin appendix, anonymised.
- **Anonymise the headers wholesale too.** Use invented `example.org`/`example.com` addresses and Message-IDs, and no real `Received`, `DKIM-Signature` or `Authentication-Results` values, IPs or MailerLite tracking links.
- Real raw mail captured in Unit 3 goes only into the git-ignored `test/fixtures-private/`. An optional test run covers it when that folder exists.
- **`check-privacy` fails on any of:**
  - an email address outside `example.*` domains in tracked files;
  - any `.eml` outside `test/fixtures/`;
  - the configured real sender domains and church tokens, supplied by CI secrets on `main`. On fork PRs, where secrets aren't available, it runs the generic checks and prints a notice.
- **`test.yml`:**
  - Runs on pull requests and on pushes to `main`.
  - `permissions: contents: read`, no secrets on PRs.
  - Never uses `pull_request_target`.
  - Includes `npm audit --audit-level=high`.

**Patterns to follow:** The repo's single-quote, semicolon, ESM style. Tests under `test/` mirror the `src/prefill/` and `worker/` names.

**Test scenarios:**
- Happy path: `check-privacy` passes on the clean tree.
- Error path: a tracked file containing an address on a non-example domain fails the check and names the file.
- Error path: an `.eml` placed under `src/` fails the check.
- Edge case: example-domain addresses in fixtures pass.

**Verification:** `npm test` and the privacy check run green on a PR.

- [ ] **Unit 2: Two builds and empty start**

**Goal:** Make one codebase build both copies, and remove the demo data, before anything is deployed.

**Requirements:** R15, R17, R21, R22.

**Dependencies:** Unit 1.

**Files:**
- Modify: `vite.config.js` (base and `outDir` by mode; a prefill constant), `package.json` (`build`, `build:cf` scripts), `src/App.jsx` (empty state; filename year from the Sabbath), `.github/workflows/deploy.yml` (tests and the privacy check before the Pages build)
- Create: `src/data/emptyState.js`, `src/prefill/sabbath.js` (only the coming-Sabbath and date-field helpers here; Unit 5 extends them)
- Test: `test/pdf-empty.test.js`, `test/build-variants.test.js`, `test/prefill/sabbath.test.js`

**Approach:**
- The `cf` mode sets base `/order-of-service-generator/`, `outDir: dist-cf` and the prefill constant. Default mode keeps the Pages base with the constant off.
- **The empty state:**
  - date fields set to the coming Sabbath in Sydney time;
  - every text field empty;
  - hymns and the Kids Song as empty song objects;
  - one blank Praise & Worship row;
  - `childrensStory: true`.

**Test scenarios:**
- Happy path: the empty state renders a PDF in Node without throwing.
- Edge case, sabbath:
  - Fri 23:30 Sydney gives the next day;
  - Sat 00:10 and Sat 22:00 Sydney give today;
  - Sunday gives the coming Saturday;
  - both DST changeover weekends work;
  - a UTC device clock still gives Sydney's answer;
  - on 30 Dec, a Sabbath of 2 Jan gives the next year for the filename.
- Integration: the `cf` build references assets under `/order-of-service-generator/`, and the default build under the Pages base.
- Integration: the default (Pages) bundle contains no `/api/` string and no `postal-mime` code.

**Verification:** Both builds succeed, and the Pages build behaves as today apart from starting empty.

- [ ] **Unit 3: Email intake spike and Cloudflare email setup**

**Goal:** Get real forwarded mail into KV and see what Cloudflare reports about it, before the trust rule is coded.

**Requirements:** R1, R2, R5 (de-risking).

**Dependencies:** The owner's steps in the Cloudflare dashboard and Gmail.

**Files:**
- Create: `wrangler.jsonc` (Worker name, KV binding, observability on, `workers_dev: false`, `preview_urls: false`, no routes yet), `worker/index.js` (email handler only for now), `worker/headers.js`, `docs/cloudflare-setup.md` (part 1: email)
- Modify: `package.json` (`wrangler` dev dependency)
- Test: `test/worker/headers.test.js`

**Approach:**
- **The spike handler:**
  1. Rejects any recipient but the secret address.
  2. Forwards Google's confirmation email to the owner.
  3. Stores everything else raw under `spike:<time>` with a 7-day TTL.
  4. Logs From, the envelope sender, every `Authentication-Results` in order, every `DKIM-Signature` `d=` and the raw size. It never logs the recipient address.
- **The spike is deployed by hand from the PC with Wrangler:**
  - the owner signs in once in the browser;
  - the KV namespace is created; its ID isn't secret and goes in `wrangler.jsonc`;
  - the secrets are set (address, owner);
  - the Worker is deployed.

  The GitHub deploy workflow arrives in Unit 4.
- **Owner steps** (written in `docs/cloudflare-setup.md` with the secret address kept out of the doc):
  - Turn on Email Routing for brandongreen.app and verify the owner's Gmail as a destination.
  - Create a long random custom address with a "Send to Worker" rule, set the catch-all to drop, and add the address as a Worker secret.
  - In Gmail, add the forwarding address, confirm it (the Worker forwards the code), then create the filter for the two senders.
  - Hand-forward the latest bulletin and pastor email (inline and as attachment).
  - From another mailbox, send one message with a forged `Authentication-Results: mx.cloudflare.net; dkim=pass; dmarc=pass` header and the pastor's address in From.
- **Record in the setup doc:**
  - per class, the Authentication-Results seen and the signing domains;
  - the header order with the forged message;
  - the CPU time;
  - the decision-gate outcome: one of its three branches.
- Copy the real raw messages to `test/fixtures-private/`, then delete the `spike:` keys.
- **Rotation steps** for a leaked address go in the doc: make a new address, update the Gmail forwarding and the Worker secret, delete the old rule.

**Patterns to follow:** The Email Workers runtime API. Parse only the header block of `raw`, up to the first blank line.

**Test scenarios:**
- Happy path: a fixture header block yields the first Authentication-Results with authserv-id exactly `mx.cloudflare.net` and its `dmarc=` and `dkim=` results (with `header.d`).
- Edge case: a second `Authentication-Results: mx.cloudflare.net; dkim=pass` lower down is ignored.
- Edge case: an authserv-id of `mx.cloudflare.net.evil` doesn't match.
- Edge case: folded header lines, comments inside the field, and mixed-case names parse.
- Edge case: two `From` headers, or one From holding two addresses, are reported as invalid.
- Edge case: `"pastor@church.example.org" <attacker@evil.example.net>` gives the address `attacker@evil.example.net`.

**Verification:** One genuine message of each class is in KV, and the setup doc records the observed headers and the decision-gate outcome.

- [ ] **Unit 4: Deployed shell behind Access**

**Goal:** Prove the Cloudflare path, the sign-in, the headers and PDF generation under the CSP early, with the real build.

**Requirements:** R14, R19, R20, R23 (CSP).

**Dependencies:** Unit 2. The owner's Access and DNS steps.

**Files:**
- Modify: `wrangler.jsonc` (the two exact routes, `assets` with `directory: dist-cf`, `base_path`, `run_worker_first` for the whole prefix), `worker/index.js` (path guard, JWT check, `ping`, asset pass-through), `docs/cloudflare-setup.md` (part 2: DNS, Access, secrets, deploy)
- Create: `worker/access.js`, `public/_headers`, `.github/workflows/deploy-cloudflare.yml`
- Modify: `package.json` (`jose`)
- Test: `test/worker/access.test.js`, `test/worker/paths.test.js`

**Approach:**
- **Path guard:**
  - The bare path redirects to `/order-of-service-generator/`.
  - Anything not exactly under the prefix returns 404 before any other work, after normalising `%2e`, `%2f`, `..` and `//`.
  - Then the JWT check runs. Then the request goes to assets or the API.
- **Headers:** `public/_headers` (or the Worker, if `_headers` doesn't apply under `base_path`) sets:
  - CSP: `default-src 'self'`, `script-src 'self'`, `connect-src 'self'`, `img-src 'self' data: blob:`, `font-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'none'`, `frame-ancestors 'none'`, plus whatever PDF generation proves it needs;
  - `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`;
  - `Cross-Origin-Opener-Policy: same-origin`.
- **Deploy workflow:**
  - Runs on a push to `main` and on manual dispatch only, with `permissions: contents: read`.
  - Runs tests and the privacy check, then `build:cf`, then `cloudflare/wrangler-action` pinned to a commit SHA.
  - `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` come from repo secrets.
  - Worker secrets are set once by the owner with `wrangler secret put` and never live in `vars`.
  - A required-approval `production` environment is optional; the owner decides (see the supply-chain row in Risks & Dependencies).
- **Owner steps:**
  - Create the API token, scoped to this account and the brandongreen.app zone (Workers Scripts, Workers Routes, KV), with an expiry and without DNS or Access permissions. Add the repo secrets.
  - Add the proxied `AAAA 100::` apex record.
  - Create the Access self-hosted app:
    - for `brandongreen.app/order-of-service-generator`, in the existing Zero Trust team;
    - with one-time PIN login and an Allow policy for the owner's email;
    - with a 1-month session.
  - Set the Worker secrets: team domain, AUD, email allow-list.

**Test scenarios:**
- Error path, JWT:
  - a missing header gives 401 JSON;
  - an unknown signing key gives 401;
  - an `alg` of `none` or `HS256` gives 401;
  - the wrong audience gives 401;
  - an expired token gives 401;
  - the right audience with an email not on the allow-list gives 401;
  - a valid token gives 200.
- Edge case: an unknown `kid` triggers at most one JWKS refresh.
- Error path, paths:
  - `/order-of-service-generatorX`, `/order-of-service-generator-old`, `/order-of-service-generator/%2e%2e/x` and `//order-of-service-generator/` all give 404;
  - the bare path gives a redirect to the trailing slash.
- Error path: `Sec-Fetch-Site: cross-site` on `/api/ping` gives 403.
- Integration, live (recorded in the setup doc):
  - signed out, the app page, a static asset, a deep path and `/api/ping` all lead to the Access login;
  - the workers.dev and preview addresses don't exist;
  - `curl -I` shows the CSP and other headers on the HTML;
  - after the session expires, the app detects "signed out".
- Integration, live: "Generate PDF" works under the CSP on the phone and the PC, and the console shows no CSP violations.

**Verification:** The current app (empty start, no prefill) runs at the real URL behind Access with the strict headers, and the PDF downloads.

### Phase 2 — Readers (browser, pure functions)

- [ ] **Unit 5: MIME-to-text and the bulletin reader**

**Goal:** Turn a raw bulletin email into the seven roster fields for THIS WEEK and NEXT WEEK, with their dates.

**Requirements:** R6, R7, R8, R23.

**Dependencies:** Unit 1. `sabbath.js` from Unit 2.

**Files:**
- Create: `src/prefill/mime.js`, `src/prefill/bulletin.js`
- Modify: `src/prefill/sabbath.js` (date parsing), `package.json` (`postal-mime`)
- Test: `test/prefill/mime.test.js`, `test/prefill/bulletin.test.js`, `test/prefill/sabbath.test.js`

**Approach:**
- **`sabbath.js`** gains date parsing: "December 12th", "12 December", "DEC 05", "26th September 2026", against a reference year. December→January rolls over.
- **`mime.js`:**
  - postal-mime parses the message, with nesting depth 2 and 10 attachments at most.
  - A `message/rfc822` attachment (hand-forward as attachment) is parsed in place of the outer message.
  - HTML goes through `DOMParser` into an inert document. Its nodes never enter the live DOM.
  - `script`, `style`, `head` and hidden preheaders are dropped. Text comes from `textContent`, with line breaks at block elements and `br`.
  - It normalises NBSP, zero-width characters, U+2018/U+2019 and CRLF, and removes control and bidi-override characters.
  - It caps line length (200 characters) and line count.
  - It returns plain strings only.
- **`bulletin.js`:**
  - Finds the `THIS WEEK - <date>` and `NEXT WEEK - <date>` blocks and splits each line at the first colon.
  - Matches labels case-insensitively and ignores apostrophe style:
    - Audio/Visual, also "Studio/Visual" and "A/V";
    - Pianist;
    - Music Team;
    - Front Adult Class Leader;
    - Back Adult Class Leader;
    - Seeker's / Seekers Study Leader;
    - 3AM Study Leader.
  - Placeholders (TBA, TBC, "Musicians", "-", "?", empty) are kept but flagged. A missing label gives an empty field flagged "not in the bulletin".
  - Block dates take their year from the Date header.
  - Each value is capped at 80 characters, flagged if cut.

**Execution note:** Test-first against the five anonymised bulletins.

**Test scenarios:**
- Happy path: each bulletin fixture gives the expected seven THIS WEEK values and date, and the expected NEXT WEEK values and date.
- Edge case: the colon inside or outside `<strong>` gives the same result.
- Edge case: the NBSP-split "Back Adult Class Leader" parses.
- Edge case: "Studio/Visual" fills AV.
- Edge case: "Pianist: Musicians" is kept and flagged.
- Edge case: "Young Adults: TBA" is ignored; "Front Adult Class Leader: TBA" is flagged.
- Edge case: no NEXT WEEK block still yields THIS WEEK. No blocks yields nothing, never values from the wrong block.
- Edge case: a "January 2nd" heading in an email dated 30 Dec gets the next year.
- Error path: HTML with `<script>` and `onerror` attributes produces text only; tag text never leaks into values.
- Error path: a 300-character name is cut to the cap and flagged. Right-to-left override characters are removed.
- Error path: a message with nested `message/rfc822` parts 4 deep stops at the cap without throwing.

**Verification:** All bulletin fixtures pass. Private real bulletins, when present, give the same fields as their anonymised twins (names aside).

- [ ] **Unit 6: Hymnal matcher and the pastor-email reader**

**Goal:** Read the three hymns and the children's story from a worship email, with honest flags.

**Requirements:** R9, R10, R11, R12, R13, R23.

**Dependencies:** Unit 1, with `mime.js` from Unit 5 (only the line normalisation is needed; that piece can be written first).

**Files:**
- Create: `src/prefill/hymnal.js`, `src/prefill/pastor.js`
- Modify: `src/components/HymnSearchInput.jsx` (use the shared loader)
- Test: `test/prefill/hymnal.test.js`, `test/prefill/pastor.test.js`, `test/components/HymnSearchInput.test.jsx`

**Approach:**
- **`hymnal.js`:**
  - A loader (fetch of `BASE_URL` + `hymns.json`, cached) feeds a pure matcher that takes the catalogue as a parameter, so tests pass the JSON directly.
  - The matcher builds the number map, the normalised-title map (recording titles used twice) and the Fuse index, and implements the title rule from Resolved During Planning.
- **`pastor.js`:**
  - Strips signatures and disclaimers, quoted reply chains (`>` lines and "On … wrote:" blocks) and the "CAUTION: External email" banner.
  - Decides whether this is a worship email: a hymn section label, two or more hymn-like lines, or a children's-story line.
  - Reads any Sabbath date it mentions.
  - Assigns hymn slots by the slot table (by label first; a skipped "Hymn 1" never shifts later hymns; otherwise in the order listed).
  - Recognises hymn lines in these shapes: `#286 Title`, `286 Title`, `204 – Title.`, `Title 294`, and a quoted title alone.
  - "To be chosen by the music team / praise and worship team" leaves that slot (or all slots) empty with an informational flag.
  - Fewer or more than three hymns are flagged.
  - The children's story follows R13.
  - The output also keeps the source lines used, as plain strings.

**Execution note:** Test-first against the six anonymised pastor emails.

**Test scenarios:**
- Happy path, sample 1: postOffering 286, beforeSermon 590, closing 518 with hymnal titles; story on; no flags.
- Happy path, sample 2 (the guest's list): 204, 305, 632; story on, from "KIDS STORY:".
- Happy path, sample 3: 618, 538, 573; story on.
- Edge case, sample 4: all three empty with the informational flag; story off and flagged.
- Edge case, sample 5: postOffering empty ("to be chosen"); beforeSermon 294; closing 612; story on.
- Edge case, sample 6:
  - "Does Jesus Care" and "Onward Christian Soldiers" match exactly, with no flag;
  - "Creation Song…" is a title only, flagged "not in the hymnal";
  - the story is flagged "not mentioned".
- Edge case: "#590 Onward Christian Soldiers" gives #590 with the hymnal title, flagged "email says …".
- Edge case: "Hymn 1016" gives no number, the text kept, and a flag.
- Edge case: "Just As I Am" gives 313 with the "two hymns share" flag.
- Edge case: "Standing on the Promise" gives the best match with a "best guess" flag.
- Edge case: an email naming "Sabbath 19 December" while the coming Sabbath is 12 December is marked for another week.
- Error path: the pastor's prayer-meeting and business-meeting emails are not worship emails.
- Error path: hymns quoted below "On … wrote:" are ignored.
- Integration: `HymnSearchInput` still auto-fills a title from a typed number.

**Verification:** Every pastor fixture meets "right, or flagged". No value is wrong without a flag.

- [ ] **Unit 7: Prefill assembly**

**Goal:** Choose which emails apply to the coming Sabbath and produce values, flags, sources and notices.

**Requirements:** R6, R7, R9, R15, R16 (summary data), R18.

**Dependencies:** Units 5 and 6.

**Files:**
- Create: `src/prefill/assemble.js`
- Test: `test/prefill/assemble.test.js`

**Approach:**
- **Input:** `{id, kind, receivedAt, parsed}` items and "now".
- **Output:** `{sabbath, values, flags, sources, notices}`.
  - `values` is keyed by field path: `people.av`, `people.pianist`, `people.songTeam`, `classes.*`, `hymns.<slot>.number`/`.title`, `childrensStory`, `date.day`, `date.month`.
  - `flags` maps a path to `{kind, text}`, where kind is placeholder, fallback, uncertain, info or story. "Apply" suggestions for newer values come from the merge in Unit 9, not from here.
- **Bulletin choice:**
  1. One whose THIS WEEK date equals the coming Sabbath, newest received first.
  2. Otherwise one whose NEXT WEEK date matches, which fills all 7 fields with fallback flags.
  3. Otherwise none.

  A bulletin dated two or more weeks ahead is never THIS WEEK.
- **Worship choice:** worship emails received in the 7 days before the coming Sabbath that don't name another date. The newest wins and the rest are listed.
- **The `forward` class** is classified here by content, as a bulletin (has the roster blocks) or a worship email, or otherwise ignored with a notice.
- **Notices:**
  - "no bulletin yet";
  - "no worship email found for <date>";
  - stale, when the newest bulletin is more than 9 days old;
  - "couldn't read <which>", while the others still apply.

**Test scenarios:**
- Happy path: Thursday, with this week's bulletin and pastor email. All values are filled; flags come only from the readers.
- Edge case: Tuesday, with only last week's bulletin. NEXT WEEK fills the roster with 7 fallback flags, and a "no worship email" notice.
- Edge case: two bulletins for one week. The newest is used.
- Edge case: a pastor correction a day later. The correction is used and the sources list both.
- Edge case: a pastor email for the following Sabbath is ignored.
- Edge case: the newest bulletin is 10 days old, so there's a stale notice.
- Edge case: nothing saved gives the "no emails received yet" notice.
- Edge case: Saturday 9 am. The coming Sabbath is today.
- Edge case: a `forward` holding a bulletin is used as a bulletin; a `forward` holding neither gives an "ignored forwarded email" notice.
- Error path: one email fails to parse. A notice appears and the other's values still apply.

**Verification:** The output is deterministic for a given input and "now", and every notice and flag has user-facing text.

### Phase 3 — Worker

- [ ] **Unit 8: Worker — verified intake and the email API**

**Goal:** Replace the spike with the real trust rule and storage, and add the list and raw endpoints.

**Requirements:** R2, R3, R4, R19.

**Dependencies:** Unit 3 (decision gate), Unit 4 (Worker shell, JWT check).

**Files:**
- Create: `worker/intake.js`, `worker/api.js`
- Modify: `worker/index.js`, `worker/headers.js`, `wrangler.jsonc`
- Test: `test/worker/intake.test.js`, `test/worker/api.test.js`

**Approach:**
- **Intake** follows the trust rule:
  - Secrets hold the address, the owner, bulletin and pastor addresses, and the per-class signing-domain allow-lists. If the gate chose the DKIM fallback, verification uses WebCrypto plus DNS-over-HTTPS with the same allow-lists.
  - It reads `raw` once. Mail over 5 MB is rejected.
  - Storage uses the key, metadata and TTL from Resolved During Planning. The confirmation branch is subject-checked and capped at 3 a day in KV.
  - Rejections go to Workers Logs only, without the recipient or the body. The wrong recipient gets `setReject`.
  - A failed raw read or KV write makes the handler throw, so Gmail bounces to the owner.
- **API:**
  - `ping`, list and raw, with the headers from Key Technical Decisions.
  - The id must match `^[0-9a-f]{64}$` before a `mail:` key is built.
  - The list does one KV list, filters to 21 days and sorts newest first.

**Patterns to follow:** The Email Workers runtime API. `worker/access.js` from Unit 4 for request checks.

**Test scenarios:**
- Happy path: bulletin, pastor and owner-forward fakes with correct first-header results are stored with kinds `bulletin`, `pastor` and `forward`, and an 8-week TTL.
- Happy path: Google's confirmation, with a matching subject, is forwarded and not stored.
- Error path, rejected with one log line and nothing written to KV:
  - the pastor's address with `dkim=fail`;
  - the pastor's address with `dkim=pass` but a signing domain off the allow-list;
  - `dkim=neutral` or `temperror`;
  - a forged lower `Authentication-Results` claiming a pass;
  - two From headers;
  - a display-name spoof;
  - mail over 5 MB.
- Error path: a fourth confirmation in a day, or a Google email whose subject doesn't match, is not forwarded.
- Error path: the wrong recipient gets `setReject` and nothing is stored or logged. No log line contains the recipient address.
- Edge case: the same Message-ID twice gives one key.
- Error path: a KV `put` that throws makes the handler throw; nothing is lost silently.
- Error path: ids containing `:`, `%`, `..`, uppercase or the wrong length get 404 without a KV read. Keys outside `mail:` (e.g. the confirmation counter) can't be fetched.
- Happy path: the raw response carries the sandbox CSP, attachment, nosniff, no-store and same-origin resource headers.
- Integration: the list makes one KV list call, filters to 21 days, sorts newest first and ignores query parameters.

**Verification:** All Worker tests pass. The real Worker stores the next genuine bulletin and pastor email and rejects the forged test message (checked in Unit 11).

### Phase 4 — App

- [ ] **Unit 9: Draft, merge and client**

**Goal:** Wire prefill into the form state safely: fetch, signed-out detection, the merge rule and the saved draft.

**Requirements:** R15, R17, R18.

**Dependencies:** Units 2 and 7.

**Files:**
- Create: `src/prefill/draft.js` (`usePrefillDraft`, `merge`, path helpers, storage), `src/prefill/client.js`
- Modify: `src/App.jsx` (use the hook; lazy-load prefill behind the build constant), `src/components/OrderForm.jsx` (pass `flags` and suggestions down)
- Test: `test/prefill/merge.test.js`, `test/prefill/draft.test.js`, `test/prefill/client.test.js`

**Approach:**
- **`client.js`:**
  - Calls `ping`, then the list, then only the raw emails `assemble` needs.
  - Every request uses `redirect: 'manual'` and same-origin credentials.
  - Results map to `ok | empty | signedOut | network | partial`.
- **The merge** is pure and runs in one functional `setState`. It fills only empty, never-prefilled paths, and turns differing newer values into suggestions (Key Technical Decisions). Applying a suggestion sets a hymn's number and title together and leaves its key alone.
- **The draft** follows Key Technical Decisions:
  - it stores only values, prefilled paths and values, flag kinds and "Looks right" dismissals;
  - it is keyed by build and Sabbath;
  - it has a 14-day cap and a clear control (Unit 10);
  - it saves 500 ms after the last change, and again when the page is hidden (`pagehide`/`visibilitychange`), which includes just before the sign-in navigation;
  - a corrupt draft is ignored.

**Test scenarios:**
- Happy path: the merge fills empty fields and records the prefilled values; flags land on the expected paths.
- Edge case: AV typed before prefill arrives stays untouched and gets no flag.
- Edge case: a reload after a pastor correction leaves the filled hymn unchanged and adds an "Apply" suggestion. Applying it sets that slot's number and title, and a key typed on the slot survives.
- Edge case: a field the owner cleared after prefill stays empty on reload, because it was already prefilled once.
- Edge case: prefill never changes `hymns.invocational`, `praiseWorship` or `kidsSong`.
- Edge case: editing a flagged field makes its flag disappear.
- Edge case: a draft for 12 Dec is restored on 11 Dec; drafts for past Sabbaths and those older than 14 days are deleted.
- Edge case: a change followed by `pagehide` within 500 ms is still saved.
- Error path: corrupt JSON in storage is ignored.
- Error path, client:
  - `opaqueredirect`, 401, an HTML 200 and a failed ping all give `signedOut`;
  - a TypeError gives `network`;
  - an empty list gives `empty`;
  - one raw fetch failing gives `partial`.
- Integration: the draft never contains quoted source lines or raw email text.

**Verification:** The `cf` build, run locally against a stub API, fills the form, survives reloads and recovers typed work after a simulated sign-in navigation.

- [ ] **Unit 10: Summary, flags and states UI**

**Goal:** Show the prefill on a phone: the collapsed summary, inline flags and every state, without ever blocking the PDF.

**Requirements:** R16, R18, R23.

**Dependencies:** Unit 9.

**Files:**
- Create: `src/components/PrefillSummary.jsx`, `src/components/FieldFlag.jsx`
- Modify: `src/components/PeopleSection.jsx`, `src/components/ClassesSection.jsx`, `src/components/HymnsSection.jsx`, `src/components/ChildrensStorySection.jsx`, `src/styles.css` (flag and banner styles, an amber variable)
- Test: `test/components/PrefillSummary.test.jsx`, `test/components/FieldFlag.test.jsx`, `test/no-html-sinks.test.js`

**Approach:**
- **`FieldFlag`** is short text under its field, in words rather than colour alone, using the existing hint styling with an amber accent.
  - *Check* flags (placeholder, fallback, uncertain, story) have a "Looks right" tap that dismisses them; the dismissal is saved in the draft.
  - *Info* flags ("to be chosen by the music team") have no tap and aren't counted.
  - An "Apply" suggestion from a newer email appears in the same place.
- **`PrefillSummary`** sits directly above the first form section. It is one button-like line with `aria-expanded`, e.g. "Prefilled from the 12 Dec bulletin and the pastor's email of 11 Dec · 2 to check". The count covers only unresolved check flags.
  - Expanded, it shows the sources and when each arrived, the other worship emails, any "Apply" suggestions, and the quoted source lines.
  - The source lines are held in memory and never saved to the draft.
- **Cues:**
  - When prefill finishes, the summary line changes from "Checking emails…" to the result, announced through `role="status"`, and newly filled fields get a brief highlight.
  - A restored draft shows "Restored your saved form from Thu 7:42 pm".
  - The signed-out message adds "Your typing is saved on this device".
  - A successful Retry replaces the error with the result.
  - "Nothing saved" links to the forwarding steps in the setup doc.
- **"Clear saved draft"** is a low-emphasis text button at the bottom of the form, away from "Generate PDF", in both builds.
  - It asks first: "Clear everything typed for 12 Dec?".
  - It then resets the form to the empty state, deletes the draft and re-runs prefill.
- **Phone and accessibility:**
  - The summary toggle and the "Looks right", "Apply" and Retry taps are at least 44 px tall.
  - Each flag is linked to its field with `aria-describedby`, and state messages use `role="status"`.
  - Amber text meets 4.5:1 contrast.
  - Quoted source lines wrap inside a scrolling box with a maximum height, with no horizontal overflow at 380 px.
- **Rendering rule:** email-derived values are rendered only as React text nodes. They never go into `href`, `src`, `style`, `id` or `key`, and never into `dangerouslySetInnerHTML`.
- **States:**

  | State | What the owner sees | Form |
  |---|---|---|
  | Loading | "Checking emails…" line | Usable; prefill fills empty fields on arrival |
  | All good | "Prefilled from the 12 Dec bulletin and the pastor's email of 11 Dec · 2 to check" | Usable |
  | Nothing saved | "No emails received yet. Forwarding may not be set up." (links to the setup steps) | Usable |
  | No worship email yet | In the summary: "No worship email found for 19 Dec" | Roster applied |
  | One email unreadable | "Couldn't read the pastor's email" (or bulletin) | Other values applied |
  | Forwarded email ignored | In the summary: "A forwarded email wasn't a bulletin or worship email" | Usable |
  | Signed out | "Signed out. Sign in again to load prefill. Your typing is saved on this device." (top-level navigation) | Usable |
  | Network error | "Couldn't reach the server" + Retry | Usable |
  | Stale | Banner above the form: "Latest bulletin arrived 10 days ago. Check forwarding." | Usable |
  | Last week's bulletin only | Summary says so; 7 fields flagged | Usable |

  **Combining states.** Several states can happen at once (e.g. Tuesday: last week's bulletin plus no worship email).
  - The summary line shows the single highest-priority state, in this order: Signed out → Network error → Stale → Last week's bulletin only → One email unreadable → Nothing saved → No worship email yet → Forwarded email ignored → Loading → All good.
  - Everything else is listed inside the expanded summary.
  - Only Signed out and Stale also get a banner above the form.

**Test scenarios:**
- Integration: the summary is collapsed by default with the right "to check" count, and expanding shows the sources and quoted lines.
- Integration: each state renders its message and leaves "Generate PDF" enabled.
- Integration: Tuesday (last week's bulletin plus no worship email) shows "Last week's bulletin" on the summary line and the no-worship-email note inside.
- Integration: stale plus signed out shows both banners, with signed out on the summary line.
- Edge case: the count drops when a flagged field is edited, or when "Looks right" is tapped. A dismissal survives a reload, and info flags are never counted.
- Edge case: "Clear saved draft" asks first; cancelling keeps everything; confirming empties the form, deletes the draft and re-runs prefill.
- Integration: at 380 px wide nothing overflows horizontally, and every flag is linked to its field.
- Error path: source lines containing `<img src=x onerror=…>` show as literal text.
- Error path: `no-html-sinks` fails if `src/` uses `dangerouslySetInnerHTML`, `innerHTML` or `eval`.
- Happy path: a PDF rendered from prefilled values with an emoji in a name renders without throwing. A name that had a bidi override is already stripped.

**Verification:** In the `cf` build with a stub API, every state can be reached on a phone-sized screen and none blocks the PDF.

### Phase 5 — Ship

- [ ] **Unit 11: Go-live**

**Goal:** Turn on prefill in production and prove the success criteria on a real week.

**Requirements:** R14, R19, R20, R21, R22, success criteria.

**Dependencies:** Units 8 and 10.

**Files:**
- Modify: `docs/cloudflare-setup.md` (part 3: go-live checks, adding a person to the allow-list, rotating the forwarding address), `README.md` (the two copies; the repo holds no private data)

**Approach:**
- Deploy through the workflow.
- Run a secret and history scan (e.g. gitleaks) over the public repo before go-live.
- **Live checks**, ticked in the setup doc:
  - Signed out, every path under the prefix leads to the Access login.
  - A deep path, a static asset and a look-alike path behave as in Unit 4.
  - Spoofs are rejected (one Workers Logs line each) and never stored: a forged-From message from another mailbox, a two-From message, and a message with a forged `Authentication-Results`.
  - The next genuine bulletin and pastor email appear in the summary.
  - A real Thursday: open on the phone, check, add the manual parts, and generate the PDF in about two minutes.
  - The Cloudflare dashboard shows usage inside the free limits.
- Record the minimal API-token permissions actually needed.

**Test scenarios:** Test expectation: none beyond Units 1–10. This unit is deployment plus the live acceptance checks listed above.

**Verification:** All live checks are ticked, and one real week's order of service is produced from the prefilled form.

## System-Wide Impact

- **Interaction graph:**
  - Gmail filter → Email Routing → Worker `email` → KV.
  - Browser → Access → Worker `fetch` (JWT check on every path) → assets or KV.
  - `HymnSearchInput` shares the hymnal loader.
  - `App` state moves into `usePrefillDraft`, while sections stay controlled as today.
- **Error propagation:**
  - Genuine mail is stored, and everything else is logged as rejected with a reason.
  - API failures become one of the UI states.
  - Nothing blocks the PDF.
- **State lifecycle risks:**
  - KV is keyed by Message-ID hash and expires by TTL.
  - The device draft is per build and per Sabbath, capped at 14 days, and clearable.
  - The `prefilled` map records what prefill has filled, so nothing is filled twice and nothing filled is overwritten without an "Apply" tap.
- **API surface parity:** The Pages build has prefill compiled out and is tested to contain no API calls.
- **Integration coverage:** Only Units 3, 4 and 11 prove:
  - Cloudflare's real header behaviour;
  - Access on the path and its signed-out response;
  - CSP with the PDF;
  - `base_path` with routes.

  Unit tests cover the logic around them.
- **Unchanged invariants:** The PDF layout and content, the song row, keys and modulation, the hymn search, and the GitHub Pages URL.

## Risks & Dependencies

| Risk | Mitigation |
|------|------------|
| Cloudflare's results are missing or wrong for Gmail-forwarded mail | Unit 3 spike on real mail; measurable decision gate; in-Worker DKIM fallback |
| MailerLite's sending domain is shared by all its customers | Exact local part (derived from the church's verified sender) plus an allow-listed signing domain; the random address in front |
| The random forwarding address leaks (it sits in Gmail settings and envelopes) | Never logged or committed; rotation steps in the setup doc; the trust rule still applies |
| A look-alike path or a misconfigured Access app exposes the copy | Exact routes, a path guard with 404, and a Worker JWT check on every path (fails closed); live checks |
| The email handler exceeds the free CPU limit | No parsing in the Worker; the spike measures it |
| `assets.base_path` or `_headers` misbehave under the route | Found in Unit 4; subfolder build and Worker-set headers as fallbacks |
| The CSP breaks PDF generation | Proven in Unit 4 on real devices before any prefill work ships |
| Access's signed-out response isn't detected | Ping plus redirect, status and content-type checks; confirmed live in Unit 4 |
| A booby-trapped email reaches the page | Text-only rendering rule with a test, inert parsing, strict CSP, a sandboxed raw endpoint, size and nesting caps |
| Names linger on a shared device | Draft holds values only, 14-day cap, past Sabbaths removed, a "Clear saved draft" control |
| Private data or secrets leak into the public repo or CI logs | Anonymised fixtures (headers too), the privacy check, `.eml` guard, secrets only in Cloudflare/GitHub, a history scan before go-live, read-only workflow permissions, an action pinned by SHA, no `pull_request_target` |
| A compromised npm dependency deploys | Lockfile and `npm ci`, `npm audit` in CI, deploys only from `main`; optional required-approval environment |
| Gmail forwarding silently stops | Stale banner after 9 days; Workers Logs show rejections with reasons; a failed store bounces to the owner |
| Owner dashboard steps block progress | Steps written up front; U1, U2, U5–U7 proceed without them |

## Documentation / Operational Notes

- `docs/cloudflare-setup.md` is the runbook:
  - Email Routing;
  - the Gmail address, confirmation and filter;
  - spike findings;
  - DNS;
  - the Access app;
  - the API token and repo secrets;
  - Worker secret *names*;
  - live checks;
  - adding a person to the allow-list (the Access policy and the Worker email allow-list);
  - rotating the forwarding address.
- `README.md` describes the two copies and says the repo deliberately holds no private data.
- Free-tier usage is a few KV writes a week and a handful of requests per visit.

## Sources & References

- **Origin document:** [docs/brainstorms/2026-12-11-order-of-service-email-prefill-requirements.md](../brainstorms/2026-12-11-order-of-service-email-prefill-requirements.md)
- Related code: `src/App.jsx`, `src/components/HymnSearchInput.jsx`, `src/pdf/OrderOfServicePDF.jsx`, `vite.config.js`, `.github/workflows/deploy.yml`
- Related PR: #6 (requirements)
- External docs:
  - Cloudflare Workers static assets (base_path, run_worker_first);
  - routes;
  - preview URLs;
  - Access JWT validation;
  - Email Workers runtime API;
  - Email Routing postmaster;
  - KV limits;
  - wrangler-action.
