#!/usr/bin/env node
/* Independent of the Week 1 standings switch and the daily transaction job. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {YEAR, PREFIX, apiRoot, valid, parse, snapshot} = require('../../assets/rookie-picks-refresh.js');

async function getJson(endpoint) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(apiRoot + endpoint, {
        headers:{Accept:'application/json','User-Agent':'sparty-on-draft-picks/1.0'},
        signal:AbortSignal.timeout(15000)
      });
      if (!response.ok) throw Error('Sleeper HTTP ' + response.status);
      return await response.json();
    } catch (err) {
      if (attempt >= 2) throw err;
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}

async function sourceLeague(config, previous, get) {
  if (config.season === YEAR) return config.league_id;
  if (config.season !== YEAR - 1) throw Error('Unexpected season for the 2027 tracker');
  // Keep using the verified successor through the offseason. The snapshot builder
  // rechecks its previous_league_id and every roster on each refresh.
  if (previous?.league_season === YEAR && previous.base_league_id === config.league_id) return previous.league_id;
  const ids = new Set();
  const accounts = new Set(Object.values(config.sleeper_user_ids || {}));
  if (accounts.size !== 12) throw Error('Expected 12 pinned accounts');
  for (const uid of accounts) {
    if (typeof uid !== 'string' || !/^\d+$/.test(uid)) throw Error('Invalid pinned user ID');
    const list = await get('/user/' + uid + '/leagues/nfl/' + YEAR);
    if (!Array.isArray(list)) throw Error('Could not verify linked league');
    for (const item of list) {
      if (item.previous_league_id === config.league_id && String(item.season) === String(YEAR)) {
        if (typeof item.league_id !== 'string' || !/^\d+$/.test(item.league_id)) throw Error('Invalid linked league ID');
        ids.add(item.league_id);
      }
    }
  }
  if (ids.size > 1) throw Error('Multiple linked leagues. Confirm the correct renewal before updating picks.');
  return ids.size ? [...ids][0] : config.league_id;
}

async function run(root, get=getJson, now=()=>new Date().toISOString()) {
  const read = name => fs.readFileSync(path.join(root,name),'utf8');
  const config = JSON.parse(read('sleeper/owner_map.json'));
  const site = JSON.parse(read('site-data.js').replace(/^window\.SPARTY_ON_DATA = /,'').trimEnd().replace(/;$/,''));
  const target = path.join(root,'rookie-picks.js');
  const priorText = fs.existsSync(target) ? read('rookie-picks.js') : '';
  const previous = priorText ? parse(priorText) : null;
  if (previous && !valid(previous)) throw Error('Prior draft snapshot is invalid');
  if (previous?.draft_complete || config.season > YEAR) {
    if (!previous?.draft_complete) throw Error('Review the missing final 2027 draft snapshot');
    return {board:previous, changed:false};
  }
  const source = await sourceLeague(config, previous, get);
  const board = await snapshot(config, site, source, get, previous, now());
  const output = PREFIX + JSON.stringify(board,null,2) + ';\n';
  if (output === priorText) return {board, changed:false};
  const temp = target + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(temp, output, {encoding:'utf8',flag:'wx'});
    fs.renameSync(temp,target);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
  return {board,changed:true};
}

module.exports = {run,sourceLeague};
if (require.main === module) {
  run(path.join(__dirname,'../../site-data')).then(({board,changed}) => {
    const moved = board.picks.filter(p => p.owner_id !== p.original_owner_id).length;
    console.log('2027 rookie picks: '+board.picks.length+' verified, '+moved+' held by another team. '+
                'Sleeper season '+board.league_season+'. '+(changed?'Snapshot refreshed.':'No change.'));
  }).catch(error => {
    console.error('Pick refresh stopped. Last verified board retained.', error.message, error.cause?.message || '');
    process.exitCode = 1;
  });
}
