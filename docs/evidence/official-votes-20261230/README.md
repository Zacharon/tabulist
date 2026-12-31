# Every vote against the official record (2026-12-30)

The site takes votes from Voteview. This compared what the public site served on December 30, 2026
with the files the House Clerk and the Senate publish themselves, for the 118th and 119th Congress.

| | |
|---|---|
| Official roll calls | 3,676 (House 1,986, Senate 1,690) |
| On the site | 3,668. The other 8 are House quorum calls, which take attendance |
| Votes by current members compared | 917,379 |
| Shown the wrong way round | 3 |
| Wrong totals | 3, on the same roll calls |
| Wrong day | 1. Senate vote 74 of 2025 was cast at 11:51 p.m. and Voteview gives the next day |

Also worked out again from the official files alone, for the 119th Congress:

| Claim on the site | Result |
|---|---|
| Missed and eligible votes of each member | 537 of 537 the same |
| "Two senators voted the same way on X of Y votes" | 47 of 50 states the same. California, Colorado and Maryland were off by one, because of the three votes |

## The three votes

Each senator asked for the change within five days, and the Senate agreed. Its own file has the
changed vote. Voteview still had the first one on December 30, 2026.

| Senate vote | Senator | Voteview | Senate | In the senator's words |
|---|---|---|---|---|
| [26 of 2025](https://www.senate.gov/legislative/LIS/roll_call_votes/vote1191/vote_119_1_00026.htm), Burgum for Interior | Padilla | Nay, 79 to 18 | Yea, 80 to 17 | ["I voted nay. It was my intention to vote aye."](https://www.govinfo.gov/content/pkg/CREC-2025-02-04/html/CREC-2025-02-04-pt1-PgS574.htm) |
| [89 of 2025](https://www.senate.gov/legislative/LIS/roll_call_votes/vote1191/vote_119_1_00089.htm), cloture on Greer | Bennet | Yea, 55 to 42 | Nay, 54 to 43 | ["I voted aye. It was my intention to vote no."](https://www.govinfo.gov/content/pkg/CREC-2025-02-26/html/CREC-2025-02-26-pt1-PgS1383.htm) |
| [114 of 2025](https://www.senate.gov/legislative/LIS/roll_call_votes/vote1191/vote_119_1_00114.htm), cloture on Slater | Alsobrooks | Yea, 77 to 19 | Nay, 76 to 20 | ["It was my intention to vote no."](https://www.govinfo.gov/content/pkg/CREC-2025-03-12/html/CREC-2025-03-12-pt1-PgS1686-2.htm) |

## After the change

The real member list and Voteview files were imported into an empty database with the new code. It
wrote 421,093 positions and changed 3 of them. The public vote file built from that database was then
checked against the 119th Congress roll calls: 413,468 votes by current members, none different. Only
the day of vote 74 is left. The public site itself shows the old votes until this is deployed.

Voteview may correct a vote in steps. The same files were imported again with only the totals of
vote 26 corrected. The public file came out the same, apart from the time and number of the import.

## Why nothing noticed

Each vote's page already compares the positions on file with the source's own totals. Voteview has
both from before the change, so they agree with each other. Only a second source could show it.

## What the check got wrong first

The first run reported 64 wrong votes. All 64 were its own mistake. It matched senators by state and
last name, and South Carolina had two Senators Graham in 2026. Lindsey Graham last voted on June 24
and that term ended on July 11. Darline Graham has voted since July 14. It now uses the Senate's own
member ids. `test_two_senators_of_one_name_and_state` holds that.

The first version could also pass without checking. A second AI model was asked to prove it wrong. It
removed the Senate's files, and the check still reported success. The same happened with an empty
member list, with two rows for one roll call and with any date at all for vote 74. It also showed that
the importer would have given 81 to 16 for vote 26 if Voteview corrected only the totals. The check
was then made to fail in those cases, and the importer to set the Senate's own totals.

A second round found more. The check took the leading name in a Speaker election from the site, so a
wrong name passed when the votes fitted it. It passed with two members under one id, with two roll
calls in one column, and when it had compared no votes. The importer would have put a March change on
a December vote with the same number and totals, and skipped its totals check when the senator had no
yea or nay. All of these now fail or stop the import, and tests hold each one
([what fails](../../INGEST.md#votes-changed-after-the-roll-call)).

A third round found three more. A vote of Lindsey Graham passed when the site showed it under Darline
Graham's name. An official file with totals and no votes passed. A last name passed when it was only
a part of another one. These fail now too: everyone on the site must be in office under the same id,
name and state, and the votes in each official file must add up to its totals. All 3,656 files with
totals do.

Then the command below was run as written, and it stopped with an error. For a roll call number that
does not exist, the Senate's site sends a redirect, which the download did not expect. No round had
noticed, because every run until then had used saved files. A first run into an empty folder now takes
about nine minutes and a later one under two. A test holds the answers of both sites.

A fourth round changed copies of the files again and found four ways past the check: two roll calls
with one page address, a House vote without its member id, an extra vote with a word that is not a
vote, and a column number that Python reads as 0 and the page does not. The importer kept the last of
two rows for one roll call, so the order of the rows decided whether a wrong one stopped it. All of
these fail now. None is in the real files: 1,030,797 votes in the 3,676 official ones, and all 113,721
roll calls Voteview lists since 1789.

A short last look found a fifth way, a roll call number written as 27.0, which a browser reads as 27.
That fails now as well.

On December 31 the command compared the same 917,379 votes on the public site, as it was before this
change. It reports these three roll calls and the accepted day of vote 74, and nothing else.

A nightly review on December 31 found two more ways past the upload check. It passed when a whole
chamber was missing from the build and that chamber's site did not answer, and it looked only at the
Congress in office, although the site publishes two. Both fail now, unless a chamber that has not voted
yet is named (`--no-votes-yet`), and tests hold both.

## Limits

- Votes are compared one by one for current members only, because the site publishes positions only
  for them. Votes of members who have left are covered by the totals.
- The list of who is in office, with names, states and Senate ids, comes from congress-legislators.
  The site uses it too, so a mistake in that list would not show. For a senator, the state in the
  Senate's file must be the same too, and the last name there must be part of the name on the site.
  The names in the Clerk's files are not compared, only the ids.
- Speaker elections are checked against the rule the site states: a vote for the leading name is a
  yea. The leading name is the one called most often in the Clerk's file, and the site must give the
  same one. The Clerk gives a total for each name, so yea and nay are counted from the votes. All
  7,168 votes and all 20 ballots follow it.
- Wording of results is not compared. Voteview shortens it on 12 roll calls.
- The page itself trusts the counts in its file. If they say that nobody voted, it shows no votes. The
  check fails on such a file.

## Repeat it

    python -B scripts/official-votes/check.py data/raw/official-votes --congress 118 --congress 119

Add `--site http://127.0.0.1:3000` to check a build on this computer instead of the public site.
