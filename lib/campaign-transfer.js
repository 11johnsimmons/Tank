// Only mission-boundary data crosses between a solo game and a fresh lobby.
// Never import a browser's simulation, roster, player IDs or network credentials.
(function(root,make){
 if(typeof module==='object')module.exports=make();else root.CampaignTransfer=make();
})(this,function(){
 'use strict';
 const counts=['flags','flagMilestone','intelReports','intelMilestone','highest','checkpointSequence41'];
 const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
 function clean(data,round,limit){
  if(!data||!integer(round,1,limit)||data.round!==round||!integer(data.checkpoint,1,round))return null;
  const out={round,checkpoint:data.checkpoint};
  for(const k of counts)if(integer(data[k],0,limit*2))out[k]=data[k];
  if(integer(data.number,0,limit*2))out.number=data.number;
  if(data.checkpointVersion===55)out.checkpointVersion=55;
  if(integer(data.armor,0,4))out.armor=data.armor;
  if(integer(data.checkpointArmor,0,4))out.checkpointArmor=data.checkpointArmor;
  if(data.intelKnown===true)out.intelKnown=true;
  if(data.bonusRound===round-1&&[8,14,19,24,30,38,42,50,56,62,68,74,82,92,99].includes(data.bonusRound))out.bonusRound=data.bonusRound;
  if(data.wonPrevious===true&&round>1)out.wonPrevious=true;
  // Validate an ordered checkpoint history without accepting arbitrary game state.
  if(integer(data.failures,0,1))out.failures=data.failures;
  if(Array.isArray(data.previous)){
   let ceiling=data.checkpoint,number=out.number||1;
   out.previous=[];
   for(const c of data.previous.slice(0,limit)){
    if(!c||!integer(c.round,1,ceiling-1)||!integer(c.number,0,number-1))break;
    out.previous.push({round:c.round,number:c.number,armor:integer(c.armor,0,4)?c.armor:2});
    ceiling=c.round;number=c.number;
   }
  }
  return out;
 }
 // Browser slots and imported saves are local progress records, not account credentials.
 function unlockedMission66(highest,run,limit){
  const count=integer(highest,0,limit)?highest:0;
  const completed=integer(run?.highest,0,limit)?run.highest:0;
  const reached=integer(run?.round,1,limit)?run.round:1;
  const wins=Array.isArray(run?.history)?run.history.filter(h=>h?.win&&!h.bonus&&integer(h.round,1,limit)).map(h=>h.round):[];
  return Math.min(limit,Math.max(1,count+1,completed+1,reached,...wins.map(n=>n+1)));
 }
 function canStart66(round,highest,saved,limit){
  return integer(round,1,limit)&&round<=unlockedMission66(highest,saved,limit);
 }
 function capture(run,id,limit){
  const last=run.history.filter(x=>!x.bonus).at(-1);
  const data={checkpointVersion:55,round:run.round,checkpoint:run.checkpoint.round,number:run.checkpoint.number,
   armor:run.armor[id]?.value??2,checkpointArmor:run.checkpoint.armor?.[id]?.value??2,
   bonusRound:run.bonusRound,wonPrevious:!!last?.win&&last.round===run.round-1,
   intelKnown:!!(run.intelUnlocked40?.[run.round]||run.intelPlans?.[run.round])};
  data.failures=run.checkpoint.failures||0;
  data.previous=[];
  for(let c=run.checkpoint.previous;c&&data.previous.length<limit;c=c.previous)
   data.previous.push({round:c.round,number:c.number,armor:c.armor?.[id]?.value??2});
  for(const k of counts)data[k]=run[k];
  return clean(data,run.round,limit);
 }
 function restore(run,data,id){
  if(!data)return;
  run.round=data.round;
  run.checkpoint={round:data.checkpoint,armor:{},total42:{},streak42:0,failures:data.failures||0};
  let parent=run.checkpoint;
  for(const c of data.previous||[]){
   parent.previous={round:c.round,number:c.number,armor:{[id]:{value:c.armor,max:4}},total42:{},streak42:0,failures:0};
   parent=parent.previous;
  }
  for(const k of counts)if(data[k]!=null)run[k]=data[k];
  run.checkpoint.number=data.number??(data.checkpoint===1?0:1);
  if(!data.checkpointVersion){for(let c=run.checkpoint;c;c=c.previous)c.number=Math.max(0,c.number-1);run.checkpointSequence41=Math.max(0,run.checkpointSequence41-1)}
  run.checkpointVersion=55;
  run.checkpointSequence41=Math.max(run.checkpointSequence41,run.checkpoint.number);
  if(data.armor!=null)run.armor[id]={value:data.armor,max:4};
  if(data.checkpointArmor!=null)run.checkpoint.armor[id]={value:data.checkpointArmor,max:4};
  if(data.intelKnown)run.intelUnlocked40[run.round]=true;
  if(data.bonusRound)run.bonusRound=data.bonusRound;
  if(data.wonPrevious)run.history.push({win:true,round:run.round-1,checkpoint:data.checkpoint});
 }
 return {capture,clean,restore,unlockedMission66,canStart66};
});
