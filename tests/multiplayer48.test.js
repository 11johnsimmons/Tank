'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const E=require('../lib/engine'),S=require('../lib/session'),Wire=require('../lib/wire');
const {cleanConfig}=require('../lib/validate'),{createHub,delta}=require('../lib/realtime');
const {memoryBus}=require('../lib/realtime-bus'),R=require('../lib/rooms');
const levels=require('../lib/campaign.json');
const roster=n=>Array.from({length:n},(_,i)=>({name:'Player '+i,id:'p'+i}));
const json=v=>JSON.parse(JSON.stringify(v));
const drain=()=>new Promise(resolve=>setImmediate(resolve));
test('Campaign and Classic stay capped at eight, public competitive limits are sixteen',()=>{
 for(const mode of ['campaign','classic','team','ffa']){
  const limit=mode==='team'||mode==='ffa'?16:8;
  const cfg=cleanConfig({mode,maxPlayers:50,aiTeammates:7});
  assert.equal(cfg.maxPlayers,limit);
  assert.equal(cleanConfig({mode}).maxPlayers,limit);
  assert.equal(cleanConfig({mode,maxPlayers:4}).maxPlayers,4);
  const room={members:[],ready:{},cfg};
  for(let i=0;i<limit;i++)R.addMember(room,{},100);
  assert.throws(()=>R.addMember(room,{},100),/full/);
  assert.equal(R.lobby(room,100).players.length,limit);
  assert.equal(R.addMember(room,{token:room.members[0].resume},100).id,room.members[0].id);
  for(let i=1;i<=limit;i++){
   const run=S.start(levels,roster(i),cfg);S.launch(run);
   const players=S.state(run,'p0').players,tanks=run.game.tanks.filter(t=>t.type==='player');
   assert.deepEqual(tanks.map(t=>t.id),players.map(p=>p.id));
   assert.equal(tanks.filter(t=>!t.ai).length,i);
   assert.ok(tanks.length<=limit);
  }
 }
});
test('large boards are valid, separated and symmetric, and both arena sizes have two floors',()=>{
 for(const mode of ['team','ffa']){
  assert.equal(E.validate(E.arena(16,mode)),true);
  for(let n=2;n<=16;n++){
   const cfg=cleanConfig({mode,maxPlayers:16});
   const run=S.start(levels,roster(n),cfg);S.launch(run);
   const g=run.game;
   assert.equal(g.tanks.length,n+(mode==='team'?n%2:0));
   assert.equal(g.floorWidth,n>8?36:28);assert.equal(g.floorCount,2);
   if(n===16)assert.equal(new Set(g.tanks.map(t=>t.team)).size,mode==='team'?2:16);
   if(mode==='team')assert.equal(g.tanks.filter(t=>t.team==='red').length,g.tanks.length/2);
   for(const t of g.tanks){
    assert.ok(E.free(g,t.x,t.y,t));
    for(const u of g.tanks)if(t!==u)assert.ok(Math.hypot(t.x-u.x,t.y-u.y)>=2);
   }
   if(n===16){
    assert.equal(new Set(g.tanks.map(t=>t.callsign)).size,mode==='team'?8:16);
    for(const t of g.tanks)assert.ok(g.tanks.some(u=>u.x+t.x===g.floorWidth&&u.y+t.y===g.h));
   }
  }
 }
});
test('entity changes, additions, visibility loss and deleted fields reconstruct without mutating history',()=>{
 const a={round:1,remove:true,view:{floor:0,tanks:[{id:'a',x:1},{id:'hidden',x:1},{id:'b',flag:true}],shots:[]}};
 const b={round:1,view:{tanks:[{id:'b'},{id:'a',x:2},{id:'new'}],shots:[{id:1,x:1}]}};
 const before=json(a),patch=json(Wire.patch(a,b));
 assert.deepEqual(Wire.apply(a,patch),b);assert.deepEqual(a,before);
 assert.equal(JSON.stringify(patch).includes('hidden'),false);
 assert.deepEqual(Wire.patch(b,json(b)),{});
});
class Socket extends EventEmitter{
 constructor(){super();this.readyState=1;this.bufferedAmount=0;this.bytes=0;this.seq=0;this.full=0}
 send(raw){
  const m=JSON.parse(raw);
  if(m.type==='welcome')this.welcome=m;
  if(m.type==='lobby')this.lobby=m;
  if(m.type==='error')this.error=m.message;
  if(m.type==='state'||m.type==='delta'){
   this.bytes+=Buffer.byteLength(raw);
   if(m.type==='state'){this.full++;this.state=m.state}
   else {assert.equal(m.base,this.seq);this.state=Wire.apply(this.state,m.patch)}
   this.seq=m.seq;
  }
 }
 emitPacket(m){this.emit('message',Buffer.from(JSON.stringify(m)),false)}
 action(id,type,value){this.emitPacket({type:'action',id,message:{type,value}})}
 close(){if(this.readyState===1){this.readyState=3;this.emit('close')}}
}
test('one room, 16 connections, three relays, input acknowledgments, pause, resync and reconnect',async t=>{
 let now=100000;const clock=()=>now,bus=memoryBus(clock);
 const hubs=Array.from({length:4},()=>createHub(bus,{clock,manual:true}));
 await Promise.all(hubs.map(h=>h.start()));
 t.after(()=>Promise.all(hubs.map(h=>h.close())));
 const sockets=roster(16).map((profile,i)=>{const s=new Socket();hubs[i%4].attach(s);return s});
 const [host]=sockets;
 host.emitPacket({type:'create',wire:48,cfg:{mode:'team',maxPlayers:16,visibility:'shared'}});await drain();
 const {code}=host.welcome;
 for(const s of sockets.slice(1))s.emitPacket({type:'join',wire:48,code});
 await drain();assert.equal(host.lobby.players.filter(p=>!p.ai).length,16);
 const overflow=new Socket();hubs[2].attach(overflow);overflow.emitPacket({type:'join',wire:48,code});await drain();
 assert.match(overflow.error,/full/);overflow.close();
 for(const [j,s] of sockets.entries()){
  s.emitPacket({type:'action',id:1,message:{type:'side57',side:j%2?'red':'blue'}});
  s.action(2,'ready',false);
 }
 await drain();host.action(3,'start');await drain();
 const item=hubs[0].rooms.get(code),game=item.r.run.game;
 assert.equal(game.tanks.length,16);assert.equal(hubs.reduce((a,h)=>a+h.rooms.size,0),1);
 async function tick(ms=50){now+=ms;for(const h of hubs)h.step();await drain()}
 for(let i=1;i<=100;i++)await tick();
 const start=game.tanks.map(t=>[t.x,t.y]);
 for(let seq=1;seq<=20;seq++){
  for(const s of sockets)s.emitPacket({type:'input',seq,input:{x:seq<=10?1:-1,y:.25,aim:seq*.05,fire:seq===10}});
  await drain();await tick();
  if(seq===6)assert.ok(game.tanks.every((t,i)=>Math.hypot(t.x-start[i][0],t.y-start[i][1])>.1));
  for(const s of sockets){
   assert.equal(s.state.view.own,s.welcome.id);
   assert.equal(s.state.ackInput,seq);
   const p=item.r.members.find(p=>p.id===s.welcome.id);
   assert.deepEqual(s.state,Wire.snapshot({...R.state(item.r,p,now).state,ackInput:seq}));
  }
 }
 const initial=host.full;sockets[3].emitPacket({type:'resync'});await drain();
 assert.equal(host.full,initial);assert.equal(sockets[3].full,initial+1);
 host.action(4,'pause');await drain();const frozen=game.t;
 await tick(300);assert.equal(game.t,frozen);assert.ok(sockets.every(s=>s.state.onlinePaused));
 const old=sockets[15];old.close();await drain();
 const next=new Socket();hubs[1].attach(next);next.emitPacket({type:'join',wire:48,code,token:old.welcome.token});await drain();
 assert.equal(next.state.view.own,old.welcome.id);assert.equal(next.state.onlinePaused,true);
 host.action(5,'resume');await drain();assert.equal(next.state.countdown,5);
});
test('compare application payloads for the same 16 moving and firing players over 120 snapshots',()=>{
 const run=S.start(levels,roster(16),cleanConfig({mode:'team',visibility:'full',maxPlayers:16}));
 S.launch(run);run.countdown=0;
 let before,prior,oldBytes=0,newBytes=0;
 for(let seq=1;seq<=120;seq++){
  const inputs=Object.fromEntries(run.players.map(({id},i)=>[id,{x:Math.cos(i+seq/12),y:Math.sin(i+seq/12),aim:i+seq/5,fire:seq%10===1}]));
  for(let step=0;step<3;step++)S.tick(run,inputs);
  assert.equal(run.phase,'playing');
  const state={...S.state(run,'p0'),ackInput:seq},old=json(state),next=Wire.snapshot(state);
  const packet=(full,refresh,diff,prev)=>!prev||refresh?{type:'state',seq,state:full}:{type:'delta',base:seq-1,seq,patch:diff(prev,full)};
  const prevMsg=packet(old,seq%20===0,delta,before),nextMsg=packet(next,(seq-1)%100===0,Wire.patch,prior);
  oldBytes+=Buffer.byteLength(JSON.stringify(prevMsg));newBytes+=Buffer.byteLength(JSON.stringify(nextMsg));
  if(nextMsg.patch)assert.deepEqual(Wire.apply(prior,json(nextMsg.patch)),next);
  before=old;prior=next;
 }
 console.log(JSON.stringify({mode:'team',visibility:'full',snapshots:120,recipientCount:1,oldBytes,newBytes}));
 assert.ok(newBytes<oldBytes*.35);
});

for(const count of [3,8,16])test('moving clients with blocked socket and lost relay delta, '+count+' players',async t=>{
 let now=100000;const clock=()=>now,bus=memoryBus(clock);
 const owner=createHub(bus,{clock,manual:true}),relay=createHub(bus,{clock,manual:true});
 await Promise.all([owner.start(),relay.start()]);t.after(()=>Promise.all([owner.close(),relay.close()]));
 const clients=roster(count).map((_,j)=>{const s=new Socket();(j%2?relay:owner).attach(s);return s});
 const [h,guest,slow]=clients;
 h.emitPacket({type:'create',wire:48,cfg:{mode:count===16?'team':'campaign',visibility:'shared',maxPlayers:count}});
 await drain();const code=h.welcome.code;
 for(const c of clients.slice(1))c.emitPacket({type:'join',wire:48,code});
 await drain();for(const [j,c] of clients.entries()){
  if(count===16)c.emitPacket({type:'action',id:1,message:{type:'side57',side:j%2?'red':'blue'}});
  c.action(count===16?2:1,'ready',false);
 }await drain();h.action(count===16?3:2,'start');await drain();
 const r=owner.rooms.get(code).r;r.run.countdown=0;
 let lost=false,requested=false;
 const receive=guest.send.bind(guest);
 guest.send=raw=>{
  const p=JSON.parse(raw);
  if(p.type==='delta'&&now>=101000&&!lost){lost=true;return}
  if(p.type==='delta'&&p.base!==guest.seq){requested=true;guest.emitPacket({type:'resync'});return}
  receive(raw);
 };
 const ms=[];
 for(let seq=1;seq<=120;seq++){
  now+=50;slow.bufferedAmount=seq>=45&&seq<61?64000:0;
  for(const [j,c] of clients.entries())c.emitPacket({type:'input',seq,input:{x:Math.sin(seq/12+j),y:Math.cos(seq/12+j),aim:seq*.1+j,fire:seq%15===0}});
  await drain();const start=performance.now();owner.step();relay.step();await drain();ms.push(performance.now()-start);
  assert.equal(h.state.ackInput,seq);
  if(seq===59)assert.equal(slow.state.ackInput,44);
  if(seq>=61)for(const c of clients)assert.equal(c.state.ackInput,seq);
 }
 assert.ok(lost&&requested);
 for(const c of clients){
  const p=r.members.find(p=>p.id===c.welcome.id);
  assert.deepEqual(c.state,Wire.snapshot({...R.state(r,p,now).state,ackInput:120}));
 }
 ms.sort((a,b)=>a-b);
 console.log({players:count,serverStepP95ms:ms[113].toFixed(2),maxMs:ms.at(-1).toFixed(2)});
});

test('remote socket pressure skips queued deltas then requests just one fresh board',async t=>{
 let now=100000;const clock=()=>now,bus=memoryBus(clock);
 const owner=createHub(bus,{clock,manual:true}),relay=createHub(bus,{clock,manual:true});
 await Promise.all([owner.start(),relay.start()]);t.after(()=>Promise.all([owner.close(),relay.close()]));
 const a=new Socket(),b=new Socket();owner.attach(a);relay.attach(b);
 a.emitPacket({type:'create',wire:48,cfg:{mode:'campaign'}});await drain();
 b.emitPacket({type:'join',wire:48,code:a.welcome.code});await drain();
 for(const c of [a,b])c.action(1,'ready',false);
 await drain();a.action(2,'start');await drain();
 const tick=async()=>{now+=50;owner.step();relay.step();await drain()};
 const {seq,full}=b;
 b.bufferedAmount=20000;
 for(let i=0;i<10;i++)await tick();
 assert.equal(b.seq,seq);assert.ok(a.seq>seq);
 b.bufferedAmount=0;await tick();await tick();
 assert.equal(b.full,full+1);assert.equal(b.state.countdown,a.state.countdown);
 assert.equal(b.state.view.own,b.welcome.id);
});
test('asynchronous persistence captures the requested tick and still restores old format',async()=>{
 const {packAsync,unpack}=require('../lib/store');
 const room={run:{game:{t:3}}};const saved=packAsync(room);
 room.run.game.t=4;
 assert.equal(unpack(await saved).room.run.game.t,3);
});
