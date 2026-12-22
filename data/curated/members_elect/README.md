# House members-elect

Who won each House seat, as listed by the Clerk of the House before the new Congress
is sworn in. One file per Congress, named for it (`120.yaml`).

The files are written by a script, not by hand:

1. Download the Clerk's unofficial member-elect list (XML) from
   `https://clerk.house.gov/xml/lists/`.
2. Run `pnpm exec tsx scripts/members-elect.ts <list.xml> <congress>`.
3. Run `pnpm curate:validate` and read the diff before opening a PR.

The Clerk marks the list unofficial, and the site says so wherever a winner is shown.
A seat with no winner in the file is shown as not listed; it is never guessed. The
list covers the House only: Senate winners are not in it.

```yaml
schema_version: 1
congress: 120
source_url: https://example.org/member-elect-data.xml
published_on: '2026-12-17'
winners:
  - { state: 'ZZ', district: 3, bioguide: X000000, name: "Example Name", party: Democrat, elected_on: '2026-11-03' }
```
