'use strict';
// Both server runtimes use the same pause rules. The browser cannot advance a frozen simulation.
function clearInputs(members){for(const p of members){p.input={};p.inputAt=0;p.trigger=null;}}
function pauseRoom(room,members,value,actor){
 if(!['playing','intermission'].includes(room.run?.phase)||!!room.paused===value)return false;
 room.paused=value;room.pausedBy=value?actor?.profile.name:null;
 clearInputs(members);
 if(!value&&room.run.phase==='playing'){room.run.countdown=5;room.resuming=true;}
 return true;
}
function updateHost(room,members,isPresent){
 const old=members.find(p=>p.id===room.host);
 // Keep the creator's seat separate from temporary authority during an absence.
 const creator=members.find(p=>p.id===(room.preferredHost||room.creatorId));
 const next=creator&&isPresent(creator)?creator:old&&isPresent(old)?old:members.find(isPresent);
 if(!next)return false;
 if(!creator)delete room.preferredHost;
 if(!room.run&&!members.some(p=>p.id===room.creatorId))room.creatorId=next.id;
 if(next===old)return false;
 room.host=next.id;return true;
}
function metadata(room,members){
 return {coHosts:members.filter(p=>p.coHost).map(p=>p.id),pausedBy:room.pausedBy||null,host:room.host,hostName:members.find(p=>p.id===room.host)?.profile.name||'Commander',onlinePaused:!!room.paused,onlineResuming:!!room.resuming&&room.run?.countdown>0};
}
function assign(room,members,actor,m){
 if(actor.id!==room.host||room.run&&room.run.phase!=='intermission')throw Error('Only the host can change roles in the lobby or intermission.');
 const target=members.find(p=>p.id===m.id&&!p.left&&p.id!==room.host);
 if(!target||typeof m.value!=='boolean')throw Error('Invalid co-host selection.');
 target.coHost=m.value;
}
function admit(room,p){
 if(!room.run)return;
 const run=room.run;
 run.armor[p.id]={value:2,max:4};
 run.players.push({...p.profile,id:p.id,connected:true});
 run.ready[p.id]=false;
}
module.exports={assign,admit,clearInputs,pauseRoom,updateHost,metadata};
