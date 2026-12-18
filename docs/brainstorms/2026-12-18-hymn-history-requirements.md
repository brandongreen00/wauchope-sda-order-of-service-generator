---
date: 2026-12-18
topic: hymn-history
---

# Hymn history: "last sung" notes and overdue suggestions

## Problem Frame

Whoever prepares the Order of Service picks about eight songs a week from memory. Nothing tells them that a hymn was sung a fortnight ago, or which well-known hymns have not been sung for months. The result is repeats that people notice, and good hymns that drop out of use.

The record already exists, but only as PDFs. The owner's Gmail holds about 90 weekly "Order of Service" PDFs, from January 2024 to 26 September 2026. A sample of three (the app's own layout, the other preparer's layout, and the oldest from 2024) all carry real text: hymn number, title and the slot it was sung in.

This feature turns that record into a hymn history that the private app uses in two ways: a "last sung" note on every picked song, and a short list of overdue hymns when a song box is empty.

## What the user sees

| Moment | What appears |
|---|---|
| A song is picked, sung 9 weeks before this service | Small grey note: "Last sung 9 weeks ago" |
| A song is picked, sung 2 weeks before or less | Amber note: "Sung 2 weeks ago" (or "Sung last week") |
| A song is picked, not in the record | Small grey note: "Never sung here" |
| An empty hymn box is tapped, before typing | About 8 overdue hymns, each with how long ago and how many times sung, then a "Never sung here" group |
| The user starts typing | The normal hymn search, as today |
| The Order of Service is sent or shared | That week's songs are saved to the shared record |

## Requirements

**The record**
- R1. The private app keeps one shared hymn history for the church: for each service date, the songs sung and the slot each was in (Praise & Worship, Kids Song, Invocational, the three hymns). Everyone signed in sees the same history.
- R2. The history is first loaded from the Order of Service PDFs in the owner's Gmail (about 90 services, January 2024 to 26 September 2026). Both PDF layouts found there must be read.
- R3. A song is identified by its hymnal number when it has one that the hymnal knows. Otherwise it is identified by its title, so kids' songs and songs from outside the hymnal (for example "1024 Holy Holy" in 2024) still count as the same song from week to week. Small differences in spelling, capitals and punctuation do not make a different song.
- R4. When the first load is done, the owner gets a short report: how many services were read, the date range, the weeks with no PDF, and any lines that could not be read as a song. Unreadable lines are left out, not guessed.
- R5. The 11 Sabbaths from 3 October to 12 December 2026 have no PDF in Gmail and are left out. The app does not warn about this gap.

**New weeks**
- R6. When a signed-in user sends or shares the Order of Service from the private app, that service's songs are saved to the shared history under its service date.
- R7. Sending or sharing again for the same service date replaces what was saved for that date, so a corrected version wins.
- R8. Saving to the history never delays or blocks sending. If the save fails, the send still goes and the user is told the history was not updated.

**"Last sung" note**
- R9. Every song box that has a song in it shows a small note saying when that song was last sung before the service date on the form: "Last sung N weeks ago", or "Never sung here".
- R10. If the song was sung within the 2 weeks before the service date (the previous Sabbath or the one before it), the note turns amber and reads "Sung 2 weeks ago" or "Sung last week". It is a warning only; the user can keep the song.
- R11. The note counts a song as sung whichever slot it was in. A hymn sung as the closing hymn two weeks ago is flagged when picked for Praise & Worship.
- R12. The same song picked twice on this week's form gets its own amber note ("Already in this service").
- R13. Notes do not appear on the PDF or in the email. They are for the person preparing the service.

**Suggestions**
- R14. Tapping an empty hymn box shows, before anything is typed, about 8 hymns that have been sung here before, ordered by longest since last sung. Each line shows the number, title, how long ago, and how many times it has been sung (for example "520 He Hideth My Soul · 14 weeks ago · sung 6 times").
- R15. Below them is a "Never sung here" group: a few hymnal hymns with no entry in the record.
- R16. Suggestions leave out songs already on this week's form and songs sung in the last 2 weeks.
- R17. Picking a suggestion fills the box exactly as picking a search result does today. Typing replaces the suggestions with the normal search.
- R18. The Kids Song box suggests only songs that have been sung as the Kids Song, and has no "Never sung here" group.

**When the history is not there**
- R19. If the history cannot be loaded, the form works exactly as it does today, with no notes and no suggestions. Nothing about the history can stop an Order of Service being made.
- R20. The public GitHub Pages copy is unchanged: no history, no notes, no suggestions.

## Success Criteria
- Picking a hymn that is in a PDF from two weeks before the service date shows the amber note; picking one from nine weeks before shows the grey note with the right number of weeks.
- A spot check of ten services from the first load, across both layouts and all three years, matches the PDFs song for song.
- After a real send from the app, the next week's form shows those songs as "Sung last week".
- The person preparing the service can fill an empty Praise & Worship box from the suggestions without typing.

## Scope Boundaries
- No screen for viewing, adding or correcting history by hand.
- No reading of emailed PDFs after the first load. A week prepared outside the app is not recorded.
- No hunting down the 11 missing weeks.
- No suggestions by theme, sermon topic, season or key.
- No change to which hymns the pastor's email fills in; those boxes get the note like any other.
- Musical keys and the people named on old sheets are not part of the history.

## Key Decisions
- Suggest hymns sung before, plus a separate never-sung group (owner, 18 Dec 2026): the main list stays familiar to the congregation, and the second group is there for introducing new hymns.
- Always show the note, amber within 2 weeks (owner): one glance tells both "too recent" and "it's been a while".
- Suggestions live in the empty hymn box (owner): no new screen or button.
- New weeks are saved when the app sends or shares (owner): no extra step for the preparer. The cost is that a week made outside the app is missed.
- Leave the 11 missing weeks out (owner): the record corrects itself as new weeks are saved.

Defaults chosen in the write-up, which the owner may veto:
- Every slot counts, including the Kids Song (R11).
- "Weeks ago" is measured from the service date on the form, not from today (R9).
- Downloading the PDF does not save to the history; only send and share do (R6).
- Overdue order is simply longest since last sung, with the times-sung count shown so a one-off from 2024 is easy to spot (R14).
- Private app only (R20).
- The loaded history is kept in the private app's store, not in this public repo. The old PDFs name church members and are never committed.

## Dependencies / Assumptions
- The first load is a one-off job run with the owner's Gmail access. It is not a feature of the app.
- Only three of the roughly 90 PDFs have been opened so far. The rest are assumed to be in one of the same two layouts; R4's report shows where that is wrong.
- The other preparers will use the private app from now on (the setup guide went out on 18 December 2026). If they keep making PDFs elsewhere, their weeks will be missing.

## Outstanding Questions

### Deferred to Planning
- [Affects R2][Technical] How the first load runs: where the PDFs are read, and how the result reaches the private store without the PDFs or any member's name entering the repo.
- [Affects R3][Needs research] How often the 2024 sheets use numbers from another songbook, and whether the title alone identifies those songs well enough.
- [Affects R6][Technical] Whether "share from phone" can report back that the share went ahead, or whether the save happens when the share sheet is opened.
- [Affects R15][Technical] How the "Never sung here" group is chosen from several hundred hymns (random, by number, changing each week).
- [Affects R1][Technical] How quickly a save by one user shows up for another, given the store's delay.

## Next Steps
-> /ce-plan for structured implementation planning
