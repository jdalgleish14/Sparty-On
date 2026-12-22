/* Shared by the browser and the scheduled snapshot job. No draft slots are inferred from standings. */
(() => {
  'use strict';
  const YEAR = 2027, ROUNDS = 4, COUNT = 12;
  const PREFIX = 'window.SPARTY_ROOKIE_PICKS = ';
  const apiRoot = 'https://api.sleeper.app/v1';
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const leagueId = id => typeof id === 'string' && /^\d+$/.test(id);
  const key = (round, original) => round + '/' + original;
  const number = value => Number.isSafeInteger(value) && value > 0;
  const parse = text => {
    check(text.startsWith(PREFIX) && text.trimEnd().endsWith(';'), 'Invalid draft pick file');
    return JSON.parse(text.trimEnd().slice(PREFIX.length, -1));
  };

  function valid(board, data) {
    if (!board || board.schema !== 1 || board.season !== YEAR || board.rounds !== ROUNDS ||
        ![YEAR - 1, YEAR].includes(board.league_season) ||
        typeof board.draft_complete !== 'boolean' || (board.draft_complete && board.league_season !== YEAR) ||
        !leagueId(board.base_league_id) || !leagueId(board.league_id) ||
        (board.league_season === YEAR - 1 && board.base_league_id !== board.league_id) ||
        !Number.isFinite(Date.parse(board.updated_at_utc)) ||
        !Array.isArray(board.teams) || board.teams.length !== COUNT ||
        !Array.isArray(board.picks) || board.picks.length !== ROUNDS * COUNT) return false;
    if (data) {
      const active = data.seasons?.find(s => s.status === 'Current');
      const currentId = active?.sleeper_league_id || data.league?.sleeper_league_id;
      if (data.validation_report?.status !== 'PASS' || !active || !currentId) return false;
      if (active.year === YEAR - 1 && board.base_league_id !== currentId) return false;
      if (active.year >= YEAR && !data.seasons.some(s => s.year === YEAR &&
          (s.sleeper_league_id || currentId) === board.league_id)) return false;
    }
    const owners = new Set(), rosters = new Set(), unique = new Set();
    for (const t of board.teams) {
      if (!t || !number(t.roster_id) || rosters.has(t.roster_id) || owners.has(t.owner_id) ||
          typeof t.owner_id !== 'string' || !t.owner_id.startsWith('owner-') ||
          typeof t.owner_name !== 'string' || !t.owner_name.trim() || typeof t.team !== 'string' || !t.team.trim()) return false;
      owners.add(t.owner_id);
      rosters.add(t.roster_id);
    }
    for (const p of board.picks) {
      if (!p || !number(p.round) || p.round > ROUNDS || !owners.has(p.original_owner_id) || !owners.has(p.owner_id)) return false;
      unique.add(key(p.round, p.original_owner_id));
    }
    return unique.size === board.picks.length;
  }

  // A returned pick can disappear from the sparse traded-picks list. Check the most
  // recent completed trade before treating a previously transferred pick as returned.
  async function verifyReturns(removed, get, path) {
    const latest = new Map();
    for (let week = 0; week <= 18; week++) {
      const rows = await get(path + '/transactions/' + week);
      check(Array.isArray(rows), 'Incomplete return history');
      for (const tx of rows) {
        if (tx?.type !== 'trade' || tx.status !== 'complete') continue;
        for (const p of tx.draft_picks || []) {
          const id = key(p.round, p.roster_id);
          if (String(p.season) !== String(YEAR) || !removed.has(id)) continue;
          const stamp = tx.status_updated || tx.created;
          check(number(stamp), 'Missing trade time');
          const old = latest.get(id);
          check(!old || stamp !== old.stamp || old.holder === p.owner_id, 'Ambiguous pick transfer');
          if (!old || stamp > old.stamp) latest.set(id, {stamp, holder:p.owner_id});
        }
      }
    }
    for (const [id, original] of removed) {
      check(latest.get(id)?.holder === original, 'Previously moved pick disappeared without a verified return');
    }
  }

  async function snapshot(config, data, sourceId, get, previous, now) {
    check(leagueId(sourceId) && leagueId(config.league_id), 'Missing Sleeper league ID');
    const active = data.seasons.find(s => s.status === 'Current');
    check(data.validation_report?.status === 'PASS' && active?.year === config.season &&
          (active.sleeper_league_id || data.league.sleeper_league_id) === config.league_id, 'Site and roster map disagree');
    check(!previous || valid(previous), 'Invalid prior ownership board');
    const path = '/league/' + sourceId;
    const [league, rosters, traded] = await Promise.all([get(path), get(path + '/rosters'), get(path + '/traded_picks')]);
    const year = Number(league?.season);
    check(league?.league_id === sourceId && [YEAR-1, YEAR].includes(year) &&
          ((sourceId === config.league_id && year === config.season) ||
           (config.season === YEAR-1 && year === YEAR && league.previous_league_id === config.league_id)),
          'Unlinked or incorrect draft source');
    check(!previous || year >= previous.league_season, 'Refusing to revert to the outgoing league');
    check(league.settings?.draft_rounds === ROUNDS && league.total_rosters === COUNT &&
          Array.isArray(rosters) && rosters.length === COUNT && Array.isArray(traded), 'Incomplete league settings or data');
    const pinned = new Map(Object.entries(config.sleeper_user_ids || {}).map(([rid, uid]) => [uid, config.rosters[rid]]));
    check(pinned.size === COUNT && [...pinned.keys()].every(leagueId), 'Invalid pinned accounts');
    const names = new Map(data.owners.map(o => [o.owner_id, o.owner_name]));
    const teamNames = new Map(data.current_standings.map(t => [t.owner_id, t.team]));
    const teams = rosters.map(r => {
      const id = pinned.get(r.owner_id);
      check(id && number(r.roster_id) && (!r.league_id || r.league_id === sourceId) &&
            (sourceId !== config.league_id || config.rosters[r.roster_id] === id), 'Unexpected roster or account');
      return {roster_id:r.roster_id, owner_id:id, owner_name:names.get(id), team:teamNames.get(id)?.trim()};
    }).sort((a,b) => a.roster_id - b.roster_id);
    const owners = new Map(teams.map(t => [t.roster_id,t.owner_id]));
    check(owners.size === COUNT && new Set(owners.values()).size === COUNT, 'Duplicate team or account');
    const overrides = new Map();
    function assign(round, original, holder) {
      const id = key(round, original);
      check(number(round) && round <= ROUNDS && owners.has(original) && owners.has(holder) &&
            !overrides.has(id), 'Duplicate, unknown or out-of-range draft pick');
      overrides.set(id, owners.get(holder));
    }
    let complete = false;
    if (year === YEAR) {
      const drafts = await get(path + '/drafts');
      check(Array.isArray(drafts), 'Missing draft status');
      const rookie = drafts.filter(d => String(d.season) === String(YEAR) &&
        d.settings?.rounds === ROUNDS && d.status === 'complete');
      check(rookie.length <= 1, 'Multiple completed four-round drafts');
      if (rookie.length) {
        const draft = rookie[0];
        check(leagueId(draft.draft_id) && (!draft.league_id || draft.league_id === sourceId), 'Unverified draft identity');
        const selections = await get('/draft/' + draft.draft_id + '/picks');
        check(Array.isArray(selections) && selections.length === COUNT * ROUNDS, 'Incomplete final draft');
        const slots = draft.slot_to_roster_id || {};
        for (const p of selections) assign(p.round, slots[p.draft_slot], p.roster_id);
        complete = true;
      }
    }
    if (!complete) {
      for (const p of traded) {
        check(p && /^\d{4}$/.test(String(p.season)), 'Missing pick year');
        if (String(p.season) === String(YEAR)) assign(p.round, p.roster_id, p.owner_id);
      }
      const missing = new Map();
      for (const p of previous?.picks || []) {
        if (p.original_owner_id === p.owner_id) continue;
        const origin = teams.find(t => t.owner_id === p.original_owner_id)?.roster_id;
        check(origin, 'Original franchise requires an owner review');
        if (!overrides.has(key(p.round, origin))) missing.set(key(p.round, origin), origin);
      }
      if (missing.size) await verifyReturns(missing, get, path);
    }
    const picks = [];
    for (let round = 1; round <= ROUNDS; round++) {
      for (const t of teams) picks.push({round, original_owner_id:t.owner_id,
        owner_id:overrides.get(key(round, t.roster_id)) || t.owner_id});
    }
    const board = {schema:1,season:YEAR,base_league_id:config.league_id,league_id:sourceId,league_season:year,
      rounds:ROUNDS,draft_complete:complete,teams,picks,updated_at_utc:now};
    check(valid(board,data), 'Invalid ownership board');
    if (previous) {
      const {checked_at_utc, ...saved} = previous;
      if (JSON.stringify({...board,updated_at_utc:saved.updated_at_utc}) === JSON.stringify(saved))
        board.updated_at_utc = saved.updated_at_utc;
    }
    return board;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {YEAR, PREFIX, apiRoot, valid, parse, snapshot};
    return;
  }
  const site = window.SPARTY_ON_DATA;
  const usable = b => valid(b, site);
  window.SpartyRookiePicks = {valid:usable};
  const view = document.getElementById('view-draft-picks');
  if (!view || !/^https?:$/.test(location.protocol)) return;
  let busy = false, last = 0;
  const announce = (name, detail) => window.dispatchEvent(new CustomEvent(name, {detail}));
  async function refresh() {
    if (busy || view.hidden || document.hidden || Date.now()-last < 15000) return;
    let board = window.SPARTY_ROOKIE_PICKS;
    if (usable(board) && board.draft_complete) return;
    busy = true;
    last = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const read = async (url, asText=false) => {
      const res = await fetch(url, {cache:'no-store',signal:controller.signal,credentials:'omit'});
      check(res.ok, 'Draft pick source unavailable');
      return asText ? res.text() : res.json();
    };
    try {
      // A scheduled check can discover the renewed league while this page stays open.
      const saved = parse(await read('site-data/rookie-picks.js', true));
      check(usable(saved), 'Invalid saved picks');
      if (!usable(board) || saved.league_season > board.league_season ||
          Date.parse(saved.updated_at_utc) > Date.parse(board.checked_at_utc || board.updated_at_utc)) {
        board = window.SPARTY_ROOKIE_PICKS = saved;
        announce('sparty-rookie-picks', board);
      }
      if (board.draft_complete) return;
      const config = await read('site-data/sleeper/owner_map.json');
      const next = await snapshot(config, site, board.league_id, p => read(apiRoot+p), board, new Date().toISOString());
      next.checked_at_utc = new Date().toISOString();
      window.SPARTY_ROOKIE_PICKS = next;
      announce('sparty-rookie-picks', next);
    } catch (_) {
      announce('sparty-rookie-picks-error');
    } finally { clearTimeout(timeout); busy = false; }
  }
  new MutationObserver(refresh).observe(view,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',refresh);
  for (const event of ['online','pageshow']) window.addEventListener(event,refresh);
  setInterval(refresh,300000);
  setTimeout(refresh,0);
})();
