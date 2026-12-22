const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {parse, valid, snapshot} = require('../../assets/rookie-picks-refresh.js');
const {sourceLeague, run} = require('./sync.cjs');

const base='1386532723459362816', next='1499876543210987654';
const now='2026-12-22T20:00:00.000Z';
const first={season:'2027',round:1,roster_id:1,owner_id:3,previous_owner_id:1};
const ids=Array.from({length:12}, (_,i)=>i+1);
const uid=i=>(1386532330365009920n+BigInt(i)).toString();
const owner=i=>'owner-'+i;
const league=(id,season)=>({league_id:id,season:String(season),total_rosters:12,settings:{draft_rounds:4}});
function fixture(){
  const config={season:2026,league_id:base,rosters:Object.fromEntries(ids.map(i=>[i,owner(i)])),
    sleeper_user_ids:Object.fromEntries(ids.map(i=>[i,uid(i)]))};
  const data={seasons:[{status:'Current',year:2026,sleeper_league_id:base}],league:{sleeper_league_id:base},
    validation_report:{status:'PASS'},owners:ids.map(i=>({owner_id:owner(i),owner_name:'Member '+i})),
    current_standings:ids.map(i=>({owner_id:owner(i),team:'Team '+i}))};
  const old='/league/'+base, renewed='/league/'+next;
  const res={
    [old]:league(base,2026),[old+'/rosters']:ids.map(i=>({owner_id:uid(i),roster_id:i})),
    [old+'/traded_picks']:[{...first},{...first,season:'2026',round:17},{...first,season:'2028'}],
    [renewed]:{...league(next,2027),previous_league_id:base},[renewed+'/drafts']:[],
    [renewed+'/rosters']:ids.map(i=>({owner_id:uid(i),roster_id:i+20})),
    [renewed+'/traded_picks']:[{...first,roster_id:21,owner_id:23,previous_owner_id:21}]
  };
  const get=async p=>{
    if(p.startsWith('/user/'))return [];
    if(p in res)return res[p];
    if(p.includes('/transactions/'))return [];
    throw Error('Unexpected endpoint '+p);
  };
  const assemble=(prev=null,lid=base,at=now)=>snapshot(config,data,lid,get,prev,at);
  return {config,data,old,renewed,res,get,assemble};
}
const held=(board,i,r)=>board.picks.find(p=>p.original_owner_id===owner(i)&&p.round===r).owner_id;

test('one entry per original pick, including unmoved picks, with no projected slots',async()=>{
  const f=fixture(), result=await f.assemble();
  assert.ok(valid(result,f.data));
  assert.equal(result.picks.length,48);
  assert.equal(held(result,1,1),owner(3));
  assert.equal(held(result,1,2),owner(1));
  assert.equal(result.picks.filter(p=>p.owner_id!==p.original_owner_id).length,1);
  assert.ok(!JSON.stringify(result).includes(uid(1)));
  const repeated=await f.assemble(result,base,'2026-12-23T20:00:00.000Z');
  assert.deepEqual(repeated,result);
});

test('a second trade moves the existing pick once and a trade back restores it',async()=>{
  const f=fixture(), a=await f.assemble();
  f.res[f.old+'/traded_picks'][0]={...first,owner_id:7,previous_owner_id:3};
  const b=await f.assemble(a);
  assert.equal(held(b,1,1),owner(7));
  assert.equal(b.picks.filter(p=>p.owner_id===owner(3)).length,4);
  assert.equal(b.picks.length,48);
  f.res[f.old+'/traded_picks'][0]={...first,owner_id:1,previous_owner_id:7};
  assert.equal(held(await f.assemble(b),1,1),owner(1));
});

test('a missing override requires evidence of a completed return, never a reset from an empty response',async()=>{
  const f=fixture(), a=await f.assemble();
  f.res[f.old+'/traded_picks']=[];
  await assert.rejects(f.assemble(a),/disappeared/);
  const returned={type:'trade',status:'complete',status_updated:200,draft_picks:[{...first,owner_id:1}]};
  f.res[f.old+'/transactions/0']=[returned,{...returned,status_updated:100,draft_picks:[first]},
    {...returned,status:'pending',status_updated:500,draft_picks:[first]}];
  assert.equal(held(await f.assemble(a),1,1),owner(1));
});

test('invalid rosters, draft settings and incomplete or ambiguous picks are rejected', async()=>{
  for(const alter of [
    f=>f.res[f.old+'/rosters'].pop(),
    f=>f.res[f.old+'/rosters'][0].owner_id=uid(2),
    f=>f.res[f.old+'/traded_picks'].push({...first}),
    f=>f.res[f.old+'/traded_picks'][0].owner_id=100,
    f=>f.res[f.old+'/traded_picks'][0].roster_id=0,
    f=>f.res[f.old+'/traded_picks'][0].round=5,
    f=>f.res[f.old+'/traded_picks']=null,
    f=>f.res[f.old].settings.draft_rounds=3,
    f=>f.res[f.old].league_id=next,
    f=>f.data.validation_report.status='FAIL'
  ]){
    const f=fixture();alter(f);await assert.rejects(f.assemble());
  }
});

test('only a unique direct successor can become the offseason source, even if roster numbers change', async()=>{
  const f=fixture(), previous=await f.assemble(), linked=f.res[f.renewed];
  const unrelated={...linked,previous_league_id:'999',league_id:'777'};
  assert.equal(await sourceLeague(f.config,previous,async()=>[unrelated]),base);
  assert.equal(await sourceLeague(f.config,previous,async()=>[unrelated,linked]),next);
  await assert.rejects(sourceLeague(f.config,previous,async()=>[linked,{...linked,league_id:'555'}]),/Multiple/);
  const incoming=await f.assemble(previous,next);
  assert.equal(incoming.league_season,2027);
  assert.equal(held(incoming,1,1),owner(3));
  assert.equal(incoming.teams[0].roster_id,21);
  assert.ok(valid(incoming,f.data));
  await assert.rejects(f.assemble(incoming),/revert/);
  f.res[f.renewed].previous_league_id='555';
  await assert.rejects(f.assemble(previous,next),/Unlinked/);
});

test('a complete 2027 draft uses the 48 actual selection owners, not the old startup draft',async()=>{
  const f=fixture();
  const draft={season:'2027',status:'complete',draft_id:'987654',settings:{rounds:4},
    slot_to_roster_id:Object.fromEntries(ids.map(i=>[i,20+i]))};
  f.res[f.renewed+'/drafts']=[draft,{...draft,settings:{rounds:17}}];
  const selected=f.res['/draft/987654/picks']=ids.flatMap(i=>[1,2,3,4].map(round=>({
    round,draft_slot:i,roster_id:i===2&&round===3?25:20+i
  })));
  const final=await f.assemble(null,next);
  assert.equal(final.draft_complete,true);
  assert.equal(held(final,2,3),owner(5));
  selected.pop();
  await assert.rejects(f.assemble(null,next),/Incomplete final/);
});

test('scheduled sync leaves the saved file byte-identical on no change, error or malformed input',async t=>{
  const f=fixture();
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sparty-picks-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(path.join(dir,'sleeper'));
  fs.writeFileSync(path.join(dir,'sleeper/owner_map.json'),JSON.stringify(f.config));
  fs.writeFileSync(path.join(dir,'site-data.js'),'window.SPARTY_ON_DATA = '+JSON.stringify(f.data)+';');
  const board=path.join(dir,'rookie-picks.js');
  assert.equal((await run(dir,f.get,()=>now)).changed,true);
  const initial=fs.readFileSync(board,'utf8');
  assert.equal((await run(dir,f.get,()=>new Date().toISOString())).changed,false);
  await assert.rejects(run(dir,async()=>{throw Error('offline')}),/offline/);
  f.res[f.old+'/traded_picks']=null;
  await assert.rejects(run(dir,f.get));
  assert.equal(fs.readFileSync(board,'utf8'),initial);
  f.res[f.old+'/traded_picks']=[{...first,owner_id:5}];
  assert.equal((await run(dir,f.get)).changed,true);
  assert.equal(held(parse(fs.readFileSync(board,'utf8')),1,1),owner(5));
});

test('the distributed board is complete, correctly scoped and safe to load as data',()=>{
  const board=parse(fs.readFileSync(path.resolve(__dirname,'../../site-data/rookie-picks.js'),'utf8'));
  assert.ok(valid(board));
  const invalid=structuredClone(board);
  invalid.picks[0]=invalid.picks[1];
  assert.equal(valid(invalid),false);
  assert.equal(valid({...board,league_id:'wrong'}),false);
  assert.equal(valid({...board,season:2028}),false);
  assert.equal(valid({...board,draft_complete:'false'}),false);
  assert.equal(valid({...board,league_season:2026,league_id:board.base_league_id,draft_complete:true}),false);
  assert.throws(()=>parse('alert(1);'));
});
