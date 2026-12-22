/* Verified results ticker with optional Sleeper starter highlights. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const num = value => Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  try {
    const d = window.SPARTY_ON_DATA;
    if (!d || d.validation_report?.status !== 'PASS' || !d.validation_report.checks.every(c => c.status === 'PASS')) throw new Error('Snapshot validation');
    const current = d.seasons.filter(s => s.status === 'Current');
    if (current.length !== 1) throw new Error('Current season');
    const season = current[0], week = d.league.current_season_through_week;
    if (!Number.isInteger(week) || week < 1 || week > season.regular_season_weeks || week !== d.validation_report.publication_cutoff.current_season_through_week || d.games.length !== d.validation_report.counts.game_rows) throw new Error('Cutoff');
    const currentGames = d.games.filter(g => g.year === season.year && g.stage === 'Regular Season');
    if (currentGames.some(g => g.week > week)) throw new Error('Unapproved data');
    for (let w=1; w<=week; w++) {
      const rows = currentGames.filter(g => g.week === w);
      if (rows.length !== season.team_count || new Set(rows.map(g => g.owner_id)).size !== season.team_count) throw new Error('Incomplete week');
    }
    const postGames=d.games.filter(g=>g.year===season.year && g.stage==='Postseason');
    const latestRound=season.postseason_through_round;
    const shownGames=latestRound ? postGames.filter(g=>g.round===({1:'Quarterfinal',2:'Semifinal',3:'Championship'})[latestRound]) : currentGames.filter(g=>g.week===week);
    const pairs = new Map();
    shownGames.forEach(g => { if (!pairs.has(g.game_id)) pairs.set(g.game_id,[]); pairs.get(g.game_id).push(g); });
    const games = [...pairs.values()].map(p => {
      if (p.length !== 2 || p[0].owner_id !== p[1].opponent_owner_id || p[1].owner_id !== p[0].opponent_owner_id || p[0].points_for !== p[1].points_against || p[1].points_for !== p[0].points_against || !Number.isFinite(p[0].points_for) || !Number.isFinite(p[0].points_against)) throw new Error('Game pair');
      return p.find(g => g.points_for > g.points_against) || p[0];
    });
    if (games.length !== (latestRound ? 2**(3-latestRound) : season.team_count/2) || !games.length) throw new Error('Matchups');
    const marginOf = g => Math.round(Math.abs(g.points_for-g.points_against)*100)/100;
    const closest = Math.min(...games.map(marginOf)), biggest = Math.max(...games.map(marginOf));
    const first = Math.min(...d.games.map(g => g.year));
    $('archive-years').textContent = `FANTASY FOOTBALL / EST. ${first}`;
    const complete = season.phase === 'Complete';
    const afterRegular = week === season.regular_season_weeks;
    const nextRound = ['Quarterfinals','Semifinals','Championship'][latestRound || 0];
    const phase = complete ? 'Season complete' : season.phase === 'Postseason' ? nextRound
      : afterRegular ? 'Regular season complete' : `Through Week ${week} · Season in progress`;
    $('home-freshness').textContent = `${season.year} · ${phase}`;
    if (afterRegular) {
      const link = $('home-season-link');
      const pending = season.pending_playoff_round;
      link.textContent = complete ? `${games[0].owner_name} wins the ${season.year} championship · View final bracket`
        : pending ? `${season.year} ${nextRound} · View bracket and scores awaiting confirmation`
        : season.playoff_bracket ? `${season.year} ${nextRound} · View playoff bracket`
        : `${season.year} regular season complete · View projected bracket`;
      link.hidden = false;
      $('season-description').textContent = complete
        ? `Revisit the ${season.year} championship, final standings and playoff results.`
        : 'Follow the playoff bracket and revisit the final regular-season standings.';
    }
    $('ticker-title').textContent = latestRound ? `${season.year} · ${ {1:'Quarterfinals',2:'Semifinals',3:'Championship'}[latestRound]}` : `${season.year} · Week ${week}`;
    $('ticker-status').textContent = complete ? 'Championship final' : 'All games final';
    $('ticker-navigation').hidden = games.length === 1;
    $('ticker-content').hidden = false;
    const stage = $('ticker-stage'), pause = $('ticker-pause'), leaders = $('ticker-leaders');
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let paused = motion.matches, index = 0, dwellTimer = null, fadeTimer = null, scorers = null, avatarVersion = '';
    let avatars = new Map();
    const failedAvatars = new Set();
    const holdMs = 10000, fadeMs = 300;
    function clearTimers() { clearTimeout(dwellTimer); clearTimeout(fadeTimer); dwellTimer = null; fadeTimer = null; }
    function description(g) { return `${g.owner_name}, ${g.team}, ${teamRecord(g.owner_id)}, ${num(g.points_for)} points. ${g.opponent_owner_name}, ${g.opponent_team}, ${teamRecord(g.opponent_owner_id)}, ${num(g.points_against)} points. ${labels(g).join('. ')}. Margin ${num(marginOf(g))}.`; }
    function labels(g) {
      if (complete) return ['Championship final'];
      const labels = [];
      if (marginOf(g) === closest) labels.push('Closest game');
      if (marginOf(g) === biggest) labels.push('Biggest blowout');
      if (marginOf(g) === 0) labels.push('Tie');
      return labels.length ? labels : ['Final'];
    }
    function teamRecord(ownerId) {
      if (latestRound) return `Seed ${d.current_standings.find(row => row.owner_id === ownerId).rank}`;
      const rows=currentGames.filter(g => g.owner_id===ownerId);
      const wins=rows.filter(g => g.points_for>g.points_against).length;
      const losses=rows.filter(g => g.points_for<g.points_against).length;
      const ties=rows.length-wins-losses;
      return `${wins}–${losses}${ties ? `–${ties}` : ''}`;
    }
    function identity(ownerId,owner,team,away=false) {
      const image = avatars.get(ownerId);
      const match = typeof image === 'string' && /^assets\/avatars\/(owner-[a-z0-9-]+)\.(?:png|jpe?g|gif|webp)$/.exec(image);
      const safeImage = match && match[1] === ownerId && !failedAvatars.has(image) ? image : null;
      const initials = owner.trim().length <= 2 ? owner.toUpperCase() :
        owner.trim().split(/\s+/).slice(0,2).map(word => word[0].toUpperCase()).join('');
      const avatar = `<span class="ticker-avatar" aria-hidden="true"><span>${esc(initials)}</span>${safeImage ? `<img src="${esc(safeImage)}?v=${esc(avatarVersion)}" alt="" width="28" height="28">` : ''}</span>`;
      return `<div class="ticker-identity${away ? ' ticker-away' : ''}"><strong>${esc(team)}</strong><div class="ticker-owner">${avatar}<span class="ticker-record">${teamRecord(ownerId)} · ${esc(owner)}</span></div></div>`;
    }
    function render(announce=false) {
      const g = games[index];
      stage.innerHTML = `<div class="ticker-matchup">${identity(g.owner_id,g.owner_name,g.team)}<b class="ticker-score ticker-winning-score">${num(g.points_for)}</b><b class="ticker-score">${num(g.points_against)}</b>${identity(g.opponent_owner_id,g.opponent_owner_name,g.opponent_team,true)}</div><div class="ticker-game-note">${labels(g).map(label => `<span class="ticker-badge">${label}</span>`).join('')}<span>Margin ${num(marginOf(g))}</span></div>`;
      stage.setAttribute('aria-label',`Matchup ${index+1} of ${games.length}`);
      $('ticker-counter').textContent = `${index+1} / ${games.length} matchups`;
      renderLeaders(g);
      if (announce) $('ticker-announcement').textContent = description(g);
    }
    function renderLeaders(g){
      const a=scorers?.get(g.owner_id),b=scorers?.get(g.opponent_owner_id);
      leaders.hidden=!a||!b;
      if(leaders.hidden)return;
      const side=(team,row)=>`<div class="ticker-leader-team"><h3 title="${esc(team)}">${esc(team)}</h3><ol>${window.SPARTY_SLEEPER.topScorers(row).map(p=>`<li><span title="${esc(p.name)}">${esc(p.name)}</span><b>${num(p.points)}</b></li>`).join('')}</ol></div>`;
      $('ticker-leaders-body').innerHTML=side(g.team,a)+side(g.opponent_team,b);
    }
    function schedule() {
      clearTimeout(dwellTimer);
      if (!paused && !document.hidden && games.length > 1) dwellTimer = setTimeout(() => change(1,false),holdMs);
    }
    function change(delta,announce) {
      clearTimers();
      const next = (index+delta+games.length)%games.length;
      if (motion.matches) { index=next; render(announce); schedule(); return; }
      stage.classList.add('is-fading');
      fadeTimer = setTimeout(() => { index=next; render(announce); stage.classList.remove('is-fading'); fadeTimer=null; schedule(); },fadeMs);
    }
    function updatePause() {
      pause.textContent = paused ? 'Play' : 'Pause';
      pause.setAttribute('aria-pressed',String(paused));
      pause.setAttribute('aria-label',paused ? 'Play automatic matchup rotation' : 'Pause automatic matchup rotation');
      stage.setAttribute('aria-live',paused ? 'polite' : 'off');
    }
    pause.addEventListener('click', () => { paused=!paused; clearTimers(); stage.classList.remove('is-fading'); updatePause(); schedule(); });
    stage.addEventListener('error', event => {
      if (event.target.matches('.ticker-avatar img')) {
        failedAvatars.add(event.target.getAttribute('src').split('?')[0]);
        event.target.remove();
      }
    }, true);
    $('ticker-prev').addEventListener('click', () => change(-1,true));
    $('ticker-next').addEventListener('click', () => change(1,true));
    document.addEventListener('visibilitychange', () => { clearTimers(); stage.classList.remove('is-fading'); schedule(); });
    motion.addEventListener('change', () => { if (motion.matches) paused=true; clearTimers(); stage.classList.remove('is-fading'); updatePause(); schedule(); });
    render(); updatePause(); schedule();
    fetch('assets/avatars/owners.json', {cache:'no-cache'}).then(response => {
      if (!response.ok) throw new Error('Avatars unavailable');
      return response.json();
    }).then(manifest => {
      if (manifest.league_id !== (d.league.sleeper_league_id || window.SPARTY_SLEEPER_SAMPLE?.league_id) || !Array.isArray(manifest.owners)) return;
      avatarVersion = typeof manifest.generated_at_utc === 'string' ? encodeURIComponent(manifest.generated_at_utc) : '';
      avatars = new Map(manifest.owners.map(row => [row.owner_id,row.image]));
      render();
    }).catch(() => { /* Published scores and initials remain available. */ });
    if(!latestRound && window.SPARTY_SLEEPER)window.SPARTY_SLEEPER.completedWeek(season.year,week,currentGames.filter(g=>g.week===week)).then(rows=>{scorers=rows;renderLeaders(games[index]);});
  } catch (_) {
    $('ticker-content').hidden = true;
    $('ticker-status').textContent = 'Results unavailable. Run the exporter and verifier successfully to restore this snapshot.';
  }
})();
