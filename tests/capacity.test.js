'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const {service}=require('../lib/rooms'),{createMemoryStore,createRedisStore}=require('../lib/store');
test('16 concurrent independent games, four players each, shared state and private room views',async()=>{
 const store=createMemoryStore();let now=10000;
 const replicas=Array.from({length:4},()=>service(store,{clock:()=>now}));
 const rooms=await Promise.all(Array.from({length:16},async(_,i)=>{
  const host=await replicas[0].connect({type:'create',profile:{name:'Host '+i},cfg:{mode:'campaign',maxPlayers:4,aiTeammates:0}},'host'+i);
  const code=host.packets[0].code;
  const clients=[host];
  for(let j=1;j<4;j++)clients.push(await replicas[j].connect({type:'join',code,profile:{name:'Room '+i+' Player '+j}},'guest'+i+'-'+j));
  return {code,clients};
 }));
 assert.equal(new Set(rooms.map(r=>r.code)).size,16);
 const tick=async(actions,inputs)=>Promise.all(rooms.flatMap((r,i)=>r.clients.map((c,j)=>replicas[j].poll({connection:c.connection,actions:actions?.(i,j)||[],input:inputs?.(i,j)}))));
 now+=180;await tick(()=>[{id:1,message:{type:'ready',value:false}}]);
 now+=180;await Promise.all(rooms.map(r=>replicas[0].poll({connection:r.clients[0].connection,actions:[{id:2,message:{type:'start'}}]})));
 const times=[];const started=performance.now();
 for(let n=0;n<30;n++){
  now+=180;const before=performance.now();const replies=await tick(n===26?(i,j)=>j===0?[{id:3,message:{type:'chat',text:'private-room-'+i+'!'}}]:[]:null,()=>({aim:0,x:0,y:1,fire:true}));
  times.push(performance.now()-before);
  for(let i=0;i<rooms.length;i++)for(let j=0;j<4;j++){
   const reply=replies[i*4+j];assert.equal(reply.phase,'playing');
   assert.equal(reply.packets.find(p=>p.type==='state').state.view.own,rooms[i].clients[j].packets[0].id);
   for(const p of reply.packets.filter(p=>p.type==='chat')) assert.equal(p.text,'private-room-'+i+'!');
  }
 }
 for(const r of rooms){const {room}=await store.get(r.code);assert.equal(room.members.length,4);assert.ok(room.run.game.t>0)}
 times.sort((a,b)=>a-b);
 console.log(JSON.stringify({rooms:16,players:64,polls:30*64,elapsedMs:Math.round(performance.now()-started),batchP95Ms:Math.round(times[Math.ceil(times.length*.95)-1]),storage:'in-process CAS test double; NOT hosted capacity'}));
});
test('preview and production Redis keys are isolated',async()=>{
 const keys=[];
 const fetch=async(_,req)=>{const cmd=JSON.parse(req.body);keys.push(cmd[1]);return{ok:true,json:async()=>({result:null})}};
 const env={UPSTASH_REDIS_REST_URL:'https://example.invalid',UPSTASH_REDIS_REST_TOKEN:'fake'};
 await createRedisStore({...env,VERCEL_ENV:'preview'},fetch).get('ABCDEF');
 await createRedisStore({...env,VERCEL_ENV:'production'},fetch).get('ABCDEF');
 assert.notEqual(keys[0],keys[1]);
});
