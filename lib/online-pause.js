'use strict';
// Both server runtimes use the same pause rules. The browser cannot advance a frozen simulation.
function clearInputs(members){for(const p of members){p.input={};p.inputAt=0;p.trigger=null;}}
function pauseRoom(room,members,value){
 if(!['playing','intermission'].includes(room.run?.phase)||!!room.paused===value)return false;
 room.paused=value;
 clearInputs(members);
 if(!value&&room.run.phase==='playing'){room.run.countdown=3;room.resuming=true;}
 return true;
}
function updateHost(room,members,isPresent){
 const old=members.find(p=>p.id===room.host);
 if(old&&isPresent(old))return false;
 const next=members.find(isPresent);
 if(!next)return false;
 room.host=next.id;return true;
}
function metadata(room,members){
 return {host:room.host,hostName:members.find(p=>p.id===room.host)?.profile.name||'Commander',onlinePaused:!!room.paused,onlineResuming:!!room.resuming&&room.run?.countdown>0};
}
module.exports={clearInputs,pauseRoom,updateHost,metadata};
