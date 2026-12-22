/* The published pick IDs identify original teams, never projected draft positions. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const select = $('rookie-owner');
  if (!select) return;
  const status = $('rookie-picks-status');
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  });
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const totalText = n => n + (n === 1 ? ' pick' : ' picks');
  let board, signature;

  function prepare(data) {
    const teams = [...data.teams].sort((a,b) => a.owner_name.localeCompare(b.owner_name, 'en'));
    const owners = new Map(teams.map(team => [team.owner_id, team]));
    const rounds = Array.from({length:data.rounds}, (_,i) => i + 1);
    const original = new Map(teams.map(team => [team.owner_id, new Map()]));
    const held = new Map(teams.map(team => [team.owner_id, []]));
    let traded = 0;
    for (const pick of data.picks) {
      original.get(pick.original_owner_id).set(pick.round, pick.owner_id);
      held.get(pick.owner_id).push(pick);
      if (pick.owner_id !== pick.original_owner_id) traded++;
    }
    return {teams, owners, rounds, original, held, traded};
  }

  function renderBoard() {
    const row = element('tr');
    const title = element('th', 'Original team');
    title.scope = 'col';
    row.append(title);
    for (const round of board.rounds) {
      const th = element('th', 'Round ' + round);
      th.scope = 'col';
      row.append(th);
    }
    $('rookie-head').replaceChildren(row);
    $('rookie-body').replaceChildren(...board.teams.map(team => {
      const tr = element('tr');
      const owner = element('th');
      owner.scope = 'row';
      const identity = element('div', undefined, 'rookie-identity');
      identity.append(element('strong', team.owner_name), element('span', board.held.get(team.owner_id).length + ' held', 'rookie-count'));
      owner.append(identity, element('span', team.team, 'rookie-team'));
      tr.append(owner);
      for (const round of board.rounds) {
        const holder = board.original.get(team.owner_id).get(round);
        const td = element('td');
        const acquired = holder !== team.owner_id;
        td.append(element('span', board.owners.get(holder).owner_name));
        if (acquired) {
          td.className = 'rookie-traded';
          td.append(element('span', 'Traded', 'rookie-tag'));
        }
        if (holder === select.value) td.className += ' rookie-held';
        tr.append(td);
      }
      return tr;
    }));
  }

  function showOwner() {
    const selected = board.owners.get(select.value);
    renderBoard();
    $('rookie-holdings').hidden = !selected;
    if (!selected) return;
    const picks = board.held.get(selected.owner_id);
    const acquired = picks.filter(p => p.original_owner_id !== selected.owner_id).length;
    $('rookie-holdings-title').textContent = selected.owner_name + ' · ' + selected.team +
      ' · ' + totalText(picks.length) + ' held · ' + acquired + ' acquired';
    $('rookie-rounds').replaceChildren(...board.rounds.map(round => {
      const group = element('section');
      const sources = board.teams.filter(t => board.original.get(t.owner_id).get(round) === selected.owner_id);
      group.append(element('h4', 'Round ' + round));
      if (!sources.length) group.append(element('p', 'No picks'));
      else {
        const list = element('ul');
        for (const source of sources) {
          const own = source.owner_id === selected.owner_id;
          const item = element('li', own ? 'Own pick' : 'Originally ' + source.owner_name);
          if (!own) item.append(element('span', source.team, 'rookie-team'));
          list.append(item);
        }
        group.append(list);
      }
      return group;
    }));
  }

  function unavailable() {
    status.hidden = false;
    status.textContent = board ? 'Could not refresh from Sleeper. Showing the last verified picks.'
      : 'No verified draft picks are available yet. Try again when you’re online.';
  }

  function update(data) {
    if (!window.SpartyRookiePicks?.valid(data)) return unavailable();
    const checked = Number.isFinite(Date.parse(data.checked_at_utc));
    const date = checked ? data.checked_at_utc : data.updated_at_utc;
    $('rookie-time').dateTime = date;
    $('rookie-time').textContent = format.format(new Date(date));
    $('rookie-stamp').textContent = checked ? 'Checked' : 'Saved';
    $('rookie-cadence').textContent = data.draft_complete ? 'Sleeper · Final draft board'
      : location.protocol === 'file:' ? 'Sleeper · Offline copy' : 'Sleeper · Checks every 5 minutes while open';
    $('rookie-source').hidden = false;
    status.hidden = true;
    status.textContent = '';
    // Poll timestamps can change without any changes to pick ownership. Do not
    // rebuild the native picker on those checks or interrupt keyboard navigation.
    const key = JSON.stringify([data.season, data.rounds, data.teams, data.picks, data.draft_complete]);
    if (key === signature) return;
    board = prepare(data);
    const previous = select.value;
    const all = element('option', 'All owners');
    all.value = '';
    select.replaceChildren(all, ...board.teams.map(team => {
      const option = element('option', team.owner_name + ' · ' + totalText(board.held.get(team.owner_id).length));
      option.value = team.owner_id;
      return option;
    }));
    select.value = board.owners.has(previous) ? previous : '';
    $('rookie-title').textContent = data.season + ' rookie draft picks';
    $('rookie-summary').textContent = totalText(data.picks.length) + ' · ' +
      data.rounds + (data.rounds === 1 ? ' round' : ' rounds') + ' · ' + board.traded + ' traded';
    showOwner();
    $('rookie-content').hidden = false;
    signature = key;
  }

  select.addEventListener('change', showOwner);
  window.addEventListener('sparty-rookie-picks', event => update(event.detail));
  window.addEventListener('sparty-rookie-picks-error', unavailable);
  update(window.SPARTY_ROOKIE_PICKS);
})();
