# Sparty On season automation

The score updater runs entirely in GitHub Actions using ordinary Python and Sleeper's public API.
It needs no ChatGPT account, AI service, OpenAI subscription, or AI API key. The existing optional
Ask Sparty feature is separate; its availability does not control scores, playoffs or rollover.

## Installing the postseason fix and rookie draft tracker

1. Extract the update ZIP and merge its contents into the repository root. Include the hidden
   `.github/workflows` directory. Add `site-data/rookie-picks.js` to the existing `site-data/`
   directory and keep the other data files in place. The update ZIP leaves published scores,
   transactions and owner mappings untouched.
   The full-site ZIP is a separate local preview and backup with a December 22 snapshot.
2. Commit the changed files to the branch used by the site. The **Sleeper weekly update** job
   explicitly checks out `main`. Start a **new** run on main after the fix is merged.
3. In **Actions → Sleeper weekly update → Run workflow**, keep **dry_run** checked.
   Leave **baseline_ref** and **owner_changes** blank for a normal update. The job builds and verifies
   the candidate in a temporary checkout and skips the push. Review the regular week, playoff round
   and pending confirmations in the job summary.
4. Run it again with **dry_run** unchecked to publish now, or let the next scheduled run publish.
   Check the data commit, Pages build and **Current Season → Playoffs**. If the summary says nothing
   changed, the live snapshot may already be up to date. Look at the bracket and its confirmation
   status as well as the regular-season week.
5. Open **Current Season → Draft Picks** on the published site. Look for 48 picks across four
   rounds and a **Checked** timestamp. The separate **Sleeper rookie pick update** workflow
   starts on its own schedule. You can also run it from Actions for an immediate saved update.

The weekly job checks Tuesday at 6 AM, 11:13 AM and 12:43 PM Eastern and Wednesday at 8:13 AM.
In December and January it also checks Thursday at 12:13 PM Eastern, giving delayed bracket results
another opportunity to publish. The page footer shows the next scheduled check. Actual job starts
can vary. Daily transactions and weekly avatars use the same owner map. The score, transaction, avatar and rookie pick jobs
share a concurrency group. A push that conflicts with a human change fails safely.

## Why the December update stopped

The shared mapping check previously rejected Sleeper's `post_season` status before the playoff
code could run. The screenshot's exit code 2 came from that check. The workflow then exited with
code 1 to stop publication. The Node runtime warning was separate. The active workflows now use
Node 24-compatible actions, and optional forecasts run only after Weeks 2–13.

On December 22 the league reported Week 15 scored while its winners bracket still had empty
winner and loser fields. All 84 regular-season games matched the supplied archive. The four
quarterfinals matched the official pairings. The two other matchups were outside the title path.
The incoming bracket uses game **9** for first place. The updater follows the winner links from
the game marked `p: 1`, so placement-game numbers and array order cannot determine the champion.

## What happens without annual maintenance

| When | Automatic behavior |
| --- | --- |
| Regular season | Verify previously published games and add newly completed weeks. Rebuild standings, career totals, records, head-to-head, query data and the deterministic mascot fact collection. |
| End of Week 14 | Open Playoffs by default. Show provisional seeding until the official bracket arrives. Keep the final regular standings and matching Week 14 Max PF totals separate. |
| Weeks 15–17 | Show scored games awaiting bracket confirmation as pending. Advance the entire round only once the weekly scores and official winner and loser fields agree. Exclude placement and consolation games. |
| After the final | Record champion, runner-up and scores. Show the final bracket, final results and season-complete labels. Keep the final regular-season standings separate from playoff statistics. |
| Offseason | Keep the finished season visible. Look for a unique next-season league whose `previous_league_id` identifies the current league. Never select a league by name alone. |
| Next season, first scored week | Verify linked league identity, format and owner accounts. Archive the outgoing snapshot, mark it Complete, activate the next year, and build the new season directly from Sleeper. No Excel export is needed. |
| After two completed weeks | Resume playoff forecasts for the new season. |

Renew the dynasty league in Sleeper as you normally would. That commissioner action still happens
in Sleeper; this read-only updater cannot renew leagues or change playoff decisions there.

The site deliberately keeps the finished season during the offseason rather than replacing it
with an empty preseason page. The switch occurs after Sleeper reports a completed Week 1, not
on January 1 or when the new league is created. Drafting and preseason leagues do not erase
published results. The regular-season publication cutoff stays at 14 during the playoffs;
`postseason_through_round` tracks completed playoff rounds separately.

Each season's evidence is retained under `site-data/sleeper/raw/<year>/`. At rollover, the
outgoing data bundle, configuration, raw context/matchups/bracket, and available transaction,
player-preview and forecast snapshots are saved under `site-data/sleeper/archive/<year>/`.
The main site continues to contain the full historical game archive. Saved snapshots are not
new historical-data pages; the Past Seasons page remains the way to browse scores and playoffs.
The Transactions tab follows the published season. The first daily refresh after rollover fills
in the new year's table. The previous snapshot stays in its archive. If a matching final regular
Max PF snapshot is missing, the standings show unavailable values until a verified snapshot can
be restored. Later cumulative totals cannot establish the Week 14 numbers. Completed-season classification is finalized at rollover; the outgoing season
remains the site's Current season, with phase Complete, until then.

## Supported league format

The automated path supports the existing 12-team, 14-week regular season, eight playoff teams,
three single-week rounds in Weeks 15–17, no byes, no divisions, no reseeding and no median game.
The official bracket must contain the top eight regular-season qualifiers. The updater follows
its actual winner links, rather than inventing future winners from projections. Tied playoff
scores, inconsistent winner and loser fields, changed format, changed published scores, missing games,
unknown owners or ambiguous successor leagues stop publication with a report.

During the regular season, the bracket uses current standings ranks, not predicted finish, and stays independent of hypothetical predictor picks. The connected bracket design is preserved. When Sleeper provides the bracket, the site shows official matchups even before the first result. The Results tab and Home ticker
show completed playoff games; records, careers, owner pages and head-to-head include those games.
Regular-season tables and schedule analysis remain regular-season measures.

## Offseason and 2027 preparation

**What is automatic.** The champion and final score remain on Home. Current Season opens a
season recap. Past Seasons, owner histories, records and rivalries include confirmed playoff
games. Regular-season statistics stop at Week 14. The outgoing year is archived when the next
linked league has a verified, scored Week 1. All 12 owners in the supplied mapping have distinct
Sleeper account IDs. Changed roster numbers alone do not require a mapping edit.

**Commissioner checklist.** Renew the dynasty league in Sleeper and preserve its link to the
prior year. Check the 12 rosters and any membership changes before opening week. Review any
changes to playoff format, divisions, median scoring or regular-season length before relying on
the automated sync. After Week 1, check for six games, the outgoing champion in Past Seasons,
and a season-specific transaction refresh. Forecasts resume after Week 2.

## 2027 rookie draft picks

Use **Current Season → Draft Picks** or the home page link to open `current-season.html#draft-picks`.
Rows are alphabetical by original owner. Each cell shows the current holder of that team's pick
in that round. Choose an owner to see all their picks grouped by round, including the original
teams for acquired picks. Draft positions stay unnumbered until the order is known.

The December 22, 2026 snapshot matched all 48 picks against the league's trade history. Across
17 trades, 24 transfers left 19 picks with a different owner. A pick counts once even if it
changed hands several times. The live totals can change after any trade.

- **On the website** the visible Draft Picks tab checks [Sleeper's traded picks](https://docs.sleeper.com/#get-traded-picks)
  when opened and every five minutes while visible. The owner selection stays in place during a
  refresh. **Checked** shows the last successful live check. **Saved** shows when the stored
  board last changed. Opening the HTML directly from disk displays the saved copy only.
- **On GitHub** the separate **Sleeper rookie pick update** job is scheduled for 1:27 AM, 7:27 AM,
  1:27 PM and 7:27 PM Eastern. It updates only `site-data/rookie-picks.js` and requests a Pages
  build when the board changes. It runs independently of scores and daily transaction totals.
- **At renewal** the job looks for a single 2027 league linked to the 2026 league through
  `previous_league_id`. It checks the 12 Sleeper accounts before switching the board, even
  if roster numbers changed. This lets offseason trades appear before Week 1 without changing
  the published standings. The board stops refreshing after all 48 selections in a completed
  four-round 2027 draft have been verified.
- **If a check fails** the site retains the last verified board. A missing transferred pick
  needs a confirmed return in completed trades. Review the Actions log for an unexpected
  account, ambiguous renewal or changed draft format before retrying. Avoid resetting the
  saved file when Sleeper returns partial data.

Run `node --test tools/rookie-picks/sync.test.cjs tools/refresh/tests/test_rookie_board.cjs`
for offline checks with Node 24. To fetch live picks and update the local snapshot when needed,
run `node tools/rookie-picks/sync.cjs` from the repository root. Neither command changes Sleeper.

## New members or account changes at rollover

Roster numbers can change automatically when the same people retain their Sleeper accounts.
The updater tracks people by their pinned account IDs, not names or roster numbers.

For a new member or a known member with a new account, supply **owner_changes** on a manual
**Sleeper weekly update** run. Use a JSON object scoped to the exact incoming year and league ID:

```json
{
  "season": 2027,
  "league_id": "NEW_SLEEPER_LEAGUE_ID",
  "owners": {
    "NEW_SLEEPER_USER_ID": {
      "owner_id": "owner-new-member",
      "owner_name": "New Member"
    }
  }
}
```

Replace all example values. Add only new Sleeper accounts; unchanged accounts are matched
automatically. For a returning historical owner or the same person with a new account, use
that person's existing site `owner_id` and exact existing `owner_name`. For a different person,
use a new unique `owner_id` so the outgoing owner's historical games stay with that person.
The updater rejects unused accounts, duplicate assignments, duplicate display names for new people and historical name changes.

You can find the new league ID in its Sleeper URL. To see user/roster IDs, open
`https://api.sleeper.app/v1/league/NEW_SLEEPER_LEAGUE_ID/rosters` and `/users` in a browser.
Existing site IDs and names are in `site-data/sleeper/owner_map.json` and the `owners` block of
`site-data/site-data.js`. No AI is needed to fill in this mapping.

Run with dry run checked first. When the report is correct, run again with the same JSON and
dry run unchecked. The published owner map remembers the new assignments; subsequent runs need
no input. The exception only applies when the incoming league has a completed Week 1. During
preseason the finished season remains visible. A midseason ownership transfer requires a
separate explicit decision about historical attribution; it is not silently treated as rollover.

## When a run stops

Open the failed workflow, then its job summary. The updater reports the blocking condition.

- **Nothing new:** normal. Completed data is already published.
- **Sleeper/network unavailable:** retry the workflow. Current published data remains available.
  Failure to discover a future league does not block otherwise verified current-season scores.
- **Awaiting Sleeper confirmation.** The latest scored week can appear in the bracket with a
  pending label while both winner and loser are null. Its scores live only in
  `pending_playoff_round`. The Results tab, ticker, records, career totals and advancing teams
  use confirmed rounds only. A new run refreshes pending scores or promotes the round when
  all winners are final. If still pending after Thursday, review the bracket in Sleeper.
- **Tied score or conflicting result.** Resolve the matchup in Sleeper and rerun. A missing
  participant, a tie, a partial or contradictory winner/loser pair, a changed published score
  or a gap in earlier rounds blocks publication. Never manually advance a team in generated data.
- **Unknown new owner:** use the scoped owner_changes input above when rolling over.
- **Changed published scores:** compare the report against Sleeper before replacing data. The
  normal updater deliberately does not rewrite already-published results. The legacy regular-
  season rebuild/parity tools and an Excel export remain available for reviewed corrections.
- **Changed league rules:** this is an intentional stop. A developer must update the supported
  format and its tests; the updater will not guess a new tournament or standings policy.
- **More than one linked successor:** remove/resolve an accidental duplicate league in Sleeper.
  A genuinely ambiguous successor needs a reviewed explicit configuration change.
- **New season already in playoffs:** rollover must happen while the successor is in its regular
  season. If automation was offline for an entire regular season, backfill needs a reviewed run.
- **Pages build failed after a data commit:** fix Pages permissions/builds and request a build.
  A successful data commit by itself does not prove the public site updated.

Review occasional workflow failures and enable GitHub's notification preferences as desired.
No ChatGPT chat needs to remain open. Retain repository access, GitHub Pages and Sleeper access
for commissioner actions. Ask Sparty's separate Cloudflare configuration can stay as it is.

## Local verification

```sh
python -m unittest discover -s tools/sleeper/tests -p 'test_*.py'
node --test tools/sleeper/tests/test_season_pages.cjs
python tools/sleeper/sync.py verify
python tools/sleeper/season_sync.py --dry-run --report season-report.md
```

The first three commands work offline. The final command reads Sleeper and produces a report
without modifying published files. Synthetic tests exercise playoff progression, placement-game
exclusion, stale/invalid results, championships, archive verification, stable-owner remapping,
Week 1 startup, new members, repeat-run idempotence and page rendering logic.

Sleeper API reference: https://docs.sleeper.com/ (leagues, user leagues, matchups and winners bracket).

## Release verification

The December 22 live dry run verified the supplied 2026 archive against Sleeper. Replaying
the same minimized inputs produced a verified local snapshot and zero changes on the second
run. Browser checks used the real pending quarterfinals and simulated later rounds and Week 1
on desktop and mobile. Simulated scores are confined to tests. No GitHub push, Pages deployment
or change to the Sleeper league was performed during verification.
