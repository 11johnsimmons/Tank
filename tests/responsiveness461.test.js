'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {service,aimInput}=require('../lib/rooms'),{createMemoryStore}=require('../lib/store'),{cleanInput}=require('../lib/validate');
const {localTank}=require('../public/js/online-motion');
test('the displayed local turret responds immediately without mutating the authoritative tank',()=>{
 const own={id:'a',state:'active',x:4,y:4,aim:0,body:0};
 const v={t:1};const out=localTank(own,v,{x:1,y:0,aim:Math.PI/2},.1,()=>true);
 assert.equal(out.aim,Math.PI/2);assert.ok(out.x>own.x);assert.equal(own.x,4);assert.equal(own.aim,0);
 assert.equal(localTank(own,v,{x:1,y:0,aim:1},.1,()=>false).x,4);
 assert.equal(localTank({...own,station:'station'},v,{x:1,aim:1},.1,()=>true).x,4);
 assert.equal(localTank(own,v,{x:1},10,()=>true).x,4.36);
});
test('server aims toward the exact cursor point using current tank position and correct floor',()=>{
 const run={game:{w:40,floorStride:20,tanks:[{id:'a',x:25,y:5}]}};
 const i=cleanInput({aim:0,aimX:5,aimY:10,aimFloor:1});
 assert.equal(aimInput(run,'a',i).aim,Math.PI/2);
 assert.equal(aimInput(run,'a',{...i,aimFloor:0}).aim,0);
 assert.equal(cleanInput({aimX:Infinity,aimY:1,aimFloor:0}).aimX,undefined);
});
test('short click fires exactly once, pause cancels queued triggers, intermission timer remains frozen',async()=>{
 let now=10000;const store=createMemoryStore(),svc=service(store,{clock:()=>now});
 const h=await svc.connect({type:'create',cfg:{mode:'campaign',maxPlayers:2},profile:{name:'Host'}},'a');
 const code=h.packets[0].code,id=h.packets[0].id;let seq=0;
 const poll=async(messages=[],input={})=>{now+=180;return svc.poll({connection:h.connection,actions:messages.map(message=>({id:++seq,message})),input})};
 const data=async()=>await store.get(code);
 await poll([{type:'ready',value:false},{type:'start'}]);for(let n=0;n<18;n++)await poll();
 let {room}=await data();assert.equal(room.run.countdown,0);const before=room.run.game.tanks.find(t=>t.id===id).stats.shots;
 await poll([{type:'trigger',kind:'fire',input:{aim:0}}]);await poll();await poll();
 ({room}=await data());assert.equal(room.run.game.tanks.find(t=>t.id===id).stats.shots,before+1);
 await poll([{type:'trigger',kind:'fire',input:{aim:0}},{type:'pause'}]);const frozen=(await data()).room.run.game.t;
 await poll();assert.equal((await data()).room.run.game.t,frozen);assert.equal((await data()).room.members[0].trigger,null);
 await poll([{type:'resume'}]);
 // Force the intermission fixture without playing a whole mission.
 let entry=await data();entry.room.run.phase='intermission';entry.room.run.countdown=9;entry.room.run.ready={};await store.save(code,entry.rev,entry.room);
 const paused=await poll([{type:'pause'}]);assert.equal(paused.phase,'paused');const count=(await data()).room.run.countdown;
 for(let n=0;n<6;n++)await poll();assert.equal((await data()).room.run.countdown,count);
 await poll([{type:'resume'}]);assert.equal((await data()).room.run.countdown,count);await poll();assert.ok((await data()).room.run.countdown<count);
});
