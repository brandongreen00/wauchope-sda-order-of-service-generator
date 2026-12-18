---
title: "feat: Hymn history (last-sung notes and overdue suggestions)"
type: feat
status: active
date: 2026-12-18
origin: docs/brainstorms/2026-12-18-hymn-history-requirements.md
---

# feat: Hymn history (last-sung notes and overdue suggestions)

## Choices made in planning (veto any)

The requirements did not settle these. Each is one line; strike any you disagree with.

**Where the history lives**
1. The history is one stored document in the Worker's existing store (the `MAIL` KV namespace), under one key, `hymn-history:v1`. No new database, no new binding, no change to `wrangler.jsonc`.
2. A send or share saves only that service's date inside the document (read, replace that date, write back). Two people saving in the same minute could, rarely, lose one save; that is accepted for a church with a few preparers.
3. The document holds only dates, slots, hymn numbers and titles. It does not record who saved a week.
4. If the store has no history yet, or the history has no services in it, the app treats it as "not there": no notes and no suggestions (so an empty store never shows "Never sung here" on everything).
5. The history is read once when the page opens. The Refresh button does not re-read it.

**How a song is recognised (R3)**
6. A hymnal number from 1 to 695 identifies the song. A song typed with no number but whose title exactly matches one hymnal title (after the existing spelling and punctuation clean-up) gets that number. Close-but-not-exact titles are not merged.
7. A number outside 1 to 695 (for example "1024 Holy Holy" from another songbook) is dropped and the song is known by its title.
8. ~~When a PDF's number and title disagree, the number wins and the hymnal's title is stored.~~ Changed by the owner on 18 Dec 2026: when a PDF's number and title name different hymns, the song is left out (only correctly numbered hymns are kept) and listed in the first-load report. A hymn named by its first line (671) still counts as a match.
9. A title shared by two hymnal hymns (for example "Holy, Holy, Holy" 73 and 661) with no number is known by its title only.

**Notes on the form**
10. "Weeks ago" is the days between the two services divided by 7, rounded, never less than 1. Only services before the form's date count, so this week's own save never says "Sung this week".
11. After 52 weeks the note says the month instead: "Last sung in March 2024".
12. "Already in this service" shows on every box holding the repeated song, on the same line as its last-sung note. Like all notes, it shows only when the history has loaded.
13. The note's wording for 1 and 2 weeks is "Sung last week" and "Sung 2 weeks ago" (amber); 3 weeks and more is grey.

**Suggestions in an empty box**
14. Exactly 8 overdue songs are listed, then 4 "Never sung here" hymns.
15. "Sung N times" counts services, not slots: a song sung twice in one service counts once.
16. The four hymn boxes (Invocational and the three hymns) suggest only hymnal hymns. Praise & Worship boxes also suggest songs from outside the hymnal that were sung in any slot except Kids Song.
17. The "Never sung here" hymns are picked from the hymnal at random, but fixed by the service date: the same four all week on every device, a new four the next week.
18. Suggestions show when an empty title box is tapped or focused (number and title both empty). Typing a number or a title hides them, as today.
19. The Kids Song box (today a plain title box with no search) gets the same suggestion list, built from songs sung as the Kids Song. Picking one fills the title only.

**Saving new weeks (R6-R8)**
20. Saving happens in the browser after the send or share has finished, not inside the Worker's send route, so sending and sharing take the same path.
21. A share saves when the phone's share sheet reports that it went ahead. A cancelled share saves nothing.
22. When the Send/Share button falls back to downloading the PDF (a browser that can't share), that counts as a share and saves. The separate Generate PDF button never saves.
23. A form with no songs at all saves nothing (it never wipes a week).
24. If the save fails, the "Sent" or "Shared" message gets a second sentence: "The hymn history wasn't updated." There is no retry button.

**The first load**
25. The first load runs before the app change is merged, so the history is in place the day the feature goes live. Its loader also merges with whatever is already stored, so it can be re-run safely; a week already saved from the app wins over the same week from a PDF.
26. The PDFs, the list of emails, the built history file and the report are kept in a folder outside the repo (`~/hymn-history-load/`), which also serves as the backup copy of the history.
27. The text is read from the PDFs with `pdfjs-dist`, added as a development-only package (never part of the app the browser loads).
28. Only the left copy of each sheet is read (text in the left half of the page), which removes the side-by-side duplicate.
29. In the other preparer's layout, which has no "Kids Song" label, every Praise & Worship line is recorded as Praise & Worship; the kids' song is not guessed. Those weeks add nothing to the Kids Song suggestions.
30. When two PDFs are for the same Sabbath, the one from the later email wins.
31. A service whose date is not a Saturday is kept and listed in the report.
32. Musical keys and modulations are stripped from each line and not stored.
33. The stored history is written to the live store with Wrangler from the owner's PC (`wrangler kv key put --remote`), not through a new upload route in the app.

## Overview

The private app (worship.brandongreen.app) gets a shared hymn history. Each picked song shows when it was last sung before the service date, in amber when it was sung in the last two weeks. An empty song box, when tapped, lists overdue songs and a few never-sung hymns. Each send or share saves that week's songs. A one-off job reads the owner's ~90 old Order of Service PDFs from Gmail and loads the history before the feature goes live. The public GitHub Pages copy is unchanged.

## Problem Frame

Preparers pick about eight songs a week from memory, so recent hymns get repeated and good ones drop out of use. The record exists only as PDFs in the owner's Gmail (see origin: docs/brainstorms/2026-12-18-hymn-history-requirements.md).

## Requirements Trace

| Req | What | Units |
|---|---|---|
| R1 | One shared history, by service date and slot, same for every signed-in user | U2, U5 |
| R2 | First load from the Gmail PDFs, both layouts | U3, U4 |
| R3 | Song identity by hymnal number, else title, ignoring small differences | U1, U3 |
| R4 | First-load report to the owner; unreadable lines left out | U3, U4 |
| R5 | The 11 missing Sabbaths left out, no warning | U4 (nothing built) |
| R6 | Send or share saves that service's songs | U5 |
| R7 | A later save for the same date replaces it | U2 |
| R8 | Saving never blocks a send; a failed save is reported | U5 |
| R9-R11 | "Last sung" note, amber within 2 weeks, any slot counts | U1, U6 |
| R12 | "Already in this service" | U1, U6 |
| R13 | Notes never on the PDF or in the email | U6 |
| R14-R18 | Suggestions in an empty box, never-sung group, exclusions, Kids Song rules | U1, U7 |
| R19 | No history, no notes, nothing blocked | U5, U6, U7 |
| R20 | GitHub Pages copy unchanged | U5 |
| Success criteria | Amber at 2 weeks, grey at 9; 10-service spot check; "Sung last week" after a real send; filling P&W without typing | U4, U8 |

## Scope Boundaries

Carried from the origin document:
- No screen for viewing, adding or correcting history by hand.
- No reading of emailed PDFs after the first load; a week prepared outside the app is not recorded.
- No hunting down the 11 missing weeks (R5).
- No suggestions by theme, sermon topic, season or key.
- No change to which hymns the pastor's email fills in; those boxes get the note like any other.
- Keys and the people named on old sheets are not stored.

Added in planning:
- No new upload route for bulk loading (choice 33).
- No change to the PDF, the email, or the Worker's send route.

## Context & Research

### Relevant Code and Patterns

- `src/prefill/hymnal.js`: `loadHymnal()` (shared, cached load of `public/hymns.json`) and `createMatcher()`. `normaliseTitle` is the R3 clean-up but is not exported today; U1 exports it. `matchTitle` returns `kind: 'exact'` with `all` for shared titles, which choice 9 relies on.
- `src/components/HymnSearchInput.jsx`: number box plus title box with a Fuse dropdown (`.suggestions`), keyboard handling, outside-click and blur closing. Today the list opens only after typing; an empty query closes it.
- `src/components/SongRow.jsx`: already takes a `note` prop rendered as `.song-row__note` (used by `FieldFlag` in `HymnsSection`). The Kids Song row uses `hideSearch`, a plain title input with no dropdown.
- `src/components/PraiseWorshipSection.jsx`, `HymnsSection.jsx`, `OrderForm.jsx`: controlled sections; `OrderForm` owns the whole form and is the natural place to see duplicates across rows.
- `src/data/emptyState.js`: the form shape (`praiseWorship[]`, `kidsSong`, `hymns.invocational/postOffering/beforeSermon/closing`).
- `src/pdf/naming.js` `serviceDateIso(date)`: the form's service date as `YYYY-MM-DD`. `src/prefill/sabbath.js` `parseLooseDate(text, referenceDate)` reads "Sep 19" or "26 September 2026" and picks the year nearest a reference date; U3 reuses it with the email's date as reference.
- `src/pdf/OrderOfServicePDF.jsx`: the app's own layout: `92 – Title – C → D`, `Kids Song – Title – C`, `Invocational: 478 – Title – A`, `Hymn: …` ×3, header `Order of Service for 26 September`.
- `src/App.jsx`: Cloudflare-only features load through `if (!__PREFILL__) return` plus a dynamic `import()` (menu items, prefill client), so the Pages bundle never contains them. `buildPdf()` returns `{ blob, fileName, date }`.
- `src/components/SendPanel.jsx` and `src/send/client.js`: `sendFromApp` returns `{ ok, sent }`; `shareOrDownload` returns `'shared' | 'cancelled' | 'needs-tap' | 'downloaded'`. Status messages go through `say(kind, text)`.
- `worker/api.js`: `handleApi` routes `/api/me` and `/api/send`, then refuses non-GET. `worker/send.js` shows the same-origin POST check (`fromOwnPage`), JSON content-type check, size limits and validation style. `worker/notify.js` shows JSON documents stored in `MAIL` with read/parse/default helpers. `jsonResponse` sets `Cache-Control: no-store`.
- `worker/index.js`: every `/api/*` path is behind the Access token check (`verifyAccess`) before `handleApi`.
- Tests: vitest in `test/`; worker route tests in `test/worker/*.test.js` with a fake KV; component tests with happy-dom in `test/components/`; `test/build-variants.test.js` builds both copies and checks the Pages bundle has no `/api/` string; `test/pdf-emoji.test.js` renders the real PDF in Node (pattern for U3's extraction test).
- `scripts/check-privacy.mjs` (`npm run check:privacy`): fails on real addresses or denylisted names in tracked files. `test/fixtures-private/` is git-ignored.

### Institutional Learnings

- No `docs/solutions/` folder exists yet. The earlier plans (`docs/plans/2026-12-11-001-…`, `2026-12-18-001-…`) set the habits followed here: Cloudflare-only code behind `__PREFILL__`, never-overwrite rules, synthetic fixtures only, owner's OK before merge and before any Cloudflare change.

### External References

- Cloudflare Workers KV (free plan): 100,000 reads and 1,000 writes a day, values up to 25 MiB, at most one write a second to the same key. Writes reach other locations within about 60 seconds. (Cloudflare KV docs; not re-checked live during planning.)
- Web Share API: `navigator.share()` resolves when the share completes and rejects with `AbortError` when the user cancels (MDN).

## Key Technical Decisions

- **One document in the existing KV namespace** (choice 1). ~100 services × ~8 songs is about 50 KB, far under KV's limits; one read per page open and one write per send are far under the free quotas. A database (D1) would remove the rare lost-update risk (choice 2) but adds a binding, a migration and an owner setup step for no visible gain.
- **Shape of the document** (directional, not a spec):

  > *Directional guidance for review, not implementation specification.*

      { v: 1,
        services: {
          "2026-09-26": [ { slot: "pw", number: 92, title: "This is My Father's World" },
                          { slot: "kids", number: null, title: "I'm in the Lord's Army" },
                          { slot: "invocational", number: 478, title: "Sweet Hour of Prayer" },
                          { slot: "postOffering" | "beforeSermon" | "closing", ... } ],
          ... },
        updatedAt: "<ISO time>" }

  Song identity (choice 6-9) is worked out in the browser when the history is read, not stored, so a later change to the matching rule needs no data migration.
- **Two Worker routes, both behind Access**: `GET /api/history` returns the document (or an empty one); `PUT /api/history/<YYYY-MM-DD>` replaces that one date (R7). PUT checks same origin, JSON content type, a small body limit, a real date, at most 20 songs, known slot names, numbers 1-695 or none, and titles trimmed, stripped of control characters and capped at 100 characters.
- **Saving lives in the browser, after the send or share** (choices 20-24). That is the only way share (which never touches the Worker) can save, and it keeps the send route untouched (R8).
- **Share does report back** (deferred question 3): `navigator.share()` waits until the share is done and rejects on cancel, and `sharePdf` already turns that into `'shared'` or `'cancelled'`. The save runs on `'shared'`. Some phones resolve as soon as a target app is picked, before the target finishes; that still counts as shared.
- **Visibility delay** (deferred question 5): a save is visible at once from the same Cloudflare location and within about a minute everywhere else. Preparers are all near Wauchope and prepare a week apart, so no extra work is needed. The browser does not cache the GET (`no-store`).
- **"Never sung here" pick** (deferred question 4): a shuffle of the never-sung hymnal numbers seeded by the service date (choice 17), so the group is stable for the week and changes weekly without any stored state.
- **Other songbooks in 2024** (deferred question 2): planning cannot count them without reading all PDFs. The rule is choice 7 (title identity), and the first-load report lists every out-of-hymnal number with its title so the owner can see how many there are and whether titles alone hold up. If the owner wants a mapping (for example "1024 Holy Holy" → 73), that is a small follow-up, not part of this plan.
- **First-load route to the store** (deferred question 1): Gmail → PDFs saved in `~/hymn-history-load/` by an agent with the Gmail connector → committed, tested script builds `history.json` and `report.md` in that folder → owner reviews → Wrangler writes the key. No PDF, name or built file enters the repo.
- **Pages copy stays clean** (R20): the history client is loaded only through a dynamic `import()` under `__PREFILL__`; the notes and suggestions read a React context whose value is `null` in the Pages build, so they render nothing. `test/build-variants.test.js` gains a check that the Pages bundle has no `api/history` string.

## Open Questions

### Resolved During Planning

- How the first load runs and reaches the store: see Key Technical Decisions and U4.
- Whether share can report back: yes, save on `'shared'`.
- How the never-sung group is chosen: random, fixed per service date (choice 17).
- How quickly a save shows for another user: within about a minute; no work needed.
- How often 2024 used another songbook: answered by the first-load report, not planning; title identity meanwhile.

### Deferred to Implementation

- **The real text of the other preparer's PDFs.** Only three PDFs were opened. The section headings, the exact separators and how `pdfjs-dist` splits lines in Word/Pages-made PDFs are known only from the real files. U4 may send U3 back for parser fixes; each fix gets a synthetic test.
- **Whether "left half of the page" holds for every PDF** (choice 28). If some sheet is not side by side, the extractor falls back to dropping exact repeat lines; the report says which PDFs used the fallback.
- **Exact component structure** for sharing the suggestion list between `HymnSearchInput` and the Kids Song title box (one small list component, or a mode on `HymnSearchInput`).
- **Gmail result count.** The query may return more or fewer than ~90 threads, and some threads may hold more than one PDF (resends).

## High-Level Technical Design

> *This illustrates the intended approach and is directional guidance for review, not implementation specification.*

```mermaid
flowchart LR
  subgraph once["First load (one-off, owner's PC)"]
    G[Gmail PDFs] -->|agent with Gmail connector| F["~/hymn-history-load/ (outside repo)"]
    F -->|scripts/hymn-history (committed, tested)| H[history.json + report.md]
    H -->|owner OK, wrangler kv key put| KV
  end
  subgraph app["Private app (worship.brandongreen.app)"]
    KV[(MAIL KV: hymn-history:v1)] -->|GET /api/history at page open| C[History context]
    C --> N[Last-sung notes]
    C --> S[Suggestions in empty boxes]
    P[Send / Share finished] -->|PUT /api/history/date, not awaited by the send| KV
  end
```

Unit order and what depends on what:

```mermaid
flowchart TB
  U1[U1 song maths] --> U3[U3 PDF reader]
  U1 --> U5[U5 load and save]
  U2[U2 Worker routes] --> U5
  U3 --> U4[U4 first load run]
  U5 --> U6[U6 notes]
  U5 --> U7[U7 suggestions]
  U4 --> U8[U8 docs, merge, live check]
  U6 --> U8
  U7 --> U8
```

U1 and U2 can be built in parallel. U3/U4 (first load) and U5-U7 (app) can run in parallel once U1 is in.

## Implementation Units

- [ ] **U1: Song matching and history maths** (mechanical: Sonnet)

In plain words: the pure functions that decide whether two entries are the same song, how many weeks ago a song was sung, and which songs to suggest. No screens, no network.

**Goal:** One tested module that both the app and the first-load script use.

**Requirements:** R3, R9-R12, R14-R16, R18

**Dependencies:** None

**Files:**
- Modify: `src/prefill/hymnal.js` (export `normaliseTitle`)
- Create: `src/history/songs.js`
- Test: `test/history/songs.test.js`

**Approach:**
- `songKey(song, matcher)`: `n:<number>` for a hymnal number; else exact single title match → `n:<number>`; else `t:<normalised title>`; `null` for an empty song (choices 6, 7, 9).
- `songsFromForm(form)`: the form's non-empty songs as `{ slot, number, title }`, slot one of `pw`, `kids`, `invocational`, `postOffering`, `beforeSermon`, `closing`; keys and modulations dropped.
- `indexHistory(doc, matcher)`: per song key, the list of service dates (sorted), the slots it was sung in, and a display number/title.
- `lastSungNote(index, key, serviceIso)`: `{ tone: 'grey' | 'amber', text }` using choices 10, 11, 13; "Never sung here" when no earlier date.
- `duplicatesInForm(form, matcher)`: set of keys appearing more than once (R12).
- `suggest(index, { kind: 'hymn' | 'pw' | 'kids', form, serviceIso, hymnal })`: up to 8 overdue songs (longest since last sung, only dates before the service, excluding songs on the form and songs sung within 2 weeks), each with weeks/month text and services count; plus, except for `kids`, 4 never-sung hymnal hymns chosen by a shuffle seeded from `serviceIso` (choices 14-17, R18).

**Patterns to follow:** `src/prefill/hymnal.js` (pure, catalogue passed in), `src/prefill/sabbath.js` day-number arithmetic.

**Test scenarios:**
- Happy path: `{number: 92, title: anything}` and `{number: null, title: "this is my fathers world"}` give the same key.
- Edge: number 1024 with title "Holy Holy" → title key; "Holy, Holy, Holy" with no number → title key (shared title), not 73 or 661.
- Edge: "I'm in the Lord's Army" and "Im In The Lord’s Army" → same key.
- Happy path: sung 2026-10-24, form 2026-12-19 → "Last sung 8 weeks ago", grey; sung 2026-12-05 → "Sung 2 weeks ago", amber; sung 2026-12-12 → "Sung last week", amber.
- Edge: sung only on the form's own date or later → "Never sung here" (own save ignored).
- Edge: last sung 2024-03-16, form 2026-12-19 → "Last sung in March 2024".
- Edge: a song in the closing slot 2 weeks ago, asked about for Praise & Worship → amber (R11).
- Happy path: two boxes hold 92 → `duplicatesInForm` returns its key; one box with 92 and one empty → empty set.
- Suggestions: songs sung 1 and 2 weeks ago excluded; a song already on the form excluded; order is longest-ago first; at most 8; count counts services not slots.
- Suggestions: `kind: 'hymn'` excludes title-only songs; `kind: 'pw'` includes them but excludes songs only ever sung as Kids Song; `kind: 'kids'` includes only Kids Song songs and returns no never-sung group.
- Never-sung: same `serviceIso` → same 4 numbers; next week's date → a different 4; none of them in the history.
- Edge: empty history → no overdue songs (the app hides everything anyway, choice 4).

**Verification:** All scenarios pass; `hymnal.js` existing tests still pass.

---

- [ ] **U2: Worker routes for the history** (mechanical: Sonnet)

In plain words: the private app's server gains "give me the history" and "save this week's songs".

**Goal:** `GET /api/history` and `PUT /api/history/<date>` on the Worker, behind the existing Access check.

**Requirements:** R1, R6, R7, R8 (fast, small writes)

**Dependencies:** None

**Files:**
- Create: `worker/history.js`
- Modify: `worker/api.js` (route `/api/history` and `/api/history/<date>` before the GET-only guard)
- Test: `test/worker/history.test.js`; extend `test/worker/api.test.js` for the routing

**Approach:**
- Key `hymn-history:v1` in `env.MAIL`, no expiry. A missing or unreadable document reads as `{ v: 1, services: {} }`.
- PUT: same-origin check and JSON content type as in `worker/send.js`; body limit about 8 KB; validation per Key Technical Decisions; read the document, set `services[date]`, set `updatedAt`, write. Answers `{ ok: true }`.
- Nothing logged except an error kind; never the titles.
- The key does not start with `mail:`, `user:`, `sent:` or `send-count:`, so the email list and notifications are unaffected.

**Patterns to follow:** `worker/send.js` (`fromOwnPage`, `validateSendBody`), `worker/notify.js` (`readUser`/`writeUser`), `test/worker/send.test.js` fake KV.

**Test scenarios:**
- Happy path: GET with nothing stored → `{ v: 1, services: {} }`, `Cache-Control: no-store`.
- Happy path: PUT 2026-12-19 with 6 songs → stored; GET returns them.
- Happy path (R7): PUT the same date again with different songs → replaced, other dates untouched.
- Error: PUT with `Origin` of another site → 403; with `Sec-Fetch-Site: cross-site` → 403; wrong content type → 415.
- Error: date `2026-02-30`, `19-12-2026`, or path traversal → 400/404; 21 songs → 400; slot `"offering"` → 400; number 0 or 696 or 1.5 → 400; title of 300 characters → trimmed to 100 (or 400; pick one and test it).
- Error: body over the limit → 413.
- Edge: stored document is not JSON → GET returns empty, PUT starts a fresh document with just that date.
- Integration: a request with no valid Access token never reaches the route (401), via `createFetchHandler` with a failing `verify`.
- Edge: GET with `POST` method → 405 with `Allow`.

**Verification:** Tests pass; `test/worker/api.test.js` and `send.test.js` unchanged in outcome.

---

- [ ] **U3: PDF reader for the first load** (hard: Opus)

In plain words: a committed script that reads a folder of old Order of Service PDFs and writes out the history plus a report, without keeping any names.

**Goal:** Turn the downloaded PDFs (both layouts and the 2024 variant) into the history document and the R4 report.

**Requirements:** R2, R3, R4

**Dependencies:** U1 (song matching for the report's checks)

**Files:**
- Modify: `package.json` (add `pdfjs-dist` to devDependencies; add a script such as `history:build`)
- Create: `scripts/hymn-history/extract.mjs` (PDF → text lines of the left copy)
- Create: `scripts/hymn-history/parse.js` (pure: lines + file name + email date → `{ date, songs, problems }`)
- Create: `scripts/hymn-history/build.mjs` (folder + manifest + optional existing document → `history.json` and `report.md`)
- Test: `test/history/parse.test.js`, `test/history/extract.test.js`, `test/history/build.test.js`

**Approach:**
- **Input folder** (outside the repo): the PDFs plus `manifest.json` listing, per PDF, the file name, the email's date and the Gmail message id. The script takes the folder path as an argument and writes only into that folder.
- **Extract:** `pdfjs-dist` legacy build in Node; keep text items whose x is in the left half of the page (choice 28), group by line position, join. If the left half has no song lines, fall back to the whole page with exact repeat lines removed, and note it.
- **Date:** from the header ("Order of Service for 26 September" / "Order of Service for Sep 19") with `parseLooseDate`, year from the file name when it has one (`… 26 September 2026.pdf`), else nearest to the email's date. No date → the PDF is listed in the report and skipped.
- **Lines** (directional; real headings to be confirmed in U4):
  - `Invocational:` / `Invocational Hymn -` → `invocational`.
  - `Hymn:` lines in order → `postOffering`, `beforeSermon`, `closing`.
  - `Kids Song` → `kids`.
  - Numbered or title lines in the Praise & Worship part (both blocks in 2024) → `pw`.
  - Separators accepted between number and title: ` – `, ` - `, `: `, a space. Trailing key and modulation stripped (`- C`, `-Eb`, `– C → D`) when they match the app's key list (`src/data/keys.js`).
- **Only song lines are kept.** People, classes and other lines are never copied into any output. A line inside a song part that does not read as a song is listed in the report (owner-only, outside the repo) and left out (R4).
- **Build:** one service per Sabbath; later email wins on a clash (choice 30). Merge with an existing document if given (`--existing`), app-saved dates winning (choice 25). Report: services read, date range, Saturdays in the range with no PDF, PDFs skipped and why, unreadable lines, number/title disagreements, out-of-hymnal numbers with titles, non-Saturday dates, fallback-extraction PDFs.

**Execution note:** Write the parser test-first from the line examples in this plan and the origin document; when U4 meets a new real pattern, add a synthetic test line for it before changing the parser.

**Patterns to follow:** `test/pdf-emoji.test.js` (render the app's own PDF in Node with `FONT_BASE_OVERRIDE`), `src/prefill/pastor.js` and its tests (line-pattern reading of messy real text from synthetic fixtures).

**Test scenarios:**
- Happy path (app layout): lines `92 – This is My Father’s World – C → D`, `Kids Song – I’m in The Lord’s Army – C`, `Invocational: 478 – Sweet Hour of Prayer – A`, three `Hymn:` lines → 1 pw, 1 kids, invocational, postOffering, beforeSermon, closing in that order; no keys in the output.
- Happy path (other layout): `163 At the Cross - C`, `Invocational: 661 Holy Holy Holy -Eb`, `Hymn: 515 The Lord is My Light - F`; header `Order of Service for Sep 19`, file `Order of Service .pdf`, email dated 2026-09-17 → date 2026-09-19.
- Happy path (2024): `343 - I Will Sing of My Redeemer`, `109: Marvellous Grace`, `Invocational Hymn - 1024 Holy Holy`, two Praise & Worship blocks → all pw lines kept in order; invocational stored as title "Holy Holy", no number.
- Edge: year: header "Jan 6" with an email dated 2024-01-04 → 2024-01-06; header "Dec 28" with email dated 2025-01-02 → 2024-12-28.
- Edge: title ending in a key-like word ("Stand Up! Stand Up for Jesus! – G") → key removed, title intact; a title with an inner hyphen kept whole.
- Edge: number disagrees with title (`92 – Amazing Grace`) → stored as 92 with the hymnal title; listed in the report.
- Error: a garbled line inside the hymn part → left out and listed; no guess.
- Privacy: a synthetic sheet with invented names on AV, pianist and class lines → none of those names appear in `history.json` (assert on the whole output string).
- Integration (extract): render `OrderOfServicePDF` with invented songs in Node, run the extractor → each song line once (not twice), parsed back to the same songs.
- Build: two PDFs for the same Sabbath → the later email's wins; an existing document with 2026-12-19 plus PDFs up to 2026-09-26 → both kept; an existing date also in the PDFs → existing wins.
- Build: services on 2026-09-12 and 2026-09-26 only → report lists 2026-09-19 as a week with no PDF.

**Verification:** Tests pass with synthetic data only; `npm run check:privacy` passes; nothing under `scripts/` or `test/` holds a real name or address.

---

- [ ] **U4: Run the first load** (hard: Opus, run as a `general-purpose` helper because it needs the Gmail connector; owner present)

In plain words: an agent on the owner's PC downloads the old PDFs from Gmail, runs U3's script, shows the owner the report, and, with the owner's yes, puts the history into the live store.

**Goal:** The live store holds the history from January 2024 to 26 September 2026 before the app change goes live.

**Requirements:** R2, R4, R5; success criterion "spot check of ten services"

**Dependencies:** U3 merged into the working branch (not necessarily into main); Wrangler signed in on the owner's PC.

**Files:** None in the repo. Everything lives in `~/hymn-history-load/`. Parser fixes found here go back into U3's files with new synthetic tests.

**Approach:**
1. Search Gmail with `filename:pdf filename:(order service)` (`mcp__claude_ai_Gmail__search_threads`, following pages), read each message (`get_message`) for its date, and download each matching attachment (`download_gmail_attachment`) into `~/hymn-history-load/pdfs/`. Write `manifest.json` (file, email date, message id). Skip PDFs that are not an Order of Service and say so.
2. Run the U3 build script on the folder. Read `report.md`.
3. If the report shows a pattern the parser missed, fix U3 (synthetic test first), re-run.
4. Spot check ten services (success criterion): at least two from each of 2024, 2025 and 2026, and from both layouts; compare each against its PDF song by song; record the result in the report.
5. Show the owner the report summary in plain words: services read, date range, weeks with no PDF, unreadable lines, out-of-hymnal numbers (this answers deferred question 2), spot-check result. **Owner's yes needed before step 6.**
6. Read any existing `hymn-history:v1` from the live store (`wrangler kv key get --remote`), merge with `--existing`, then write with `wrangler kv key put --remote --binding MAIL`. Read it back and check the count of services.
7. Nothing from this unit is committed. The folder stays as the backup copy.

**Patterns to follow:** `docs/plans/2026-12-18-001-…` "What happened first" (a recorded one-off operation against live Cloudflare).

**Test scenarios:** Test expectation: none in the repo -- this is an operation, checked by the spot check and the read-back.

**Verification:** Owner has seen the report; ten-service spot check matches; the live key reads back with the expected number of services; `git status` in the worktree shows no PDF, manifest or history file.

---

- [ ] **U5: Load the history in the app and save on send or share** (mechanical: Sonnet)

In plain words: the private app fetches the history when it opens, and after a send or share it quietly saves that week's songs.

**Goal:** A history context available to the form (or `null`), and saving wired into the Send panel.

**Requirements:** R1, R6, R7, R8, R19, R20

**Dependencies:** U1, U2

**Files:**
- Create: `src/history/client.js` (`fetchHistory`, `saveWeek`)
- Create: `src/history/context.js` (React context; value `null` or `{ index, matcher, serviceIso, hymnal }`)
- Modify: `src/App.jsx` (load under `__PREFILL__` with dynamic `import()`, provide the context; `buildPdf` also returns the form's songs)
- Modify: `src/components/SendPanel.jsx` (save after `sent`, `shared` or the Send/Share fallback `downloaded`; not after `cancelled` or `needs-tap`)
- Test: `test/history/client.test.js`, `test/components/SendPanel.test.jsx`, `test/build-variants.test.js`

**Approach:**
- `fetchHistory`: same-origin GET with `redirect: 'manual'` and a timeout, as `src/send/client.js`; any failure, a login page, or zero services → `null` (choice 4, R19).
- `saveWeek({ date, songs })`: PUT; returns `true`/`false`; never throws. Skipped when `songs` is empty or `date` is null (choice 23).
- In `SendPanel`, the save starts after the success message is shown and is not awaited before it (R8). On failure the message gains " The hymn history wasn't updated." (choice 24). The songs and date come from the built PDF's snapshot, so edits after pressing Send do not change what is saved.
- The context value is built once the history and the hymnal have loaded; the service date comes from the form's current date, so changing the date re-computes notes.

**Patterns to follow:** `src/send/client.js` (`timedFetch`, signed-out handling), `App.jsx` menu-items dynamic import, `test/components/SendPanel.test.jsx`.

**Test scenarios:**
- Happy path: send succeeds → one PUT to `/api/history/2026-12-19` with the form's songs; message "Sent to 3 people."
- Error (R8): send succeeds, PUT fails → message "Sent to 3 people. The hymn history wasn't updated."; the send result is not delayed by a slow PUT (PUT left pending, "Sent" already shown).
- Happy path: share returns `'shared'` → PUT made; `'cancelled'` → no PUT; `'needs-tap'` → no PUT until the later tap shares.
- Edge: Send/Share fallback `'downloaded'` → PUT made (choice 22); the Generate PDF button → no PUT.
- Edge: send fails, then "Share instead" succeeds (mode `both`) → one PUT.
- Edge: form with no songs → no PUT.
- Error: `fetchHistory` given 401, a 200 HTML page, a timeout, or `{ services: {} }` → `null`.
- Integration (R20): the Pages build's bundle contains no `api/history` string; the cf build's does.

**Verification:** Tests pass; the Pages build is byte-for-byte free of the history client.

---

- [ ] **U6: "Last sung" notes on every song box** (mechanical: Sonnet)

In plain words: the grey or amber line under each picked song, and "Already in this service".

**Goal:** Every filled song box shows its note when the history has loaded; nothing otherwise.

**Requirements:** R9-R13, R19

**Dependencies:** U1, U5

**Files:**
- Modify: `src/components/SongRow.jsx` (read the context; render the note alongside any existing `note`)
- Modify: `src/components/OrderForm.jsx` (work out duplicate keys once for the whole form and pass them down, or put them in the context)
- Modify: `src/components/PraiseWorshipSection.jsx`, `src/components/HymnsSection.jsx` (pass the slot kind and duplicates)
- Modify: `src/styles.css` (grey and amber note styles using `--muted` and `--amber-*`)
- Test: `test/components/SongNote.test.jsx` (or extend `test/components/states.test.jsx`)

**Approach:**
- The note sits inside `.song-row__note`, below any prefill `FieldFlag` note, as plain text (no `aria-live`; it is read with the row via `aria-describedby`).
- Notes are screen-only. The PDF component never receives them (R13); add a check that the PDF state has no new fields.

**Patterns to follow:** `FieldFlag` and `.song-row__note`; the amber palette already used for "check" flags.

**Test scenarios:**
- Happy path: history with 92 on 2026-10-24, form 2026-12-19, box holds 92 → grey "Last sung 8 weeks ago".
- Happy path: 92 on 2026-12-05 → amber "Sung 2 weeks ago"; on 2026-12-12 → "Sung last week".
- Happy path: a song not in the history → grey "Never sung here".
- Happy path (R12): 92 in two Praise & Worship boxes → both show "Already in this service" with the last-sung text.
- Edge: changing the form's date from 19 Dec to 26 Dec → notes move by a week.
- Edge: empty box → no note.
- R19: context `null` → no notes at all, including no "Already in this service".
- R13: the PDF rendered from a form with notes showing contains none of the note texts (render to text or inspect the state passed).

**Verification:** Tests pass; with the history context absent the form renders exactly as before (snapshot or existing component tests unchanged).

---

- [ ] **U7: Suggestions in an empty song box** (mechanical: Sonnet; if a Sonnet builder fails on the focus and tap handling, retry on Opus)

In plain words: tapping an empty song box shows 8 overdue songs and 4 never-sung hymns; typing switches to the normal search.

**Goal:** R14-R18 in the Praise & Worship boxes, the four hymn boxes and the Kids Song box.

**Requirements:** R14-R19

**Dependencies:** U1, U5

**Files:**
- Modify: `src/components/HymnSearchInput.jsx` (open a suggestions list on focus when number and title are empty; a heading row "Never sung here" before the second group)
- Modify: `src/components/SongRow.jsx` (the Kids Song title-only box gets the same list, kids rules, title-only fill)
- Possibly create: `src/components/SuggestionList.jsx` (shared list rendering and keyboard handling)
- Modify: `src/styles.css` (meta text "14 weeks ago · sung 6 times", group heading)
- Test: `test/components/HymnSearchInput.test.jsx`, `test/components/KidsSongSuggestions.test.jsx`

**Approach:**
- Lines read like "520 He Hideth My Soul · 14 weeks ago · sung 6 times"; a song with no number shows no number.
- Picking calls the same `pickSuggestion` path as search results today (R17), so number and title fill together.
- Existing keyboard (Down into the list, Up/Down, Escape) and close rules (outside tap, tab away, phone blur) apply to the new list unchanged. The group heading is not a button and is skipped by arrow keys.
- Context `null` → focus on an empty box does nothing new (R19).

**Patterns to follow:** the existing `.suggestions` list and its tests in `test/components/HymnSearchInput.test.jsx`.

**Test scenarios:**
- Happy path: focus an empty Praise & Worship title box → 8 overdue lines then "Never sung here" and 4 hymns.
- Happy path: click "520 He Hideth My Soul" → number 520 and its title fill; the list closes; the note now shows.
- Happy path (R17): type "Ama" → the normal search replaces the suggestions; clear the text → suggestions return on next focus.
- Edge: typing a number in the number box → suggestions close.
- Edge (R16): a song sung last week and a song already in another box are absent.
- Edge: Closing Hymn box → no title-only songs in the list.
- Happy path (R18): Kids Song box → only past Kids Songs; no "Never sung here"; picking fills the title only.
- Edge: a box that already has a song → focusing it shows nothing new.
- Edge: keyboard: Down from the title reaches the first suggestion; arrow keys skip the group heading; Escape returns to the title.
- R19: context `null` → focusing an empty box opens nothing.

**Verification:** Tests pass; existing `HymnSearchInput` tests pass unchanged.

---

- [ ] **U8: Docs, owner's merge, and the live check** (mechanical: Sonnet for the docs; the merge and live check are the owner's)

In plain words: describe the feature and the store key in the setup guide, then the owner merges and checks it on the real site.

**Goal:** The feature is documented, live, and checked against the success criteria.

**Requirements:** All; success criteria

**Dependencies:** U4 done (history in the live store), U5-U7

**Files:**
- Modify: `docs/cloudflare-setup.md` (the `hymn-history:v1` key, how to back it up and restore it with Wrangler, the first-load folder outside the repo)
- Modify: `README.md` (one line: the private copy shows hymn history)
- Test expectation: none -- documentation and an owner-run check.

**Approach:**
- Run the full test suite and `npm run check:privacy` before asking.
- **Ask the owner before merging the PR to main.** Merging deploys both the GitHub Pages copy and the Cloudflare Worker automatically.
- After the deploy, the owner (or an agent with the owner's OK) checks on worship.brandongreen.app: on the 19 Dec 2026 form, a hymn from the 26 Sep 2026 PDF shows grey "Last sung 12 weeks ago"; a signed-out request to `/api/history` is refused; the GitHub Pages copy shows no notes. (The amber case cannot be seen live until two app-saved weeks exist, because of the 11-week gap; U1 and U6 tests cover it.)
- After the first real send (19 Dec 2026 or later), the next week's form shows those songs as "Sung last week" (success criterion), and an empty Praise & Worship box can be filled from the suggestions without typing.

**Verification:** Owner has said yes to the merge; the live checks above pass.

## System-Wide Impact

- **Interaction graph:** `App` → history context → `SongRow`/`HymnSearchInput` in every section; `SendPanel` gains a post-success save. The Worker's `handleApi` gains two routes ahead of its GET-only guard.
- **Error propagation:** every history failure ends in "no history" (no notes, no suggestions) or one extra sentence after a send. No history error reaches the PDF build, the send route, or prefill.
- **State lifecycle risks:** read-replace-write of one KV document can lose a save if two land within the same minute (choice 2). The first load merges rather than overwrites (choice 25). The local folder is the only backup of the 2024-2026 load; `docs/cloudflare-setup.md` says how to restore it.
- **API surface parity:** the Pages copy has no Worker, so it gets nothing (R20); the build-variants test guards this.
- **Integration coverage:** the Access check in front of the new routes (U2), the Pages bundle check (U5), the real-PDF extraction round trip (U3).
- **Unchanged invariants:** the PDF layout and content, the email, `/api/send`, the prefill merge rule, the draft format, `wrangler.jsonc`, KV keys used by email intake and notifications.

## Risks & Dependencies

| Risk | Mitigation |
|---|---|
| Unseen PDF layouts among the ~87 not yet opened | U4 reads the report before anything is stored; parser fixes go into U3 with synthetic tests; unreadable lines are left out, not guessed (R4). |
| Church members' names reaching the repo | Parser keeps song lines only; privacy test on synthetic names (U3); PDFs and outputs live outside the repo; `npm run check:privacy` before every commit. |
| Side-by-side duplicate not in the left half for some PDF | Fallback to exact-repeat removal, flagged in the report. |
| Lost save when two people send at once | Accepted (choice 2); the next send of that date rewrites it. |
| Wrong "same song" merges | Only exact title matches merge (choice 6); disagreements listed in the report. |
| First load written over app-saved weeks | Merge with app-saved weeks winning (choice 25); load before the feature merges. |
| Gmail connector available only on the owner's PC | U4 is scheduled with the owner present. |

## Where the owner is asked

1. **U4, before writing to the live store:** owner reads the first-load report and the ten-service spot check, then says yes to `wrangler kv key put --remote`.
2. **U4, Wrangler and Gmail:** the run happens on the owner's PC with the Gmail connector and Wrangler signed in; the owner approves the remote Wrangler commands when prompted.
3. **U8, before merging to main:** merging deploys the GitHub Pages copy and the Cloudflare Worker at once. No merge or manual deploy without the owner's yes.
4. **U8, live check:** the owner confirms the notes on the live site, and after the first real send that the next week shows "Sung last week".
5. **Any time:** veto any line in "Choices made in planning".

## Documentation / Operational Notes

- `docs/cloudflare-setup.md`: the history key, backup and restore with Wrangler, and that it holds no names.
- No new secrets, bindings or cron triggers.

## Sources & References

- **Origin document:** [docs/brainstorms/2026-12-18-hymn-history-requirements.md](../brainstorms/2026-12-18-hymn-history-requirements.md)
- Related code: `src/prefill/hymnal.js`, `src/components/HymnSearchInput.jsx`, `src/components/SongRow.jsx`, `src/components/SendPanel.jsx`, `src/send/client.js`, `worker/api.js`, `worker/send.js`, `worker/notify.js`, `src/pdf/OrderOfServicePDF.jsx`, `src/prefill/sabbath.js`
- Related plans: `docs/plans/2026-12-11-001-feat-email-prefill-cloudflare-plan.md`, `docs/plans/2026-12-18-001-feat-refresh-and-worship-subdomain-plan.md`
- Related PR: #18 (requirements and this plan)
