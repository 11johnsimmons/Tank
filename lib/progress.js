'use strict';
const {createHash}=require('node:crypto');
const levels=require('./campaign.json');
// The creator's private seat token authorizes a new lobby. Never expose it in cfg.
function key(token){
 if(typeof token!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(token))throw Error('Invalid campaign key.');
 return createHash('sha256').update(token).digest('hex');
}
function capture(room){
 const run=room.run,creator=room.members.find(p=>p.id===room.creatorId);
 if(!creator||room.cfg.mode!=='campaign'||!run||run.complete||run.round<1||run.round===1&&!run.history.length)return null;
 // A new roster starts at the mission boundary without the previous team's
 // player IDs, individual scores, orders, armor or in-flight projectiles.
 const {round,flags,flagMilestone,intelReports,intelMilestone}=run;
 return {id:key(creator.resume),data:{round,flags,flagMilestone,intelReports,intelMilestone,checkpoint:run.checkpoint.round}};
}
function apply(run,data){
 if(!data)return;
 if(!Number.isInteger(data.round)||data.round<1||data.round>levels.length||
    !Number.isInteger(data.checkpoint)||data.checkpoint<1||data.checkpoint>data.round)throw Error('Invalid campaign progress.');
 run.round=data.round;run.checkpoint.round=data.checkpoint;
 for(const k of ['flags','flagMilestone','intelReports','intelMilestone'])if(Number.isSafeInteger(data[k])&&data[k]>=0)run[k]=data[k];
}
module.exports={key,capture,apply};
