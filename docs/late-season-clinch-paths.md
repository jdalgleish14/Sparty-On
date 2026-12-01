# Playoff paths

The weekly forecast command writes `site-data/playoff-predictor.js` and its optional companion `site-data/playoff-paths.js`. The site checks the season, completed week, standings and game hashes, schedule hashes and league rules before displaying routes. A missing or stale route file leaves the verified forecast and finish table available.

The current-standings path appears immediately when an owner is selected. With three or fewer regular-season weeks remaining, the finish table opens automatically. Earlier weeks show the week when detailed routes become available. Hypothetical picks affect the scenario outlook below this section.

The finish table uses the forecast's conservative seed bounds at each final record score. Its W–L labels assume the team's remaining games have winners. The proof includes other teams' tied games and considers either order on tied PF. A shared-game clinch explanation appears when two rivals both need to win the same remaining matchup to catch the team.

## Routes and PF

The generator explores deterministic candidate schedules in the last three weeks, then drops individual results while the same qualification certificate holds. For each unlisted game both teams can earn anywhere from zero to two half-wins. The upper bounds can certify a spot even if every tied rival wins the PF tiebreaker.

A PF example requires a fixed group tied at the cutoff in every completion consistent with the listed games. The number of rivals to beat is the size of the group minus the remaining spots. The generator constructs legal game scores on both sides of the PF cutoff before publishing such an example. PF gaps use integer cents and cover the remaining regular season. Equality at the cutoff is unresolved under the documented rules.

The page shows up to two sufficient routes. It favors short examples and includes a PF example when available. An omitted route may also qualify. Sampled schedules are used only to discover candidates. Every displayed route passes a separate bounds check that covers unlisted wins, losses and ties.

Run the forecast against the saved schedule with `python tools/playoffs/predict.py`. The weekly workflow uses `--fetch` to refresh the schedule. Run `python -m unittest discover -s tools/playoffs` and `node --test tools/playoffs/*.cjs` to check the predictor.
