/* Execute real page scripts against synthetic season transitions with a small DOM adapter. */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../../..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
function page(file,snapshot,scripts,hash=''){
 const html=read(file),nodes=new Map();
 function element(tag='div'){
  const n={tag,tagName:tag.toUpperCase(),hidden:false,textContent:'',value:'',children:[],options:[],events:{},dataset:{},style:{},attributes:{},classList:{contains:()=>false,add(){},remove(){},toggle(){}},
   append(...children){this.children.push(...children)},replaceChildren(...children){this.children=children},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,v){this.events[k]=v},focus(){},querySelector(){return element()},querySelectorAll(){return []},matches(){return false}};
  let markup='';Object.defineProperty(n,'innerHTML',{get:()=>markup,set(v){markup=v;if(tag==='select'){n.options=[...v.matchAll(/<option[^>]*value="([^"]*)"[^>]*>/g)].map(m=>({value:m[1]}));n.value=n.options[0]?.value||'';}}});
  return n;
 }
 for(const m of html.matchAll(/<([a-z0-9]+)\b([^>]*\bid="([^"]+)"[^>]*)>/gi)){const n=element(m[1]);n.hidden=/\bhidden(?:\s|>|$)/.test(m[2]);const tab=m[2].match(/data-season-tab="([^"]+)"/);if(tab)n.dataset.seasonTab=tab[1];nodes.set(m[3],n)}
 const get=id=>nodes.get(id)||null;
 const selectors=new Map();const query=selector=>{if(!selectors.has(selector))selectors.set(selector,element());return selectors.get(selector)};
 const context={window:{SPARTY_ON_DATA:snapshot,events:{},addEventListener(k,v){this.events[k]=v},matchMedia:()=>({matches:true,addEventListener(){}})},document:{getElementById:get,createElement:element,querySelector:query,querySelectorAll:q=>q==='[data-season-tab]'?[...nodes.values()].filter(n=>n.dataset.seasonTab):[],addEventListener(){}},setTimeout:()=>1,clearTimeout(){},fetch:()=>Promise.reject(Error('offline')),console,location:{hash}};
 vm.createContext(context);for(const f of scripts)vm.runInContext(read(f),context,{filename:f});return {get,context};
}
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const bracketScripts = ['assets/season-sections.js', 'assets/postseason.js', 'assets/playoff-predictor.js'];
const text = n => [n.textContent, ...n.children.map(text)].join(' ');
const expected = {
 regular14: /Week 14/, opening: /Week 14/, pending: /Week 14/, quarterfinal: /Quarterfinal/,
 semifinal: /Semifinal/, complete: /Championship/, week1: /Week 1\b/
};
for (const [phase, latest] of Object.entries(expected)) {
 const snapshot = JSON.parse(cp.execFileSync(python, [path.join(__dirname,'season_ui_fixture.py'),phase], {maxBuffer:40*1024*1024}));
 for(const [html,script,id] of [['current-season.html','app','homepage'],['seasons.html','seasons','seasons-page'],['owners.html','owners','owners-page'],['records.html','records','records-page'],['head-to-head.html','head-to-head','rivalry-page']]){
  test(`${html} accepts ${phase} and its interactive selection`,()=>{
   const {get}=page(html,structuredClone(snapshot),['assets/season-analytics.js','assets/season-status.js',`assets/${script}.js`]);
   assert.equal(get(id).hidden,false,get('load-status').textContent);assert.equal(get('load-status').hidden,true);
   if(['owners','head-to-head','records'].includes(script)){
    const footer=get(({owners:'owners','head-to-head':'rivalry',records:'records'})[script]+'-footer').textContent;
    const expectedLabel={regular14:/Regular season complete/,opening:/Regular season complete/,pending:/Regular season complete/,
     quarterfinal:/Playoffs through Week 15/,semifinal:/Playoffs through Week 16/,complete:/Season complete/,week1:/2027 · Through Week 1/};
    assert.match(footer,expectedLabel[phase]);
    if(script!=='owners' && phase==='pending')assert.match(get('season-stage').textContent,/Week 15 awaiting confirmation/);
    if(script!=='owners' && phase==='complete')assert.equal(get('season-stage').textContent,'Offseason');
    if(script==='records' && phase==='complete')assert.ok(get('record-counts').innerHTML.includes('<strong>'+snapshot.season_summaries.length+'</strong>'));
   }
   if(script==='app'){
    assert.match(get('results-title').textContent,latest);
    if(phase==='opening') assert.doesNotMatch(get('freshness').textContent,/Playoffs.*Week 14/);
    if(phase==='complete'){
     assert.match(get('season-intro').textContent,/Week 1 of 2027/);
     assert.doesNotMatch(get('matchups').innerHTML,/Closest game/);
    }
    if(phase==='week1'){
     assert.match(get('freshness').textContent,/2027.*Week 1/);
     assert.equal(get('scoreboard-week').options.length,1);
    }
   }
   if(script==='seasons'){
    get('year-select').events.change({target:{value:String(phase==='week1'?2027:2026)}});
    assert.match(get('season-heading').textContent,phase==='week1'?/2027/:/2026/);
    assert.equal(get('standings-chip').textContent,phase==='week1'?'Through Week 1':'Final regular season');
    if(phase==='quarterfinal')assert.match(get('season-honors').innerHTML,/Quarterfinals complete/);
    if(phase==='complete'){
     assert.match(get('season-honors').innerHTML,/CHAMPION/);
     for(const field of ['season-footer','weekly-context','year-detail-context'])assert.doesNotMatch(get(field).textContent,/in progress/i);
    }
   }
   if(script==='owners'){
    if(phase==='pending'||phase==='quarterfinal'){
     const first=snapshot.seasons.find(s=>s.status==='Current').playoff_bracket[0];
     get('owner-select').events.change({target:{value:first.team1_owner_id}});
     assert.match(get('owner-seasons-body').innerHTML,phase==='pending'?/Quarterfinalist/:/Semifinalist/);
     get('owner-select').events.change({target:{value:snapshot.current_standings.find(s=>s.rank===12).owner_id}});
     assert.match(get('owner-seasons-body').innerHTML,/Did not qualify/);
    }
    get('owner-select').events.change({target:{value:'owner-jack'}});assert.equal(get('owner-name').textContent,'Jack');
   }
   if(script==='head-to-head'){
    get('owner-a').events.change({target:{value:'owner-jack'}});get('owner-b').events.change({target:{value:'owner-kyle'}});assert.match(get('rivalry-title').textContent,/Jack vs Kyle/);
   }
  });
 }
 test(`home page accepts ${phase} and selects latest completed stage`,()=>{
  const {get}=page('index.html',structuredClone(snapshot),['assets/home.js']);
  assert.equal(get('ticker-content').hidden,false,get('ticker-status').textContent);
  assert.match(get('ticker-title').textContent,latest);
  if(phase==='regular14')assert.match(get('home-freshness').textContent,/Regular season complete/i);
  if(phase==='opening'||phase==='pending')assert.match(get('home-freshness').textContent,/Quarterfinals/i);
  if(phase==='pending')assert.match(get('home-season-link').textContent,/awaiting confirmation/i);
  assert.equal(get('home-season-link').hidden,phase==='week1');
  assert.equal(get('ticker-navigation').hidden,phase==='complete');
  if(phase==='complete'){
   assert.match(get('home-freshness').textContent,/Season complete/i);
   assert.ok(get('home-season-link').textContent.includes(snapshot.championships.find(c=>c.year===2026).champion_owner_name));
  } else if(phase!=='week1')assert.match(get('home-season-link').textContent,/bracket/i);
  else assert.match(get('ticker-title').textContent,/2027.*Week 1/);
 });
 test(`schedule analysis accepts ${phase} and excludes playoff scores`,()=>{const result=require('../../../assets/schedule-swap.js').build(snapshot);assert.equal(result.weeks,phase==='week1'?1:14);assert.equal(result.teams.length,12);});
 test(`season tabs and bracket reflect ${phase} without a forecast`,()=>{
  const {get,context}=page('current-season.html',structuredClone(snapshot),bracketScripts);
  const bracket=get('projected-bracket'), regular=phase==='week1';
  assert.equal(get('view-standings').hidden,!regular);
  assert.equal(get('view-playoffs').hidden,regular);
  assert.equal(get('playoff-predictor').hidden,!regular);
  assert.equal(get('playoff-content').hidden,true);
  assert.equal(bracket.hidden,false);
  assert.equal(bracket.children.length,3);
  if(regular){
   assert.match(get('playoff-status').textContent,/two completed weeks/);
   assert.match(get('bracket-status').textContent,/If the season ended today/);
   return;
  }
  assert.equal(get('tab-playoffs').textContent,'Playoffs');
  assert.ok(get('view-playoffs').children.includes(get('bracket-panel')));
  if(phase==='regular14')assert.match(get('bracket-status').textContent,/Provisional matchups/);
  else{
   assert.equal(get('bracket-title').textContent,phase==='complete'?'Final playoff bracket':'Playoff bracket');
   if(phase==='opening'){
    assert.match(get('bracket-status').textContent,/Official quarterfinal/);
    assert.doesNotMatch(text(bracket),/· Final/);
   } else if(phase!=='pending')assert.match(text(bracket),/· Final/);
   if(phase==='complete')assert.match(get('bracket-status').textContent,/wins the 2026 championship.*127\.00–97\.00/);
  }
  for(const key of ['standings','results','transactions','draft-picks','analytics','playoffs']){
   context.location.hash='#'+key;
   context.window.events.hashchange();
   assert.equal(get('view-'+key).hidden,false);
  }
 });
 if(phase==='pending')test('pending scores do not declare winners or change completed results',()=>{
  const data=structuredClone(snapshot);
  const {get}=page('current-season.html',data,['assets/season-analytics.js','assets/app.js',...bracketScripts],'#results');
  assert.equal(get('view-results').hidden,false);
  assert.match(get('results-title').textContent,/Week 14/);
  assert.equal(get('scoreboard-week').options.length,14);
  assert.match(get('bracket-status').textContent,/Awaiting Sleeper confirmation/);
  const bracket=get('projected-bracket');
  assert.match(text(bracket),/Pending.*121\.00.*91\.00/);
  assert.match(text(bracket.children[1]),/Winner of Game 1/);
  assert.doesNotMatch(text(bracket),/· Final|✓/);
 });
 if(phase==='complete')test('final Max PF requires a matching league and regular-season cutoff',()=>{
  const data=structuredClone(snapshot);
  data.league.sleeper_league_id='correct';
  const {get,context}=page('current-season.html',data,['assets/season-analytics.js','assets/app.js']);
  const send=(league_id,max_pf_through_week)=>context.window.events['sparty-sleeper-totals']({detail:{
   season:2026,league_id,max_pf_through_week,teams:data.current_standings.map(s=>({owner_id:s.owner_id,max_pf:9999.99}))
  }});
  send('correct',14);
  assert.match(get('standings-body').innerHTML,/9,999\.99/);
  for(const args of [['wrong',14],['correct',15],['correct',null]]){
   send(...args);
   assert.doesNotMatch(get('standings-body').innerHTML,/9,999\.99/);
   assert.match(get('max-pf-status').textContent,/unavailable/);
  }
 });
}
