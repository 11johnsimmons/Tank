'use strict';
const S=require('./session');
function details(r,p,members){
 const run=r.run;
 const data={coHosts:members.filter(q=>q.coHost&&q.id!==r.host).map(q=>q.id)};
 if(run.cfg?.mode==='campaign'&&p.id===r.creatorId&&!run.complete){
  data.campaignProgress=require('./campaign-transfer').capture(run,p.id,require('./campaign.json').length);
 }
 if(run.phase==='intermission'){
  data.requests=(run.requests||[]).filter(x=>p.id===r.host||x.id===p.id)
   .map(x=>({...x,name:members.find(q=>q.id===x.id)?.profile.name||'Guest'}));
  data.reportOpen=!!run.reportOpen;
 }
 return data;
}
function handle(r,p,m,members,connected,deny){
 const run=r.run;
 if(run?.phase!=='intermission'||run.complete||m.round!==run.round)return;
 const host=p.id===r.host;
 if(m.type==='role'){
  if(!host)deny();
  const target=members.find(q=>q.id===m.id&&q.id!==r.host);
  if(target&&connected(target))target.coHost=m.value===true;
  return;
 }
 const key=m.key;
 if(!['flag','intel'].includes(key)||run.cfg.mode!=='campaign')return;
 const pending=run.requests??=[];
 if(m.type==='dismiss'){
  if(!host)deny();
  run.requests=pending.filter(x=>x.key!==key);
  if(m.reminder57){if(key==='flag')run.checkpointReminder=false;else run.intelReminder=false;run.countdown=5;}
  return;
 }
 const known=run.intelUnlocked40?.[run.round]||run.intelPlans?.[run.round];
 if(key==='flag'?!(run.flags>0&&S.state(run,p.id).canCheckpoint41):
    run.bonusRound||(!known&&!(run.intelReports>0)))return;
 if(!host){
  if(!pending.some(x=>x.id===p.id&&x.key===key))pending.push({id:p.id,key});
  return;
 }
 if(key==='flag'){
  if(!S.setCheckpoint(run))return;
 }else{
  if(!known){
   run.intelReports--;
   (run.intelUnlocked40??={})[run.round]=true;
   run.lastIntelUse38=run.round;
  }
  run.intelReminder=false;
  run.reportOpen=true;
 }
 run.requests=pending.filter(x=>x.key!==key);
}
module.exports={details,handle};
