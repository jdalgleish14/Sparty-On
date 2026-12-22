/* Use the published championship path, including its unscored opening bracket. */
(() => {
  'use strict';
  const data = window.SPARTY_ON_DATA, $ = id => document.getElementById(id);
  const season = data?.seasons?.find(s => s.status === 'Current');
  const bracket = $('projected-bracket');
  if (data?.validation_report?.status !== 'PASS' || !season || !bracket) return;
  const matches = season.playoff_bracket, through = season.postseason_through_round;
  if (!matches && !['Postseason', 'Complete'].includes(season.phase)) return;
  const rounds = [['Quarterfinal', 'Quarterfinals'], ['Semifinal', 'Semifinals'], ['Championship', 'Championship']];
  const status = $('bracket-status');
  if (!Number.isInteger(through) || through < 0 || through > rounds.length ||
      !Array.isArray(matches) || matches.length !== 7 ||
      rounds.some(([round], i) => matches.filter(m => m.round === round).length !== 2 ** (2 - i))) {
    status.textContent = 'The official playoff bracket is awaiting verification.';
    return;
  }
  const names = new Map(data.owners.map(o => [o.owner_id, o.owner_name]));
  const seeds = new Map(data.current_standings.map(s => [s.owner_id, s.rank]));
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  bracket.replaceChildren();
  const complete = season.phase === 'Complete' && through === rounds.length;
  const pending = season.pending_playoff_round;
  const nextWeek = season.regular_season_weeks + through + 1;
  const awaiting = new Map();
  if (!complete && pending?.week === nextWeek && Array.isArray(pending.games)) {
    for (const game of pending.games) {
      if (Number.isFinite(game.team1_score) && Number.isFinite(game.team2_score)) awaiting.set(game.match_id, game);
    }
  }
  $('bracket-title').textContent = complete ? 'Final playoff bracket' : 'Playoff bracket';
  const champion = complete && data.championships.find(c => c.year === season.year);
  if (champion) {
    status.textContent = champion.champion_owner_name + ' wins the ' + season.year + ' championship. ' +
      champion.champion_score.toFixed(2) + '–' + champion.runner_up_score.toFixed(2) + ' over ' + champion.runner_up_owner_name + '.';
  } else if (awaiting.size) {
    status.textContent = 'Week ' + nextWeek + ' scores · Awaiting Sleeper confirmation. Teams advance only after results are final.';
  } else if (through === 0) {
    status.textContent = 'Official quarterfinal matchups. Scores will appear when the round is final.';
  } else {
    const week = season.regular_season_weeks + through;
    status.textContent = 'Official results through Week ' + week + '.' +
      (rounds[through] ? ' ' + rounds[through][1] + ' in Week ' + (week + 1) + '.' : '');
  }
  rounds.forEach(([round, label], index) => {
    const section = el('section'), games = el('div');
    section.className = 'bracket-round';
    games.className = 'bracket-games';
    section.append(el('h3', label), el('p', 'Week ' + (season.regular_season_weeks + index + 1)), games);
    bracket.append(section);
    for (const match of matches.filter(m => m.round === round)) {
      const final = index < through && !!match.winner_owner_id;
      const provisional = index === through && awaiting.get(match.match_id);
      const game = el('article');
      game.className = 'bracket-match';
      game.append(el('h4', 'Game ' + match.match_id + ' · ' + (final ? 'Final' : provisional ? 'Pending' : 'Upcoming')));
      for (const side of [1, 2]) {
        const id = match['team' + side + '_owner_id'], team = el('div');
        team.className = 'bracket-team';
        if (seeds.has(id)) {
          const seed = el('span', String(seeds.get(id)));
          seed.className = 'bracket-seed';
          team.append(seed);
        }
        const source = match['from' + side];
        team.append(el('span', names.get(id) || (source != null ? 'Winner of Game ' + source : 'To be determined')));
        const score = (provisional || match)['team' + side + '_score'];
        if ((final || provisional) && Number.isFinite(score)) {
          const value = el('strong', score.toFixed(2));
          value.className = 'bracket-score';
          team.append(value);
        }
        if (final && id === match.winner_owner_id) {
          team.className += ' bracket-winner';
          team.append(el('span', '✓'));
        }
        game.append(team);
      }
      games.append(game);
    }
  });
  bracket.hidden = false;
})();
