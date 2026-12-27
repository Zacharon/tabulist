# Following Congress

Open `/congress` from the home page. Enter a ZIP code or choose a state and district. ZIP lookup loads the district table and matches it in the browser. If a ZIP covers multiple districts, choose one. Check the seats shown before saving. A vacancy or missing record can leave a gap.

- **This week** covers Monday through Sunday in Eastern time. Check the latest roll-call date when the week is empty. `/congress#all` searches all loaded votes by chamber, bill citation, title or topic.
- **Roll calls** use a link such as `/congress#vote-119-house-743`. The key uses the Voteview number within a Congress and chamber. Official session numbers can differ. The tally covers all recorded positions. The searchable name list shows current members with positions on file, using the seats in this copy.
- **Bill records** such as `/congress#bill-119-hr-6504` group votes linked to that measure and point to Congress.gov for the text, summary and status. The recorded motion matters. A vote on a procedure alone does not establish support for the underlying bill.
- **Take the quiz** at `/congress#quiz`. The quiz selects up to ten named roll calls with at least one comparable vote by a selected member. It balances chambers when possible, favors shared coverage and avoids repeating a subject within a chamber. Results show each member's matches over comparable votes. Skips, missing positions, other chambers, present and nonvoting records cannot count as disagreement. Review individual answers or start over.
- **Save on this device** keeps the Congress number and selected member IDs in the current browser. Anyone using that browser profile can see them. A different Congress or an inconsistent roster requires a fresh choice. Forget saved members removes the selection. ZIP codes and quiz answers are excluded from the saved record. No sign-in or cross-device synchronization is available.

## Reading the records

The static exporter and database-backed route both provide `/data/v1/congress.json`. Read `asOf` and `congress` with the file. Each member's `positions[vote.line]` describes a vote in that same download. Codes are `y` for yea, `n` for nay, `p` for present, `x` for not voting and `-` for no record. Never combine lines from separate downloads. The database-backed route uses a read-only transaction and caches the result for five minutes. The static copy changes with a new export.

Agents can read the same file, use `votes.list` where enabled or follow the same labeled controls in an authorized browser. The quiz uses the shared functions in `packages/core/src/quiz.ts`. No remote API reads or edits browser preferences. For payment queries, see [Following campaign payments](PAYMENTS.md).

## Local verification

Run `pnpm check`. For a browser check, install the project's Playwright Chromium, set `CONGRESS_FILE` to the absolute path of an exported 119th Congress JSON file with Wisconsin and Illinois records and run `node --test scripts/check/constituent-flow.test.mjs` from the repository root. The test bundles the static client, intercepts requests locally and fixes the clock to the latest vote. It uses the web build's CSS when present. Set `TABULIST_PROOF_DIR` to an existing directory to capture the mobile views. The test is specific to the reviewed payment editions and district table used here.
