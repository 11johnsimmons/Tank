'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const E=require('../lib/engine'),S=require('../lib/session'),L=require('../lib/campaign.json'),T=require('../lib/campaign-transfer');
const {createHub}=require('../lib/realtime'),{memoryBus}=require('../lib/realtime-bus'),R=require('../lib/rooms');
const wire=require('../lib/wire'),fs=require('node:fs'),vm=require('node:vm');
const drain=()=>new Promise(resolve=>setImmediate(resolve));
async function setup(t){
 let now=100000;const clock=()=>now,hub=createHub(memoryBus(clock),{clock,manual:true});
 await hub.start();t.after(()=>hub.close());
 async function client(body){
  const s=new EventEmitter();let seq=0;
  Object.assign(s,{readyState:1,bufferedAmount:0,errors:[],close(){this.readyState=3;this.emit('close')},send(raw){
   const m=JSON.parse(raw);if(m.type==='welcome')s.w=m;if(m.type==='error')s.errors.push(m.message);
   if(m.type==='lobby')s.lobby=m;if(m.type==='state')s.state=m.state;
   if(m.type==='delta')s.state=wire.apply(s.state,m.patch);
  }});
  const send=m=>s.emit('message',Buffer.from(JSON.stringify(m)),false);
  s.act=(type,args={})=>send({type:'action',message:{type,...args},id:++seq});
  hub.attach(s);send({...body,wire:48});await drain();return s;
 }
 async function start(mode,extra={},body={}){
  const host=await client({type:'create',cfg:{mode,maxPlayers:8,startRound:11,...extra},...body});
  assert.deepEqual(host.errors,[]);
  const guest=await client({type:'join',code:host.w.code});
  for(const p of [host,guest])p.act('ready',{value:false});
  host.act('start');await drain();assert.deepEqual(host.errors,[]);
  const room=hub.rooms.get(host.w.code).r;
  assert.equal(room.run.game.tanks.filter(p=>!p.ai&&p.type==='player').length,2);
  assert.equal(guest.state.view.round,host.state.view.round);
  return {room,host,guest};
 }
 return {start,client,step:async()=>{now+=250;hub.step();await drain()}};
}
function win(run){
 run.countdown=0;run.game.result={winner:'players',stats:[]};S.tick(run,{});
}
test('every campaign mission loads directly, invalid selections reset and noncampaign ignores the picker',()=>{
 const {cleanConfig}=require('../lib/validate');
 for(let n=1;n<=L.length;n++){
  const cfg=cleanConfig({mode:'campaign',startRound:n}),r=S.start(L,[{id:'p1'},{id:'p2'}],cfg);
  S.launch(r);assert.equal(r.game.round,n);assert.equal(r.checkpoint.round,n);
 }
 for(const n of [0,-1,1.5,L.length+1])assert.equal(cleanConfig({mode:'campaign',startRound:n}).startRound,1);
});
test('host mission 11, win, save mission 12 in the bound browser slot, reload, start a different lobby',async t=>{
 const {start,step}=await setup(t);
 const {room,host,guest}=await start('campaign',{campaignName:'John'});
 assert.equal(host.lobby.cfg.campaignName,'John');assert.equal(room.run.game.round,11);
 win(room.run);room.run.flags=3;await step();
 assert.equal(host.state.phase,'intermission');assert.equal(host.state.campaignProgress.round,12);
 assert.equal(guest.state.campaignProgress,undefined);
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8'),db=new Map();
 const ctx={S,L,CampaignTransfer:T,mode:'campaign',online:true,me:host.w.id,lobbyData:host.lobby,
  localStorage:{setItem:(k,v)=>db.set(k,v)},room:'TEST53',campaignOpened53:1,SLOT_KEY41:'slot-',slotIndex41:{slots:[{id:'john',name:'John'}]},
  activeSlot41:()=>({id:'another'}),slotSave41:()=>null,state:host.state};
 vm.runInNewContext(source.slice(source.indexOf('let boundSlot53='),source.indexOf("$('save53').onclick"))+"boundSlot53='john';saveOnline53(state,false);saveOnline53(state,true);this.notice=saveNotice53",ctx);
 assert.match(ctx.notice,/Saved John · Mission 12/);assert.equal(db.size,1);
 const restored=S.restore(L,JSON.parse(db.get('slot-john')));assert.equal(restored.round,12);
 const next=await start('campaign',{startRound:12},{progress:T.capture(restored,'local',L.length)});
 assert.notEqual(next.room.code,room.code);assert.equal(next.room.run.game.round,12);
 assert.equal(next.room.run.checkpoint.round,11);assert.equal(next.room.run.flags,3);
});
test('all other modes launch with two seats, including cooperative, team and free-for-all custom maps',async t=>{
 const {start,client}=await setup(t);
 for(const mode of ['classic','team','ffa','survival']){
  const {room}=await start(mode);assert.equal(room.run.round,1);assert.equal(room.run.cfg.mode,mode);
 }
 const custom=E.arena();custom.name='Shared board';custom.playerSpawnSlots.length=2;
 custom.enemies.push({type:'brown',x:15,y:4});
 for(const customRule of ['campaign','team','ffa']){
  const {room,guest}=await start('custom',{customRule},{custom});
  assert.equal(room.cfg.maxPlayers,2);assert.equal(guest.state.view.name,custom.name);
  assert.equal(room.run.game.cfg.mode,customRule);
  assert.equal(room.run.game.tanks.some(t=>t.team==='enemy'),customRule==='campaign');
  assert.equal(room.run.game.obs.length,custom.obstacles.length);
 }
 custom.playerSpawnSlots.length=1;
 const bad=await client({type:'create',cfg:{mode:'custom'},custom});assert.ok(bad.errors.length);
});
test('survival synchronizes host build, undo, move, expansion, submit and wave restart',async t=>{
 const {start,step}=await setup(t);const {room,host,guest}=await start('survival');
 const run=room.run;run.round=10;win(run);await step();assert.equal(guest.state.phase,'build');
 const build=(op,args={})=>host.act('build',{round:11,op,...args});
 guest.act('build',{round:11,op:'expand',horizontal:'left',vertical:'top'});assert.ok(guest.errors.length);
 build('expand',{horizontal:'left',vertical:'top'});assert.equal(run.buildExpanded,true);
 const o=run.buildMap.obstacles[0];build('move',{id:o.id,x:o.x-1,y:o.y});assert.equal(run.buildMap.obstacles[0].x,o.x-1);
 build('place',{x:0,y:0});build('undo');assert.equal(run.buildRemaining,2);
 build('place',{x:0,y:0});build('place',{x:1,y:0});assert.equal(guest.state.buildRemaining,0);
 build('submit');assert.deepEqual(host.errors,[]);assert.equal(guest.state.phase,'intermission');
 assert.deepEqual(run.ready,{});
 assert.equal(run.checkpointReminder,true);host.act("skip");
 assert.equal(run.phase,'playing');
 assert.equal(guest.state.view.round,11);assert.equal(run.game.obs.filter(o=>o.built).length,2);
});

test('intermission defaults ready, opt-out stops the clock, last ready restarts five seconds despite reminders',async t=>{
 const {start,step}=await setup(t);
 const {room,guest}=await start('campaign',{startRound:25});
 const run=room.run;
 win(run);assert.equal(run.round,26);assert.deepEqual(run.ready,{});
 run.checkpointReminder=run.intelReminder=true;
 await step();assert.ok(run.countdown<5);
 guest.act('ready',{value:true});
 for(let i=0;i<21;i++)await step();
 assert.equal(run.phase,'intermission');assert.equal(run.countdown,5);
 guest.act('ready',{value:false});
 for(let i=0;i<19;i++)await step();
 assert.equal(run.phase,'intermission');
 await step();assert.equal(run.phase,'playing');assert.equal(run.game.round,26);
 assert.equal(run.countdown,5);
});
test('only the host can start immediately and stale or paused starts are ignored',async t=>{
 const {start,step}=await setup(t);
 const {room,guest,host}=await start('campaign');
 const run=room.run;win(run);await step();
 guest.act('skip');assert.equal(run.phase,'intermission');assert.ok(guest.errors.length);
 host.act('skip',{round:11});assert.equal(run.phase,'intermission');
 host.act('pause');host.act('skip');assert.equal(run.phase,'intermission');
 host.act('resume');guest.act('ready',{value:true});
 host.act('skip',{round:12});
 assert.equal(run.phase,'playing');assert.equal(guest.state.view.round,12);assert.equal(run.countdown,5);
});
