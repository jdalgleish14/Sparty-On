const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.resolve(__dirname, '../../..', file), 'utf8');
const html = read('current-season.html');
const text = node => [node.textContent, ...node.children.map(text)].join(' ').trim();

function sample() {
  // Deliberately different league size, number of rounds and season.
  const teams = [
    {owner_id:'c', owner_name:'Cora', team:'Third', roster_id:30},
    {owner_id:'a', owner_name:'Ana', team:'A & B', roster_id:20},
    {owner_id:'b', owner_name:'Ben', team:'The Bees', roster_id:10}
  ];
  const picks = teams.flatMap(({owner_id:id}) => [2,1,3].map(round => ({
    round, original_owner_id:id, owner_id:id==='c' || (id==='b' && round===1) ? 'a' : id
  })));
  return {schema:1, season:2029, league_id:'league', base_league_id:'league', league_season:2028,
    rounds:3, teams, picks, updated_at_utc:'2028-12-22T17:30:00Z'};
}
function mount(data, protocol='https:') {
  const nodes = new Map(), events = {};
  const element = tag => ({
    tag, children:[], value:'', textContent:'', hidden:false, events:{}, className:'', dataset:{},
    append(...children){ this.children.push(...children); },
    replaceChildren(...children){ this.children=children; },
    addEventListener(key,fn){ this.events[key]=fn; },
    setAttribute(key,value){ this[key]=value; },
    focus(){ document.activeElement=this; }
  });
  for(const [,tag,attrs,id] of html.matchAll(/<([\w-]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node=element(tag);
    node.hidden=/\bhidden\b/.test(attrs);
    const tab=attrs.match(/data-season-tab="([^"]+)"/);
    if(tab) node.dataset.seasonTab=tab[1];
    nodes.set(id,node);
  }
  const get=id=>nodes.get(id);
  get('analytics-view').options=[];
  get('page-title').textContent='Playoffs';
  get('season-intro').textContent='Follow the bracket.';
  const document={getElementById:get, createElement:element,
    querySelectorAll:q=>q==='[data-season-tab]'?[...nodes.values()].filter(n=>n.dataset.seasonTab):[]};
  const window={
    SPARTY_ROOKIE_PICKS:data, SpartyRookiePicks:{valid:d=>d?.schema===1 && d.league_id==='league'},
    addEventListener(key,fn){events[key]=fn;}
  };
  const context=vm.createContext({window, document, location:{protocol, hash:'#draft-picks'}});
  for(const file of ['assets/season-sections.js','assets/rookie-picks.js']) vm.runInContext(read(file),context,{filename:file});
  const choose=id=>{const select=get('rookie-owner');select.focus();select.value=id;select.events.change();};
  const update=detail=>events['sparty-rookie-picks']({detail});
  const fail=()=>events['sparty-rookie-picks-error']();
  return {get,choose,update,fail,document};
}

test('draft picks has a direct tab link, and the bundle and validator load before the view',()=>{
  const files=[...html.matchAll(/data-sparty-src="([^"?]+)/g)].map(m=>m[1]);
  const order=['site-data/rookie-picks.js','assets/rookie-picks-refresh.js','assets/rookie-picks.js'].map(s=>files.indexOf(s));
  assert.ok(order[0]>=0 && order[0]<order[1] && order[1]<order[2]);
  assert.match(html,/connect-src 'self' https:\/\/api\.sleeper\.app;/);
  const {get}=mount(sample());
  assert.equal(get('tab-draft-picks')['aria-selected'],'true');
  assert.equal(get('view-draft-picks').hidden,false);
  assert.equal(get('view-standings').hidden,true);
  assert.equal(get('page-title').textContent,'Current season');
  get('tab-standings').events.click();
  assert.equal(get('page-title').textContent,'Playoffs');
  assert.equal(get('season-intro').textContent,'Follow the bracket.');
});
test('original teams are alphabetical, and every round shows its current holder and trade status',()=>{
  const {get}=mount(sample(),'file:');
  assert.equal(get('rookie-title').textContent,'2029 rookie draft picks');
  assert.equal(get('rookie-summary').textContent,'9 picks · 3 rounds · 4 traded');
  assert.equal(get('rookie-stamp').textContent,'Saved');
  assert.match(get('rookie-cadence').textContent,/Offline copy/);
  assert.equal(get('rookie-time').dateTime,sample().updated_at_utc);
  assert.equal(get('rookie-head').children[0].children.length,4);
  const rows=get('rookie-body').children;
  assert.deepEqual(rows.map(row=>text(row.children[0])),['Ana 7 held A & B','Ben 2 held The Bees','Cora 0 held Third']);
  assert.equal(text(rows[1].children[1]),'Ana Traded');
  assert.equal(text(rows[1].children[2]),'Ben');
  assert.equal(rows[1].children[0].scope,'row');
  assert.equal(get('rookie-holdings').hidden,true);
});
test('holdings include extras, exact original teams, zero-pick rounds and owners without picks',()=>{
  const {get,choose}=mount(sample());
  choose('a');
  assert.equal(get('rookie-holdings').hidden,false);
  assert.match(text(get('rookie-holdings-title')),/Ana.*7 picks held · 4 acquired/);
  assert.match(text(get('rookie-rounds').children[0]),/Own pick.*Originally Ben.*The Bees.*Originally Cora.*Third/);
  assert.equal(get('rookie-body').children.flatMap(r=>r.children).filter(n=>n.className.includes('rookie-held')).length,7);
  choose('b');
  assert.match(text(get('rookie-rounds').children[0]),/No picks/);
  choose('c');
  assert.match(text(get('rookie-holdings-title')),/0 picks held/);
  assert.equal((text(get('rookie-rounds')).match(/No picks/g)||[]).length,3);
  choose('');
  assert.equal(get('rookie-holdings').hidden,true);
});
test('checks preserve focus, retain the owner across changes and recover from errors',()=>{
  const {get,choose,update,fail,document}=mount(sample());
  choose('a');
  const picker=get('rookie-owner'),before=picker.children;
  const fresh={...sample(),checked_at_utc:'2028-12-22T18:40:00Z'};
  update(fresh);
  assert.equal(get('rookie-stamp').textContent,'Checked');
  assert.equal(get('rookie-time').dateTime,fresh.checked_at_utc);
  assert.equal(picker.children,before);
  fail();
  assert.match(get('rookie-picks-status').textContent,/last verified picks/);
  assert.equal(get('rookie-content').hidden,false);
  update({...fresh,league_id:'unrelated',picks:[]});
  assert.equal(picker.children,before);
  fresh.picks[0].owner_id='b';
  update(fresh);
  assert.equal(get('rookie-picks-status').hidden,true);
  assert.equal(document.activeElement,picker);
  assert.equal(picker.value,'a');
  assert.match(text(get('rookie-holdings-title')),/6 picks held/);
  assert.equal(text(get('rookie-body').children[2].children[2]),'Ben Traded');
});
test('missing data does not invent owners, and a verified final board disables the live cadence label',()=>{
  const {get,update}=mount(undefined);
  assert.equal(get('rookie-content').hidden,true);
  assert.match(get('rookie-picks-status').textContent,/No verified/);
  update({...sample(),draft_complete:true});
  assert.equal(get('rookie-content').hidden,false);
  assert.match(get('rookie-cadence').textContent,/Final draft board/);
});
