(() => {
 'use strict';
 const tabs=[...document.querySelectorAll('[data-season-tab]')];
 const select=document.getElementById('analytics-view');
 const keys=tabs.map(b=>b.dataset.seasonTab);
 const title=document.getElementById('page-title'), intro=document.getElementById('season-intro');
 const seasonTitle=title?.textContent, seasonIntro=intro?.textContent;
 const data=window.SPARTY_ON_DATA;
 const season=data?.seasons?.find(s=>s.status==='Current');
 const playoffs=keys.includes('playoffs') && data?.validation_report?.status==='PASS' &&
   season && data.league.current_season_through_week===season.regular_season_weeks;
 // Keep the existing #playoffs link useful when predictions give way to the bracket.
 if(playoffs){
  document.getElementById('tab-playoffs').textContent='Playoffs';
  document.getElementById('playoff-predictor').hidden=true;
  document.getElementById('view-playoffs').append(document.getElementById('bracket-panel'));
 }
 function show(key,update){
  if(!keys.includes(key))key=playoffs?'playoffs':'standings';
  tabs.forEach(b=>{const active=b.dataset.seasonTab===key;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;document.getElementById('view-'+b.dataset.seasonTab).hidden=!active;});
  if(title && intro){
   title.textContent=key==='draft-picks'?'Current season':seasonTitle;
   intro.textContent=key==='draft-picks'?'Track rookie picks by owner, original team and round.':seasonIntro;
  }
  const analytics=select.value;
  document.querySelectorAll('[data-analytics-view]').forEach(p=>p.hidden=p.dataset.analyticsView!==analytics);
  if(update){try{history.replaceState(null,'','#'+key+(key==='analytics'?'/'+analytics:''));}catch(_){/* Navigation works with restricted local history. */}}
 }
 function fromHash(){const [key,view]=location.hash.slice(1).split('/');if([...select.options].some(o=>o.value===view))select.value=view;show(key,false);}
 tabs.forEach((button,index)=>{
  button.addEventListener('click',()=>show(button.dataset.seasonTab,true));
  button.addEventListener('keydown',event=>{let next;if(event.key==='ArrowRight')next=(index+1)%tabs.length;else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;else return;event.preventDefault();tabs[next].focus();show(tabs[next].dataset.seasonTab,true);});
 });
 select.addEventListener('change',()=>show('analytics',true));window.addEventListener('hashchange',fromHash);fromHash();
})();
