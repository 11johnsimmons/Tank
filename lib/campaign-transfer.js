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
  if(integer(data.number,1,limit*2))out.number=data.number;
  if(integer(data.armor,0,4))out.armor=data.armor;
  if(integer(data.checkpointArmor,0,4))out.checkpointArmor=data.checkpointArmor;
  if(data.intelKnown===true)out.intelKnown=true;
  if(data.bonusRound===round-1&&[8,14,19,24,30,38,42,50,56,62,68,74,82,92,99].includes(data.bonusRound))out.bonusRound=data.bonusRound;
  if(data.wonPrevious===true&&round>1)out.wonPrevious=true;
  return out;
 }
 function capture(run,id,limit){
  const last=run.history.filter(x=>!x.bonus).at(-1);
  const data={round:run.round,checkpoint:run.checkpoint.round,number:run.checkpoint.number,
   armor:run.armor[id]?.value??2,checkpointArmor:run.checkpoint.armor?.[id]?.value??2,
   bonusRound:run.bonusRound,wonPrevious:!!last?.win&&last.round===run.round-1,
   intelKnown:!!(run.intelUnlocked40?.[run.round]||run.intelPlans?.[run.round])};
  for(const k of counts)data[k]=run[k];
  return clean(data,run.round,limit);
 }
 function restore(run,data,id){
  if(!data)return;
  run.round=data.round;run.checkpoint.round=data.checkpoint;
  for(const k of counts)if(data[k]!=null)run[k]=data[k];
  run.checkpoint.number=data.number||1;
  run.checkpointSequence41=Math.max(run.checkpointSequence41,run.checkpoint.number);
  if(data.armor!=null)run.armor[id]={value:data.armor,max:4};
  if(data.checkpointArmor!=null)run.checkpoint.armor[id]={value:data.checkpointArmor,max:4};
  if(data.intelKnown)run.intelUnlocked40[run.round]=true;
  if(data.bonusRound)run.bonusRound=data.bonusRound;
  if(data.wonPrevious)run.history.push({win:true,round:run.round-1,checkpoint:data.checkpoint});
 }
 return {capture,clean,restore};
});
