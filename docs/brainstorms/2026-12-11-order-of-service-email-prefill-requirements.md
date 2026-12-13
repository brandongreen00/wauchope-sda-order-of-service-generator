---
date: 2026-12-11
topic: order-of-service-email-prefill
---

# Order of Service: private copy that prefills from email

## Problem Frame

Each week the order of service is typed into this generator by hand. Most of what goes in it is already in two emails the owner receives:

- **The church bulletin** (a MailerLite newsletter, sent mid-week) lists the roster for the coming Sabbath: who does AV, who plays piano, who is on the music team, and who leads each adult Sabbath School class.
- **The pastor's "worship details" email** (sent in the days before the Sabbath) names the hymns and says whether there is a children's story.

The goal is a private copy of the generator at `brandongreen.app/order-of-service-generator` that opens with those details already filled in. The owner then checks them, adds the parts no email covers (the Invocational hymn, Praise & Worship songs, the Kids Song and all keys), and downloads the same PDF as today. It must cost nothing to run and must only open for approved people.

The public GitHub Pages copy stays as it is, as a backup with no prefill.

```mermaid
flowchart LR
  G[Owner's Gmail] -- "filter: bulletin + pastor only" --> E[Private address on brandongreen.app]
  E --> W[Cloudflare Email Worker]
  W --> S[(Saved emails, last 8 weeks)]
  D[Owner's phone or computer] -- "email code, once a month" --> A[Cloudflare Access]
  A --> P[Generator at brandongreen.app/order-of-service-generator]
  P -- "prefill" --> S
  P -- "PDF built on the device" --> D
```

## Requirements

**Getting the emails to Cloudflare**
- R1. A Gmail filter in the owner's account forwards every new email from the bulletin sender and from the pastor's address to one private address on `brandongreen.app`. No other mail leaves Gmail.
- R2. A Cloudflare Email Worker on that address saves each email it receives. The address is a long random string and is kept out of this public repository. The worker keeps only:
  - emails sent by the bulletin sender or the pastor that carry a valid digital signature from that sender's mail system (Gmail's filter forwarding leaves these signatures intact);
  - emails the owner forwards by hand (R4) that carry a valid signature from the owner's Gmail.

  "Sender" means whoever sent the email that reached the owner's Gmail. A guest preacher's or member's email that the pastor passes on counts as the pastor's (appendix emails 2 and 6). Anything else is dropped, so someone who learns the address cannot plant fake roster or hymn data just by typing a From line. A test proves that a spoofed email is dropped.
- R3. Saved emails are deleted after 8 weeks.
- R4. Escape hatch: the owner can forward any email by hand to the same address (accepted under R2's signature rule), and it is read as whichever kind it is. This covers a guest preacher writing to the team directly, or the filter missing one.
- R5. No Google password, app password or Gmail API key is stored anywhere.

**Reading the bulletin**
- R6. The app uses the bulletin for the coming Sabbath (the next Saturday, Sydney time) and reads its "THIS WEEK" roster into the form:

  | Form field | Bulletin label |
  |---|---|
  | AV | Audio/Visual (once written "Studio/Visual") |
  | Pianist | Pianist |
  | Song Team | Music Team |
  | Front of Church | Front Adult Class Leader |
  | Back of Church | Back Adult Class Leader |
  | Seeker's (Hall) | Seeker's Study Leader |
  | 3 Angels Class | 3AM Study Leader |

- R7. If that bulletin has not arrived yet (they land on Wednesday night), the app uses the "NEXT WEEK" block of the previous bulletin, labelled "from last week's bulletin, may change". If neither exists, those fields stay empty.
- R8. Values are copied as written (e.g. "Name & Name", or a comma list for the music team). The placeholders "TBA" and "Musicians" are copied but highlighted so the owner decides what to print.

**Reading the pastor's worship details**
- R9. The app looks at the pastor's emails from the 7 days before the coming Sabbath and finds the ones that give worship details (hymns and/or a children's story). It ignores his other emails (prayer meetings, newsletters, business meetings). If more than one qualifies, the newest wins, so corrections are honoured.
- R10. The hymns named fill Hymn (post-offering), Hymn (before sermon) and Closing Hymn, in the order given. All of these count as the three hymns:
  - labels like "Opening / Before the sermon / Closing";
  - labels like "Hymn 1 / 2 / 3";
  - a plain list.

  The Invocational hymn is never filled from email.
- R11. Matching hymns to the hymnal:
  - A hymn given by number gets its title from the app's hymnal list.
  - A hymn given by title only is matched to the hymnal list.
  - A song not in the hymnal is filled in as a title with no number.

  Anything uncertain is flagged.
- R12. "To be chosen by the music team" leaves that slot empty, whether it is said of one hymn or all of them. The app says so.
- R13. Children's story:

  | The email says | The switch | Flagged? |
  |---|---|---|
  | One is offered ("Happy to tell a children's story", "Kids story: …", "Children's story: …") | On | No |
  | It is declined ("Children's story: NO…") | Off | Yes, because these usually say "unless someone offers" |
  | Nothing about it | On (the form's usual default) | Yes, marked "not mentioned" |

**The app**
- R14. The app lives at `brandongreen.app/order-of-service-generator` and runs on Cloudflare's free tier. No Raspberry Pi is involved.
- R15. Opening the app fills the form automatically:
  - the date (the coming Sabbath);
  - the seven roster fields;
  - the three hymns;
  - the children's story switch.

  The fields no email covers (Invocational, Praise & Worship songs, Kids Song, all keys and modulations) start empty, with no sample data, so last May's demo values can never slip into a real order of service.
- R16. Where each prefill came from is shown in a way that suits a phone:
  - One collapsed summary line sits above the form, e.g. "Prefilled from the 12 Dec bulletin and the pastor's email of 11 Dec · 3 flags".
  - Tapping it shows which bulletin and which email each prefill came from and when each arrived. It also shows the lines from the pastor's email that the hymns and children's story were taken from.
  - Each flag is a short written note under its field, in words rather than colour alone. It clears as soon as the owner edits that field.
- R23. Everything taken from an email is turned into plain text before it is stored or shown, and is always displayed as text, never as HTML. The page sets a strict content security policy, so a booby-trapped email cannot run code in the signed-in page.
- R17. Everything stays editable. Generating the PDF works exactly as today: it is built on the device and downloaded, and is never stored or sent anywhere.
- R18. If nothing has been saved yet, or reading an email fails, the form still works with a plain message. Prefill must never block making the PDF.

**Who can open it**
- R19. Cloudflare Access protects everything under `/order-of-service-generator`, including the data the prefill reads. The prefill data is served only under that path, and the Worker checks Cloudflare Access's sign-in token on every data request. The Worker's workers.dev and preview addresses are turned off, so nothing can reach the data around the sign-in. A check proves that a request without a sign-in gets the sign-in page or is refused. The allow-list starts with the owner's address only. More addresses can be added in the Cloudflare dashboard without code changes.
- R20. People sign in with a one-time code sent to their email address, and each device stays signed in for up to a month.

**Backup site and repository**
- R21. The GitHub Pages copy stays, built from the same code. When prefill is not available it behaves exactly as today.
- R22. This repository is public (the free GitHub Pages copy needs that). So no real names, email addresses or the private forwarding address go into code, tests or docs. Test emails are anonymised copies of real ones.

## Success Criteria

- On a Thursday or Friday the owner opens the link on their phone, checks the prefilled form, adds the Invocational hymn, Praise & Worship songs, Kids Song and keys, and has the PDF in about two minutes.
- On the five sample bulletins (Aug–Dec 2026) all seven roster fields come out right.
- On the six sample pastor emails, every hymn and children's story value is either right or flagged. None is wrong without a flag.
- The Cloudflare bill stays at $0.
- A device that has not signed in sees only Cloudflare's sign-in page. The saved emails cannot be fetched around it.

## Scope Boundaries

- No Raspberry Pi. If this ever moves home, strawberrypi is the pick (see Key Decisions).
- The app never logs in to Gmail and uses no Gmail API.
- The PDF layout and content do not change. The sermon title, speaker and children's story title are not added, even though the emails carry them.
- No prefill for Praise & Worship songs, the Kids Song or keys, because no email covers them.
- No history of past orders of service, and no emailing or sharing of the PDF.
- No backfill of old emails. Prefill starts with the first emails after setup, or with emails forwarded by hand.
- No AI model by default (see Deferred to Planning).
- No device certificates and no Cloudflare WARP client.

## Key Decisions

- **Gmail forwards to Cloudflare, instead of the app searching Gmail.** A read-only Gmail key would let anyone who took it read every email in the account, including password-reset emails for other services. Forwarding exposes only these two senders' mail. The cost is no look-back before setup, which R4 softens.
- **Cloudflare's free tier, instead of a Pi.** Once the emails land in Cloudflare, a Pi only adds a tunnel and things that can fail: home internet, the SD card, power. The Pis were surveyed on 2026-12-11 in case this changes:

  | Pi | State | Verdict |
  |---|---|---|
  | strawberrypi | Pi 4, 8 GB, 64-bit OS, power healthy, Docker and auto-deploy already set up | Best |
  | rasperrypi | Pi 4, 4 GB, 32-bit Debian 11 card, past its security support | Reflash first |
  | blueberrypi | Pi 3, 1 GB, under-voltage | Fix the power first |
  | blackberrypi | Pi Zero 2 W, 512 MB | Tight |

- **An email allow-list with month-long sign-ins, instead of locking to devices.**
  - It works on any phone.
  - Cloudflare's WARP app clashes with Tailscale on iPhone and iPad, because iOS runs one VPN at a time.
  - Access's own certificate check appears to be Enterprise-only. The free client-certificate route has to be installed on each phone by hand.
- **The app prefills and the owner reviews; it never generates the PDF automatically.** The pastor's emails vary too much in format to trust blindly (see the appendix).
- **The GitHub Pages copy stays as a backup**, built from the same code.

## Dependencies / Assumptions

- `brandongreen.app` is on the owner's Cloudflare account and has no website and no email today. This was checked on 2026-12-11: it uses Cloudflare nameservers and has no address or mail records.
- The bulletin format is stable: five bulletins from August to December 2026 all had the same 19 labels in the same order, each with a "THIS WEEK" and a "NEXT WEEK" block. The data is only in the HTML part, because the plain-text part is a "view in browser" stub. The bulletins arrive on Wednesday evening Sydney time (once on a Thursday morning).
- The bulletin's "NEXT WEEK" block can change before its own week: once the speaker changed between the two.
- Free-plan limits (Workers, storage, Email Routing, Access for up to 50 users) are assumed unchanged. Planning re-checks them.
- Gmail only forwards to an address after a confirmation code sent to that address is entered.

## Outstanding Questions

### Resolve Before Planning

(none)

### Deferred to Planning

- [Affects R14][Technical] Serving from a path on the bare domain. Cloudflare Pages attaches custom domains to whole hostnames, so the path probably needs a Worker route (a Worker with static assets) on `brandongreen.app/order-of-service-generator*`, with Access scoped to the same path. Confirm, including the DNS record the bare domain needs.
- [Affects R2, R6][Technical] Where the emails get read. It could happen in the Email Worker when an email arrives, when the app asks, or in the browser. A free Worker gets about 10 ms of processing per request, and a bulletin is about 150 KB of HTML.
- [Affects R1][Technical] How Gmail's forwarding confirmation code reaches the owner. For example, the Email Worker could pass Google's confirmation email on to the owner's inbox.
- [Affects R2, R4][Technical] How the Email Worker checks R2's signatures in practice. It could read Cloudflare's own authentication results (or ARC), or verify the signature itself. Also check whether the bulletin's and the pastor's signatures survive Gmail's forwarding unchanged, testing with real forwards early.
- [Affects R9–R13][Needs research] Fixed rules versus a small AI model (Cloudflare Workers AI has a free daily allowance) for reading the pastor's emails. Start with rules tested on the six samples. Consider the model only if rules miss.
- [Affects R6, R7][Technical] Date edge cases: Sydney daylight saving, and opening the app on the Sabbath itself or late on a Friday.

## Next Steps

-> `/ce-plan` for structured implementation planning.

## Appendix: pastor email formats seen (anonymised)

Six worship-details emails from July to December 2026:

1. "Opening: #286 Wonderful Words of Life / Before the sermon: #590 Trust and Obey / Closing: #518 Standing on the Promises", then "Happy to tell a children's story."
2. A guest preacher's email, forwarded by the pastor: a bullet list "204 – Come, Thou Long Expected Jesus." (three lines), then "KIDS STORY: How Smart are Ants? – (name)".
3. "Hymns:" then three lines like "618 Stand Up, Stand Up for Jesus", then "Happy to do a children's story."
4. "Children's story: NO, unless someone is willing to provide one" and "Hymns to be selected by music team appropriate to the theme".
5. "Children's story: What are you afraid of?" and "Hymn 1 – to be chosen by the local praise and worship team. Hymn 2 – Power in the Blood 294. Hymn 3 – Onward Christian Soldiers 612".
6. A member's email, forwarded by the pastor: "Hymn 1. "Does Jesus Care"", "Hymn 2 "Onward Christian Soldiers"", "Hymn 3 Creation Song…" (a song that is not in the hymnal). It has no numbers and says nothing about a children's story.

The pastor's other emails in the same weeks (prayer meetings, newsletters, business meetings) carry no worship details and must be ignored.

## Deferred / Open Questions

### From 2026-12-11 review

- **Loading, empty, error, signed-out and stale states not defined** — R18 (with R15, R7) (P1, design-lens with product-lens and adversarial, confidence 0.85)

  R18 says "a plain message" but gives no content for the states the owner will actually hit:
  - the fetch is still in progress on mobile data;
  - nothing has been saved yet;
  - one email failed to parse;
  - the sign-in expired mid-fetch;
  - only last week's "NEXT WEEK" data exists.

  Without these, a build may block the form while it loads, or show stale data as if it were current. If the Gmail filter or the forwarding quietly stops, nothing tells the owner, and a stale roster could be printed. Decide each state's message, whether the form is usable during it, that prefill never overwrites typed fields, and a warning when no bulletin has arrived in over about 9 days.

  <!-- dedup-key: section="r15 r18 r7" title="loading empty error and stale states not defined" evidence="If nothing has been saved yet, or reading an email fails, the form still works with a plain message." -->

- **Empty-start form conflicts with "behaves exactly as today"** — R15 vs R18 / R21 (P2, coherence with feasibility, confidence 0.70)

  Today the app starts with last May's demo values. R21 says that without prefill the app behaves exactly as today, which would show those values, while R15 says no real order of service can ever contain them. So the backup copy, or the private copy when R18's fallback runs, could either keep or drop the demo values, and two builders could choose differently. Decide whether every copy starts empty, or only the private one. Either way the build needs a separate base path and deploy target for the private copy.

  <!-- dedup-key: section="r15 vs r18 r21" title="emptystart form conflicts with behaves exactly as today" evidence="The fields no email covers (Invocational, Praise & Worship songs, Kids Song, all keys and modulations) start empty, with no" -->

- **Uncertain hymn match: flag behaviour unspecified** — R11 (P2, design-lens with scope-guardian, confidence 0.70)

  R11 says "Anything uncertain is flagged" and that titles are "matched to the hymnal list", but it does not say what counts as uncertain. It also does not say how a title-only match is shown, or whether the owner can see or choose among candidates. On a phone, a wrong hymn with no flag would be printed for a church service, and the "never wrong without a flag" success criterion depends on this rule being concrete. Settle the rule, for example: an exact match ignoring case and punctuation fills the hymn with no flag; a close match, or a number whose title disagrees with the email, is flagged and shown next to the email's wording. Also decide whether title matching belongs in the first version at all.

  <!-- dedup-key: section="r11" title="uncertain hymn match flag behaviour unspecified" evidence="A hymn given by title only is matched to the hymnal list." -->
