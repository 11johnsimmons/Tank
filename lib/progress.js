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
 if(!creator||room.cfg.mode!=='campaign'||!run||run.complete||run.round<1)return null;
 return {id:key(creator.resume),data:require('./campaign-transfer').capture(run,creator.id,levels.length)};
}
function apply(run,data){
 if(!data)return;
 const transfer=require('./campaign-transfer');
 const checked=transfer.clean(data,run.round,levels.length);
 if(!checked)throw Error('Invalid campaign progress.');
 transfer.restore(run,checked,run.players[0].id);
}
module.exports={key,capture,apply};
