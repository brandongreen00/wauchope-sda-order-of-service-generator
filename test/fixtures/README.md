# Test fixtures

Every file here is a **made-up** sample email. All people, phone numbers,
street addresses, email addresses and links are invented. Addresses use only
`example.org`, `example.com` and `example.net`; links point at
`https://example.org/...`. The church is "Example Church" (bulletins) or
"Fairhaven" (pastor emails).

Real mail never goes in this folder. Real captures go only in
`test/fixtures-private/`, which is git-ignored. `npm run check:privacy` fails
if a tracked file holds a non-example address, a `.eml` file outside
`test/fixtures/`, or a token from the private denylist.

Each fixture carries an `X-Fixture-Envelope-To` header. It stands in for the
SMTP envelope recipient, which a saved `.eml` cannot hold: `intake@example.org`
is the accepted address, anything else must be rejected. Files use CRLF line
endings, and `.gitattributes` stops git from changing them.

## bulletins/ (class: bulletin)

Five weekly bulletins, named by Sabbath date. They are built, not scrubbed: a
newsletter-service-style HTML skeleton (preheader, nested layout tables, `<style>`
block) around a Rosters section that keeps the real markup and its quirks, with
every name invented. The names are the same invented set across all five, so a
person who serves in two weeks has the same name in both.

Each is `multipart/alternative`: a "view in browser" `text/plain` stub plus the
`text/html` part (quoted-printable, except `2026-11-21.eml`, which is 8bit).
The `Authentication-Results` line is first, signed `send.example.com`, with
`dmarc=fail` (the sending domain does not align with the From address).

Quirks kept in the roster markup:

- raw U+00A0 and `&nbsp;`, `&amp;`, curly U+2019 in "Seeker’s Study Leader";
- the colon inside `<strong>` (`Junior Lesson:`), outside it (`Speaker</strong>:`) or with the colon and a trailing space inside (`Elder on Duty: `);
- empty `<strong></strong>`, and a lone `<strong> </strong>` in the middle of a value;
- a leading space before a label, a label split by a no-break space ("Back Adult Class[NBSP]Leader"), "Studio/Visual" in the 2026-08-15 THIS WEEK block (it is "Audio/Visual" elsewhere);
- placeholders `TBA` and `Musicians`;
- CRLF between paragraphs, and a different number of empty `<p><br></p>` lines at the end of THIS WEEK.

The subject keeps the real `d/m/yyyy` pattern, including the inconsistent
leading zero (`15/08/2026` but `5/12/2026`).

## pastor/ (class: pastor)

The six formats of pastor worship email (origin requirements appendix), signed
`church.example.org`:

1. `1-2026-12-12-...`: Opening, Before the sermon and Closing with `#286`-style numbers, "Happy to tell a children’s story." `multipart/alternative` with an HTML part.
2. `2-2026-12-05-...`: forwarded guest list, "204 – Come, Thou Long Expected Jesus." x3 (en dashes), `KIDS STORY: ... - (name)`, a `From:/Sent:/To:/Subject:` block and the "CAUTION: External email" banner.
3. `3-2026-10-17-...`: a `Hymns:` heading with `618 Stand Up, Stand Up for Jesus` lines, "Happy to do a children’s story."
4. `4-2026-10-10-...`: "Children's story:" then "NO, unless someone is willing to provide one", and "Hymns to be selected by music team ..."
5. `5-2026-09-26-...`: `Hymn 1 - to be chosen by the local praise and worship team.`, `Hymn 2 - Power in the Blood 294`, `Hymn 3 - Onward Christian Soldiers 612`, and a story title.
6. `6-2026-10-31-...`: a forwarded member email with titles only (`Hymn 1. "Does Jesus Care"`, curly and straight quotes mixed), no story mention.

Negatives (a pastor email with no worship details; the readers must find nothing):

- `negative-prayer-meeting.eml`
- `negative-prayer-meeting-tonight.eml` ("Prayer Meeting Tonight at 7:15 pm")
- `negative-business-meeting.eml` (mentions "Hymn practice" in passing)

## forwarded/ (class: forward)

The owner's hand-forwards, `From: owner@example.org`, signed `example.org`:

- `owner-inline-forward-of-pastor.eml`: Gmail style, a `---------- Forwarded message ---------` block in the body.
- `owner-attachment-forward-of-pastor.eml`: the pastor email as a `message/rfc822` attachment.
- `owner-attachment-forward-of-bulletin.eml`: a bulletin as a `message/rfc822` attachment.

## rejected/

Mail the trust rule must refuse, built from the pastor's address:

- `dkim-fail.eml`: first `Authentication-Results` shows `dkim=fail`.
- `two-from-headers.eml`: two `From` headers.
- `display-name-spoof.eml`: display name is the pastor's address, the real address is `attacker@evil.example.net`.
- `forged-lower-authentication-results.eml`: a real first result showing `dkim=fail`, then a forged second one claiming `pass`.
- `wrong-recipient.eml`: `X-Fixture-Envelope-To` is not the intake address.
