(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const p = window.SPARTY_PLAYOFFS, d = window.SPARTY_ON_DATA, api = window.SpartyScenarios;
  const season=d?.seasons?.find(s=>s.status==='Current');
  // The official bracket takes precedence even before its first result is final.
  if (season?.phase === 'Postseason' || season?.phase === 'Complete' || season?.playoff_bracket) return;
  const regularFinal = season && d.validation_report?.status === 'PASS' &&
    d.league.current_season_through_week === season.regular_season_weeks;
  if (regularFinal) {
    const ordered = [...d.current_standings].sort((a,b) => (2*b.wins+b.ties)-(2*a.wins+a.ties) || b.points_for-a.points_for);
    const last = ordered[7], next = ordered[8];
    if (last && next && 2*last.wins+last.ties === 2*next.wins+next.ties && last.points_for === next.points_for) {
      const message = 'The last playoff spot is tied on final record and total PF. A commissioner ruling is needed.';
      $('bracket-status').textContent = message;
      $('playoff-status').textContent = message;
      return;
    }
  }
  const el = (tag, text) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; return node; };
  // Use the same exported ranks as the current standings table, independent of forecasts.
  // Fixed paths: 1/8 meets 4/5; 2/7 meets 3/6. No reseeding.
  if ($('projected-bracket') && d?.validation_report?.status === 'PASS') {
    const bracket = $('projected-bracket');
    const seeded = [...(d.current_standings || [])].sort((a,b) => a.rank-b.rank).slice(0,8);
    if (seeded.length === 8) {
      const rounds = [['Quarterfinals',15],['Semifinals',16],['Championship',17]].map(([title,week]) => {
        const section = el('section'); section.className = 'bracket-round';
        section.append(el('h3',title),el('p','Week '+week));
        const games = el('div'); games.className = 'bracket-games'; section.append(games); bracket.append(section);
        return games;
      });
      const match = (round, label, entries) => {
        const game = el('article'); game.className = 'bracket-match';
        game.setAttribute('aria-label',label); game.append(el('h4',label));
        for (const [seed,text] of entries) {
          const team = el('div'); team.className = 'bracket-team';
          if (seed) { const badge = el('span',String(seed)); badge.className = 'bracket-seed'; team.append(badge); }
          team.append(el('span',text)); game.append(team);
        }
        round.append(game);
      };
      [[1,8],[4,5],[2,7],[3,6]].forEach((pair,i) => match(rounds[0],'Game '+(i+1),pair.map(seed => [seed,d.owners.find(o => o.owner_id === seeded[seed-1].owner_id)?.owner_name || seeded[seed-1].team])));
      match(rounds[1],'Semifinal 1',[[null,'Winner of Game 1'],[null,'Winner of Game 2']]);
      match(rounds[1],'Semifinal 2',[[null,'Winner of Game 3'],[null,'Winner of Game 4']]);
      match(rounds[2],'Final',[[null,'Winner of Semifinal 1'],[null,'Winner of Semifinal 2']]);
      $('bracket-status').textContent = regularFinal
        ? 'Provisional matchups based on the final standings. Waiting for the official Sleeper bracket.'
        : 'If the season ended today · Standings through Week '+d.league.current_season_through_week;
      bracket.hidden = false;
    } else $('bracket-status').textContent = 'Bracket is waiting for complete current standings.';
  }

  if (regularFinal || !$('playoff-predictor')) return;
  const fail = text => { $('playoff-status').textContent = text; $('playoff-content').hidden = true; };
  if(d?.league?.current_season_through_week < 2) return fail('Predictions begin after two completed weeks.');
  if (!p?.model?.means || !api) return fail('Predictions are waiting for the remaining schedule.');
  const signature = d?.current_standings?.slice().sort((a,b) => a.owner_id.localeCompare(b.owner_id)).map(s => [s.owner_id,s.wins,s.losses,s.ties,s.points_for]);
  if (!d || d.validation_report?.status !== 'PASS' || p.season !== d.current_standings?.[0]?.year || p.through_week !== d.league.current_season_through_week || JSON.stringify(signature) !== JSON.stringify(p.standings_signature)) return fail('Predictions are being refreshed. Current standings are still available.');
  const ids = p.standings_signature.map(s => s[0]);
  const scoreSignature = Array.from({length:p.through_week}, (_,w) => ids.map(id => d.games.find(g => g.year === p.season && g.stage === 'Regular Season' && g.week === w+1 && g.owner_id === id)?.points_for));
  if (JSON.stringify(scoreSignature) !== JSON.stringify(p.score_signature)) return fail('Predictions are being refreshed after a score correction.');
  const names = Object.fromEntries(p.teams.map(r => [r.owner_id,r.owner]));
  const name = id => names[id];
  const pct = x => x < .001 ? '<0.1%' : x > .999 ? '>99.9%' : (100*x).toFixed(1)+'%';
  function confirmedChance(status) {
    if (status.startsWith('Clinched')) return '100%';
    if (status.startsWith('Eliminated')) return '0%';
    return null;
  }
  function conditionalChance(confirmed, samples, probability, fallback) {
    if (!samples) return fallback;
    return confirmed ?? (samples >= 300 ? pct(probability) : fallback);
  }
  const row = (body, values) => { const tr = el('tr'); values.forEach(v => tr.append(el('td',v))); body.append(tr); return tr; };
  let picks = {}, baseline = null, bank = null, dirty = false, computing = false, version = 0, timer;
  const controls = new Map(), weeks = new Map();

  // The published league forecast is visible immediately, before choosing a team.
  for (const r of p.teams) {
    const tr = el('tr'), owner = el('td'), button = el('button',r.owner);
    if (r.status === 'Clinched' || r.status === 'Eliminated') tr.setAttribute('data-status',r.status);
    button.type = 'button'; button.className = 'playoff-owner';
    button.addEventListener('click', () => { $('playoff-team').value = r.owner_id; selectTeam(); });
    owner.append(button); tr.append(owner);
    for (const value of [r.record,confirmedChance(r.status) ?? pct(r.playoff_pct/100),r.projected_wins.toFixed(1),r.average_seed.toFixed(1),r.status === 'Not proven' ? 'Open' : r.status]) tr.append(el('td',value));
    $('playoff-body').append(tr);
  }
  for (const r of [...p.teams].sort((a,b) => a.owner.localeCompare(b.owner))) {
    const option = el('option',r.owner); option.value = r.owner_id; $('playoff-team').append(option);
  }
  $('playoff-team').value = '';
  for (const w of p.remaining_schedule) {
    for (const selectId of ['root-week','scenario-week']) {
      const option = el('option','Week '+w.week); option.value = String(w.week); $(selectId).append(option);
    }
    const group = el('div'); weeks.set(String(w.week),group);
    for (const pair of w.games) {
      const key = w.week+':'+pair.join(':'), label = el('label',name(pair[0])+' vs '+name(pair[1])), select = el('select');
      select.setAttribute('aria-label','Week '+w.week+': '+name(pair[0])+' vs '+name(pair[1]));
      for (const [value,text] of [['','No pick'],...pair.map(id => [id,name(id)+' wins'])]) {
        const option = el('option',text); option.value = value; select.append(option);
      }
      select.value = '';
      select.addEventListener('change', () => { if (select.value) picks[key] = select.value; else delete picks[key]; changed(); });
      controls.set(key,select); label.append(select); group.append(label);
    }
    $('scenario-games').append(group);
  }
  $('root-week').value = String(p.through_week+1);
  $('scenario-week').value = String(p.through_week+1);
  function showWeek() { weeks.forEach((group,key) => group.hidden = key !== $('scenario-week').value); }
  showWeek();
  $('scenario-week').addEventListener('change',showWeek);

  function pickLabel() {
    const count = Object.keys(picks).length;
    $('pick-count').textContent = count ? ' · '+count+(count === 1 ? ' pick' : ' picks') : '';
    $('scenario-reset').hidden = !count;
  }
  function changed() {
    dirty = true; version++; clearTimeout(timer); pickLabel();
    $('team-outlook').hidden = true; $('team-cards').replaceChildren();
    $('scenario-status').hidden = false; $('scenario-status').textContent = 'Updating outlook…';
    $('scenario-run').hidden = true;
    timer = setTimeout(update,250);
  }
  function ownPicks(win) {
    const id = $('playoff-team').value, target = ids.indexOf(id); if (target < 0) return;
    for (const g of api.setup(p).games) if (g.a === target || g.b === target) {
      const chosen = win ? id : ids[g.a === target ? g.b : g.a];
      picks[g.key] = chosen; controls.get(g.key).value = chosen;
    }
    changed();
  }
  $('scenario-winout').addEventListener('click', () => ownPicks(true));
  $('scenario-loseout').addEventListener('click', () => ownPicks(false));
  $('scenario-reset').addEventListener('click', () => {
    picks = {}; controls.forEach(select => select.value = ''); changed(); clearTimeout(timer); update();
  });

  function rootCard(g,confirmed) {
    const a = ids[g.a], b = ids[g.b], fav = g.delta >= 0 ? a : b, item = el('article');
    item.append(el('h4','Week '+g.week+' · '+name(a)+' vs '+name(b)));
    const line = el('div'); line.className = 'rooting-recommendation';
    line.append(el('strong',g.confident ? 'Root for '+name(fav) : 'No clear preference'));
    if (g.confident) {
      line.append(el('span','+'+(100*Math.abs(g.delta)).toFixed(1)+' pts'));
      const button = el('button','Pick '+name(fav)); button.type = 'button';
      button.addEventListener('click', () => { picks[g.key] = fav; controls.get(g.key).value = fav; changed(); });
      line.append(button);
    }
    item.append(line);
    const detail = el('details'); detail.append(el('summary','Compare outcomes'));
    detail.append(el('p','Your playoff chance: '+conditionalChance(confirmed,g.aN,g.pa,'not enough samples')+' if '+name(a)+' wins; '+conditionalChance(confirmed,g.bN,g.pb,'not enough samples')+' if '+name(b)+' wins.'));
    const margin = Number.isFinite(g.error) ? ' Estimated margin: ±'+(100*g.error).toFixed(1)+' percentage points.' : '';
    detail.append(el('p',g.aN.toLocaleString()+' simulations with '+name(a)+' winning; '+g.bN.toLocaleString()+' with '+name(b)+' winning.'+margin));
    item.append(detail); return item;
  }
  const pathBundle = window.SPARTY_PLAYOFF_PATHS;
  const snapshotKeys = ['season','through_week','source_hash','games_hash','schedule_hashes','rules'];
  const pathTeams = snapshotKeys.every(key => p[key] !== undefined &&
    JSON.stringify(pathBundle?.snapshot?.[key]) === JSON.stringify(p[key])) ? pathBundle.teams : null;
  const formatPoints = cents => (cents / 100).toFixed(2);
  const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({1:'st',2:'nd',3:'rd'}[n % 10] || 'th'));

  function routeCard(route, r) {
    const card = el('article');
    card.append(el('h4',route.kind === 'pf' ? 'Points-for tiebreaker' : 'One way to clinch'));
    const byWeek = new Map();
    for (const [week,winner,loser] of route.games) {
      if (!byWeek.has(week)) byWeek.set(week,[]);
      byWeek.get(week).push(name(winner)+' beats '+name(loser));
    }
    for (const [week,results] of byWeek) {
      const line = el('p');
      line.append(el('strong','Week '+week+' · '),el('span',results.join(', ')+'.'));
      card.append(line);
    }
    if (route.kind === 'in') {
      card.append(el('p','With these results, '+r.owner+' is in regardless of PF.'));
    } else {
      const rivals = route.rivals;
      const target = rivals.length === 1 ? name(rivals[0].id) :
        'at least '+route.needed+' of these '+rivals.length+' teams';
      card.append(el('p','These results put '+r.owner+' in a tie at the cutoff. Finish above '+target+' on total PF to qualify.'));
      const list = el('ul');
      for (const {id,gap_cents:gap} of rivals) {
        const rival = name(id);
        const message = gap > 0 ? 'Lead '+rival+' by '+formatPoints(gap)+' PF. '+rival+' can outscore you by up to '+formatPoints(gap-1)+'.' :
          gap < 0 ? 'Trail '+rival+' by '+formatPoints(-gap)+' PF. Outscore '+rival+' by at least '+formatPoints(1-gap)+'.' :
          'Level with '+rival+' on PF. Outscore '+rival+' by at least 0.01.';
        list.append(el('li',message));
      }
      card.append(list,el('p','Gaps cover all remaining regular-season games combined. An exact PF tie at the cutoff needs a commissioner ruling.'));
    }
    return card;
  }

  function showPath(r) {
    const remaining = p.remaining_schedule.length, spots = p.rules.playoff_teams;
    const detail = pathTeams?.[r.owner_id], routes = detail?.routes || [];
    const open = r.status === 'Not proven', target = r.finish_paths.find(x => x.guaranteed);
    $('path-cutoff').textContent = 'Current standings through Week '+p.through_week+' · Before picks';
    let headline, reason = '';
    if (r.status === 'Clinched') {
      headline = r.owner+' has clinched a playoff spot.';
      reason = 'Worst possible finish: '+ordinal(r.worst_rank_bound)+'.';
      if (remaining) reason += ' Even after losing out and losing every PF tiebreaker, '+(r.worst_rank_bound === 1 ? 'nobody can finish ahead.' : 'at most '+(r.worst_rank_bound-1)+' other '+(r.worst_rank_bound === 2 ? 'team' : 'teams')+' can finish ahead.');
      if (detail?.blocking_game) {
        const [week,a,b] = detail.blocking_game;
        reason += ' To catch '+r.owner+' on record, '+name(a)+' and '+name(b)+' each need to win their Week '+week+' game against each other. At least one must finish behind.';
      }
    } else if (!open) {
      headline = r.owner+' is eliminated from playoff contention.';
      reason = 'Best possible finish: '+ordinal(r.best_rank_bound)+'. '+(remaining ? 'Even winning out and winning every PF tiebreaker leaves ' : 'The final standings put ')+(r.best_rank_bound-1)+' or more teams ahead. Only '+spots+' qualify.';
    } else if (target) {
      headline = target.extra_wins+' more '+(target.extra_wins === 1 ? 'win guarantees ' : 'wins guarantee ')+r.owner+' a playoff spot.';
      if (target.extra_wins === remaining && remaining <= 3) {
        const schedule = p.remaining_schedule.map(w => 'Week '+w.week+' vs '+name(w.games.find(pair => pair.includes(r.owner_id)).find(id => id !== r.owner_id)));
        reason = 'Win out and you’re in regardless of PF. '+schedule.join(' · ')+'.';
      } else reason = 'In regardless of PF with that many wins. Fewer wins may be enough with help.';
    } else {
      headline = 'A guaranteed win target has not been established. Other results or PF may decide the spot.';
    }
    $('clinch-path').textContent = headline;
    $('path-reason').textContent = reason;
    $('path-reason').hidden = !reason;
    const finishes = $('path-finishes');
    finishes.hidden = !open || !remaining;
    finishes.open = remaining <= 3;
    $('path-finish-body').replaceChildren();
    if (!finishes.hidden) for (const f of [...r.finish_paths].reverse()) {
      const range = f.best_bound == null || f.worst_bound == null ? 'Pending' :
        f.best_bound === f.worst_bound ? ordinal(f.best_bound) : f.best_bound+'–'+f.worst_bound;
      let outlook = 'Depends on other results or PF';
      if (f.guaranteed) outlook = 'In regardless of PF';
      else if (f.ruled_out) outlook = 'Eliminated';
      else if (f.best_bound === spots) outlook = 'Only the '+ordinal(spots)+' seed is possible for a playoff spot';
      row($('path-finish-body'),[f.extra_wins+'–'+(remaining-f.extra_wins),range,outlook]);
    }
    const availability = $('path-availability');
    availability.hidden = !open || !remaining || !!routes.length;
    availability.textContent = remaining > 3 ? 'Detailed scenarios begin after Week '+(p.through_week+remaining-3)+'.' :
      !detail ? 'Detailed scenarios are awaiting the weekly forecast update.' : 'No short route with help was verified for this forecast.';
    $('path-routes').hidden = !routes.length;
    $('path-routes').open = false;
    $('path-route-list').replaceChildren();
    for (const route of routes) $('path-route-list').append(routeCard(route,r));
  }

  function render() {
    const id = $('playoff-team').value; if (!id || !bank || dirty || computing) return;
    const r = p.teams.find(r => r.owner_id === id), s = api.summary(bank,id), base = api.summary(baseline,id), proof = api.proof(p,picks,id), count = Object.keys(picks).length;
    $('team-outlook').hidden = false;
    $('team-summary').textContent = r.record+' · '+d.current_standings.find(x => x.owner_id === id).points_for.toFixed(2)+' PF'+(count ? ' · With your picks' : ' · Current forecast');
    $('team-cards').replaceChildren();
    const confirmed = confirmedChance(r.status) ?? (count ? confirmedChance(proof.status) : null);
    const cardData = [['Playoff chance',confirmed ?? pct(count ? s.probability : r.playoff_pct/100)],['Expected wins',(count ? s.avgWins : r.projected_wins).toFixed(1)],['Average finish',(count ? s.avgSeed : r.average_seed).toFixed(1)]];
    if (count) {
      const change = 100*(s.probability-base.probability);
      cardData.push(['Change with picks',(Math.abs(change) < .05 ? '0.0' : (change > 0 ? '+' : '')+change.toFixed(1))+' pts']);
    }
    for (const [label,value] of cardData) { const card = el('div'); card.append(el('span',label),el('strong',value)); $('team-cards').append(card); }

    $('scenario-proof').hidden = !count;
    $('scenario-proof').textContent = confirmed === '100%' ? 'With these picks, '+r.owner+' is guaranteed a playoff spot.' : confirmed === '0%' ? 'With these picks, '+r.owner+' cannot make the playoffs.' : s.probability > 0 && s.probability < 1 ? 'These picks leave the spot undecided. Other results and PF can still matter.' : s.probability === 1 ? 'Every simulation puts '+r.owner+' in, but these picks do not establish a guaranteed spot.' : 'No playoff finishes appeared in this simulation. That is not a confirmed elimination.';
    $('scenario-range').hidden = !count;
    $('scenario-range').textContent = count ? 'With your picks, the quick check can narrow the finish only to '+proof.best+'–'+proof.worst+'. It may take a more detailed calculation to narrow it further.' : '';

    $('team-schedule').replaceChildren();
    for (const w of p.remaining_schedule) {
      const pair = w.games.find(g => g.includes(id)), key = w.week+':'+pair.join(':'), j = bank.games.findIndex(x => x.key === key), other = pair.find(x => x !== id);
      const comparison = s.matchups[j], isA = comparison.a === ids.indexOf(id), winN = isA ? comparison.aN : comparison.bN, loseN = isA ? comparison.bN : comparison.aN;
      row($('team-schedule'),['Week '+w.week,name(other),picks[key] ? name(picks[key])+' picked' : pct(winN/bank.trials),conditionalChance(confirmed,winN,isA ? comparison.pa : comparison.pb,'—'),conditionalChance(confirmed,loseN,isA ? comparison.pb : comparison.pa,'—')]);
    }
    $('seed-bars').replaceChildren();
    (count ? s.seeds : r.seed_pct.map(x => x/100)).forEach((prob,i) => {
      const wrapper = el('div'), bar = el('progress'); bar.max = 1; bar.value = prob; bar.setAttribute('aria-label','Seed '+(i+1));
      wrapper.append(el('span',(i+1)+': '+pct(prob)),bar); $('seed-bars').append(wrapper);
    });
    $('finish-paths').replaceChildren();
    for (const bin of s.byWins) {
      const path = r.finish_paths.find(x => x.total_wins === bin.wins);
      const chance = confirmed ?? (bin.n < 300 ? 'Too few samples' : pct(bin.made/bin.n)+' (±'+(100*1.96*Math.sqrt((bin.made/bin.n)*(1-bin.made/bin.n)/bin.n)).toFixed(1)+' pts)');
      row($('finish-paths'),[String(bin.wins),chance,bin.n.toLocaleString(),path?.guaranteed ? 'Guaranteed spot' : path?.ruled_out ? 'Not enough' : 'May need help / PF']);
    }
    const week = $('root-week').value, roots = s.rooting.filter(g => week === 'all' || g.week === Number(week));
    $('rooting-list').replaceChildren();
    if (!roots.length) $('rooting-list').append(el('p','No other unpicked games this week. Choose another week or clear your picks.'));
    roots.forEach(g => $('rooting-list').append(rootCard(g,confirmed)));
  }
  async function update() {
    if (!$('playoff-team').value) return;
    clearTimeout(timer);
    const ticket = ++version, selected = {...picks}; computing = true;
    $('team-outlook').hidden = true; $('team-cards').replaceChildren();
    $('scenario-status').hidden = false; $('scenario-status').textContent = 'Updating outlook…'; $('scenario-run').hidden = true;
    try {
      if (!baseline) baseline = await api.simulate(p,{},20000, () => ticket !== version);
      if (ticket !== version) return;
      bank = Object.keys(selected).length ? await api.simulate(p,selected,20000, () => ticket !== version) : baseline;
      if (ticket !== version) return;
      dirty = false; computing = false; $('scenario-status').hidden = true; render();
    } catch (error) {
      if (ticket === version) { computing = false; $('scenario-status').textContent = 'Could not update. '+error.message; $('scenario-run').hidden = false; }
    }
  }
  function selectTeam() {
    const id = $('playoff-team').value;
    $('team-explorer').hidden = !id; $('team-prompt').hidden = !!id;
    if (!id) { version++; clearTimeout(timer); computing = false; return; }
    showPath(p.teams.find(r => r.owner_id === id));
    $('team-heading').textContent = name(id)+'’s outlook';
    if (!bank || dirty) update(); else if (!computing) render();
  }
  $('scenario-run').addEventListener('click',update);
  $('playoff-team').addEventListener('change',selectTeam);
  $('root-week').addEventListener('change',render);
  $('playoff-content').hidden = false;
  $('playoff-status').textContent = p.season+' · Through Week '+p.through_week;
})();
