'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createHub,delta}=require('../lib/realtime'),{memoryBus}=require('../lib/realtime-bus'),{Predictor}=require('../public/js/online-motion');
const {WebSocket}=require('ws'),{createRealtimeServer}=require('../api/ws');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const drain=()=>new Promise(r=>setImmediate(r));
class Socket extends EventEmitter{
 constructor(){super();this.readyState=1;this.bufferedAmount=0;this.received=[];this.state=null;this.seq=0;}
 send(raw){const m=JSON.parse(raw);this.received.push(m);if(m.type==='state'){this.state=m.state;this.seq=m.seq;}if(m.type==='delta'){assert.equal(m.base,this.seq);const {viewDelta,...fields}=m.patch;this.state={...this.state,...fields};if(viewDelta)this.state.view={...this.state.view,...viewDelta};this.seq=m.seq;}}
 sendTo(m){this.emit('message',Buffer.from(JSON.stringify(m)),false);}
 close(){if(this.readyState===1){this.readyState=3;this.emit('close');}}
 get welcome(){return this.received.find(m=>m.type==='welcome')}
 action(id,type,fields={}){this.sendTo({type:'action',id,message:{type,...fields}})}
}
test('separate WebSocket owners and relays: one simulation, independent state, host-only pause, command deduplication, reconnect',async()=>{
 let now=100000;const bus=memoryBus(()=>now),a=createHub(bus,{clock:()=>now,manual:true}),b=createHub(bus,{clock:()=>now,manual:true});
 await Promise.all([a.start(),b.start()]);const host=new Socket(),guest=new Socket();a.attach(host);b.attach(guest);
 host.sendTo({type:'create',cfg:{mode:'campaign',maxPlayers:2},profile:{name:'Host'}});await drain();await drain();assert.ok(host.welcome);
 guest.sendTo({type:'join',code:host.welcome.code,profile:{name:'Guest'}});await drain();await drain();assert.ok(guest.welcome);
 assert.equal(a.rooms.size,1);assert.equal(b.rooms.size,0);
 host.action(1,'ready',{value:false});guest.action(1,'ready',{value:false});await drain();host.action(2,'start');await drain();
 const item=a.rooms.get(host.welcome.code),game=item.r.run.game;
 assert.equal(item.r.run.phase,'playing');assert.equal(guest.state.view.own,guest.welcome.id);
 assert.ok(!JSON.stringify(guest.state).includes(host.welcome.token));
 const ticks=async(n)=>{for(let i=0;i<n;i++){now+=17;a.step();b.step();await drain()}}
 // No browser polls or input messages are needed for the countdown or simulation.
 await ticks(320);assert.equal(item.r.run.countdown,0);assert.ok(game.t>0);
 const tank=game.tanks.find(t=>t.id===guest.welcome.id),x=tank.x,y=tank.y;
 guest.sendTo({type:'input',seq:1,input:{x:0,y:1,aim:0}});await drain();await ticks(12);
 assert.ok(Math.hypot(tank.x-x,tank.y-y)>.05);assert.equal(guest.state.ackInput,1);
 guest.action(2,'pause');await drain();assert.equal(item.r.paused,undefined);assert.ok(guest.received.some(m=>m.type==='error'&&/Only the host/.test(m.message)));
 host.action(3,'pause');await drain();const frozen=JSON.stringify(game);await ticks(60);
 assert.equal(JSON.stringify(game),frozen);assert.equal(guest.state.onlinePaused,true);assert.equal(host.state.onlinePaused,true);
 guest.action(3,'resume');await drain();assert.equal(item.r.paused,true);
 host.action(4,'resume');await drain();assert.equal(item.r.run.countdown,5);assert.equal(guest.state.onlinePaused,false);assert.equal(guest.state.onlineResuming,true);
 // Same discrete command ID may be retried but is applied only once.
 host.action(5,'chat',{text:'Once'});host.action(5,'chat',{text:'Once'});await drain();assert.equal(item.r.events.filter(e=>e.event.text==='Once').length,1);
 const resume=guest.welcome;guest.close();await drain();const rejoined=new Socket();b.attach(rejoined);rejoined.sendTo({type:'join',code:resume.code,token:resume.token});await drain();await drain();assert.equal(rejoined.welcome.id,resume.id);
 assert.equal(rejoined.state.view.own,resume.id);await a.close();await b.close();
});
test('lease fencing prevents old room owners saving after recovery',async()=>{
 let now=10000;const bus=memoryBus(()=>now),room={code:'ABCDEF',v:1};assert.equal(await bus.create('ABCDEF','old',room),true);
 assert.equal(await bus.claim('ABCDEF','new'),null);now+=6001;
 assert.deepEqual(await bus.claim('ABCDEF','new'),room);
 assert.equal(await bus.save('ABCDEF','old',{...room,v:9}),false);
 assert.equal(await bus.save('ABCDEF','new',{...room,v:2}),true);
});
test('delta omits static terrain and config while preserving changes and removed fields',()=>{
 const a={round:1,phase:'playing',view:{t:1,obs:[{x:1}],cfg:{mode:'campaign'},tanks:[{id:'a',x:1}],ghosts:[1]}};
 const b={round:1,phase:'playing',view:{t:2,obs:[{x:1}],cfg:{mode:'campaign'},tanks:[{id:'a',x:2}]}};
 const patch=delta(a,b);assert.deepEqual(patch,{viewDelta:{t:2,tanks:[{id:'a',x:2}],ghosts:null}});assert.ok(JSON.stringify(patch).length<JSON.stringify(b).length);
});
test('prediction moves every rendered frame with 200 ms RTT and respects walls, stop, pause and teleport',()=>{
 const p=new Predictor(),auth={id:'a',x:4,y:4,body:0,aim:0,state:'active'},v={round:1,name:'test',floor:0,t:1};
 const read=(a,i,t,ok=true,allowed=()=>true)=>p.read(a,v,i,t,200,allowed,ok,1,0);
 read(auth,{x:1},0);let previous=4;
 for(let t=16;t<=192;t+=16){const n=read(auth,{x:1},t);assert.ok(n.x>previous);previous=n.x}
 assert.ok(previous>4.5);assert.equal(auth.x,4);
 const stopped=read(auth,{x:0},208);assert.equal(read(auth,{x:0},224).x,stopped.x);
 assert.equal(read(auth,{x:1},240,false).x,4);
 const beforeWall=read(auth,{x:1},256).x;assert.equal(read(auth,{x:1},272,true,()=>false).x,beforeWall);
 v.floor=1;assert.equal(read({...auth,x:12},{x:1},288).x,12);
});
test('real WebSocket handshake and two independent clients play without HTTP polls',async t=>{
 const {server,wss,hub}=createRealtimeServer(memoryBus());
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='ws://127.0.0.1:'+server.address().port+'/api/ws';
 const open=async()=>{const socket=new WebSocket(url),received=[];socket.on('message',raw=>received.push(JSON.parse(raw)));await new Promise((r,j)=>{socket.once('open',r);socket.once('error',j)});return {socket,received,send:m=>socket.send(JSON.stringify(m))}};
 const h=await open(),g=await open();t.after(async()=>{h.socket.terminate();g.socket.terminate();await hub.close();wss.close();await new Promise(r=>server.close(r))});
 const until=async(fn)=>{for(let i=0;i<120;i++){const result=fn();if(result)return result;await wait(25)}throw Error('Timed out waiting for WS packet')};
 h.send({type:'create',cfg:{mode:'campaign',maxPlayers:2},profile:{name:'Host'}});
 const w=await until(()=>h.received.find(m=>m.type==='welcome'));g.send({type:'join',code:w.code,profile:{name:'Guest'}});
 await until(()=>g.received.find(m=>m.type==='welcome'));
 h.send({type:'action',id:1,message:{type:'ready',value:false}});g.send({type:'action',id:1,message:{type:'ready',value:false}});
 await until(()=>h.received.some(m=>m.type==='lobby'&&Object.keys(m.ready).length===2&&Object.values(m.ready).every(x=>!x)));
 h.send({type:'action',id:2,message:{type:'start'}});await until(()=>g.received.find(m=>m.type==='state'&&m.state.phase==='playing'));
 await wait(250);assert.ok(g.received.some(m=>m.type==='delta'));
 h.send({type:'action',id:3,message:{type:'pause'}});await until(()=>g.received.find(m=>m.type==='state'&&m.state.onlinePaused));
});

test('creator returns to a full match, keeps the same tank and can start the next round',async t=>{
 let now=100000;
 const hub=createHub(memoryBus(()=>now),{clock:()=>now,manual:true});
 await hub.start();t.after(()=>hub.close());
 async function enter(message){
  const s=new Socket();hub.attach(s);s.sendTo(message);await drain();return s;
 }
 const original=await enter({type:'create',cfg:{mode:'campaign',maxPlayers:3}});
 const {code,id,token}=original.welcome;
 const guest=await enter({type:'join',code}),third=await enter({type:'join',code});
 const r=hub.rooms.get(code).r;
 for(const s of [original,guest,third])s.action(1,'ready',{value:false});
 original.action(2,'start');
 const tank=r.run.game.tanks.find(p=>p.id===id);
 original.sendTo({type:'leave'});original.close();await drain();
 assert.equal(r.host,guest.welcome.id);
 const fake=await enter({type:'join',code,token:'wrong',resumeOnly:true});
 assert.equal(fake.welcome,undefined);assert.equal(r.host,guest.welcome.id);
 const back=await enter({type:'join',code,token,resumeOnly:true});
 assert.equal(back.welcome.id,id);assert.equal(back.state.host,id);
 assert.equal(back.state.view.own,id);assert.equal(r.members.length,3);
 assert.equal(r.run.game.tanks.find(p=>p.id===id),tank);
 back.sendTo({type:'leave'});back.close();await drain();
 r.run.phase='intermission';r.run.round=2;r.run.ready={[id]:true};
 const again=await enter({type:'join',code,token,resumeOnly:true});
 assert.equal(again.state.host,id);
 again.action(1,'ready',{value:false});
 guest.action(2,'skip');assert.equal(r.run.phase,'intermission');
 again.action(2,'skip');assert.equal(r.run.phase,'intermission');
 for(let i=0;i<100;i++){now+=50;hub.step();await drain()}
 assert.equal(r.run.phase,'playing');
 assert.equal(again.state.view.own,id);assert.equal(again.state.round,2);
});
test('new lobby restores creator mission and checkpoint without giving guests the private key',async t=>{
 let now=100000;const clock=()=>now,hub=createHub(memoryBus(clock),{clock,manual:true});await hub.start();t.after(()=>hub.close());
 const cfg={mode:'campaign'},host=new Socket(),guest=new Socket();hub.attach(host);hub.attach(guest);
 host.sendTo({type:'create',cfg});await drain();
 const {token,code}=host.welcome;
 guest.sendTo({type:'join',code});await drain();
 host.action(1,'ready',{value:false});guest.action(1,'ready',{value:false});host.action(2,'start');await drain();
 const r=hub.rooms.get(code).r;r.run.round=11;r.run.checkpoint.round=8;r.run.flags=1;
 now+=1600;hub.step();await drain();
 assert.ok(host.received.some(m=>m.type==='campaignSaved'&&m.round===11));
 assert.ok(!guest.received.some(m=>m.type==='campaignSaved'));
 const second=new Socket();hub.attach(second);second.sendTo({type:'create',cfg,campaignKey:token});await drain();
 assert.notEqual(second.welcome.code,code);second.action(1,'ready',{value:false});second.action(2,'start');await drain();
 const next=hub.rooms.get(second.welcome.code).r;
 assert.equal(next.run.round,11);assert.equal(next.run.checkpoint.round,8);assert.equal(next.run.flags,1);
 assert.ok(!JSON.stringify(second.received).includes(token));
 const bad=new Socket();hub.attach(bad);bad.sendTo({type:'create',cfg,campaignKey:guest.welcome.token});await drain();
 assert.ok(bad.received.some(m=>m.type==='error'));
});
