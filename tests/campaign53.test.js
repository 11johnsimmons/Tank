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
  const host=await client({type:'create',cfg:{mode,maxPlayers:8,startRound:11,...extra},campaignHighest66:mode==='campaign'?(extra.startRound??11)-1:undefined,...body});
  assert.deepEqual(host.errors,[]);
  const guest=await client({type:'join',code:host.w.code});
  if(mode==='team'||mode==='custom'&&extra.customRule==='team'){host.act('side57',{side:'blue'});guest.act('side57',{side:'red'})}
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
test('campaign engine can initialize any previously unlocked mission; invalid selections reset and noncampaign ignores the picker',()=>{
 const {cleanConfig}=require('../lib/validate');
 for(let n=1;n<=L.length;n++){
  const cfg=cleanConfig({mode:'campaign',startRound:n}),r=S.start(L,[{id:'p1'},{id:'p2'}],cfg);
  S.launch(r);assert.equal(r.game.round,n);const earned=Math.floor((n-1)/5);
  assert.equal(r.checkpoint.round,earned*5||1);
  assert.equal(r.checkpoint.number,earned);
  assert.equal(r.flags,0);assert.equal(r.intelReports,n===1?1:0);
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
  activeSlot41:()=>({id:'another'}),slotSave41:()=>null,SLOTS41:'slots',reachedHighest66:(slot,snap)=>T.unlockedMission66(slot.highest,snap?.run,L.length)-1,state:host.state};
 vm.runInNewContext(source.slice(source.indexOf('let boundSlot53='),source.indexOf("$('save53').onclick"))+"boundSlot53='john';saveOnline53(state,false);saveOnline53(state,true);this.notice=saveNotice53",ctx);
 assert.match(ctx.notice,/Saved John · Mission 12/);assert.equal(db.size,2);assert.equal(JSON.parse(db.get('slots')).slots[0].highest,11);
 const restored=S.restore(L,JSON.parse(db.get('slot-john')));assert.equal(restored.round,12);
 const next=await start('campaign',{startRound:12},{progress:T.capture(restored,'local',L.length)});
 assert.notEqual(next.room.code,room.code);assert.equal(next.room.run.game.round,12);
 assert.equal(next.room.run.checkpoint.round,10);assert.equal(next.room.run.flags,3);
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

test('intermission defaults ready, opt-out stops the clock, last ready restarts five seconds after reminder dismissal',async t=>{
 const {start,step}=await setup(t);
 const {room,guest,host}=await start('campaign',{startRound:25});
 const run=room.run;
 win(run);assert.equal(run.round,26);assert.deepEqual(run.ready,{});
 run.checkpointReminder=run.intelReminder=true;
 await step();assert.equal(run.countdown,5);
 for(const key of ['flag','intel'])host.act('dismiss',{key,round:run.round,reminder57:true});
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
 host.act('resume');host.act('coHost',{id:guest.w.id,value:true});guest.act('ready',{value:true});
 host.act('skip',{round:12});assert.equal(run.phase,'intermission');assert.ok(run.ready[guest.w.id]);
 host.act('coHost',{id:guest.w.id,value:false});host.act('skip');assert.equal(run.phase,'intermission');
 guest.act('ready',{value:false});host.act('ready',{value:true});host.act('skip');assert.equal(run.phase,'intermission');
 host.act('ready',{value:false});
 host.act('skip',{round:12});
 assert.equal(run.phase,'playing');assert.equal(guest.state.view.round,12);assert.equal(run.countdown,5);
});

test('mission picker preserves checkpoint history and failure counts across rooms',async t=>{
 const {start}=await setup(t);
 const {room,host}=await start('campaign',{startRound:25});
 let run=room.run;
 assert.equal(run.checkpoint.round,20);assert.equal(run.checkpoint.number,4);
 const lose=()=>{run.countdown=0;run.game.result={winner:'enemy',stats:[]};S.tick(run,{})};
 lose();assert.equal(run.round,20);
 S.launch(run);lose();assert.equal(run.checkpoint.failures,1);
 const progress=T.capture(run,host.w.id,L.length);
 const next=await start('campaign',{startRound:20},{progress});
 run=next.room.run;lose();assert.equal(run.round,15);
 assert.equal(run.checkpoint.number,3);
 const late=await start('campaign',{startRound:50});
 assert.equal(late.room.run.checkpoint.number,9);assert.equal(late.room.run.checkpoint.round,45);
 win(late.room.run);assert.equal(late.room.run.flags,1);assert.equal(late.room.run.intelReports,1);
});
test('transferring authority preserves the campaign owner and blocks guest takeover',async t=>{
 const {start,step}=await setup(t);
 const {room,host,guest}=await start('campaign');
 guest.act('transferHost',{id:guest.w.id});assert.equal(room.host,host.w.id);
 host.act('transferHost',{id:guest.w.id});assert.equal(room.host,host.w.id);
 win(room.run);await step();
 host.act('coHost',{id:guest.w.id,value:true});
 host.act('transferHost',{id:guest.w.id});await step();
 assert.equal(room.host,guest.w.id);assert.equal(room.creatorId,host.w.id);
 assert.ok(host.state.campaignProgress);assert.equal(guest.state.campaignProgress,undefined);
 assert.ok(!guest.state.coHosts.includes(guest.w.id));
 host.act('skip');assert.equal(room.run.phase,'intermission');
 guest.act('skip');assert.equal(room.run.phase,'playing');
});
test('ready controls and role labels are rendered together and reflect opt outs',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const players=[{name:'Rev5',id:'p'},{name:'Guest',id:'q'}];
 const ctx={online:true,me:'p',esc:String,lobbyData:{players,host:'p',coHosts:['q']},players};
 vm.runInNewContext(source.slice(source.indexOf('function playerButton54'),source.indexOf('const roles54='))+
  "this.rows=playerRows(players,{},true);this.off=playerRows(players,{p:true},true)",ctx);
 assert.match(ctx.rows,/<strong>Rev5<\/strong><small>\(Host\)<\/small><\/button>/);
 assert.match(ctx.rows,/\(Co-host\)/);assert.match(ctx.rows,/aria-pressed="true"[^>]*>Readied Up/);
 assert.match(ctx.off,/aria-pressed="false"[^>]*>Ready Up/);
});

test('timer displays 5 through 1, switches to waiting on opt-out and shows pause',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const render="if(r.phase==='intermission'){"+source.slice(source.indexOf('let wait=(r.players'),source.indexOf("$('interNote').textContent=r.notes"));
 const el={setAttribute(){},classList:{toggle(k,v){el.active=v}},style:{setProperty(k,v){el.fill=v}}};
 const r={phase:'intermission',players:[{id:'h',name:'Host'}],ready:{},intelReminder:true};
 const draw=()=>vm.runInNewContext(render,{r,online:true,$:()=>el});
 for(let i=5;i>=1;i--){r.countdown=i;draw();assert.ok(el.active);assert.equal(el.fill,i*20+'%');assert.equal(el.textContent,'All ready · Starting in '+i+'s')}
 r.ready.h=true;draw();assert.equal(el.textContent,'Waiting for Host');assert.ok(!el.active);
 r.ready.h=false;r.onlinePaused=true;r.pausedBy='Host';draw();assert.equal(el.textContent,'Paused by Host');assert.ok(!el.active);
});
test('pause save writes a mission boundary with starting armor without modifying active battle',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const local=S.start(L,[{id:'local'}],{mode:'campaign',startRound:25});
 local.armor.local={value:3,max:4};S.launch(local);
 local.game.tanks.find(t=>t.id==='local').armor=0;
 let saved;
 vm.runInNewContext(source.slice(source.indexOf('function saveExit54'),source.indexOf('function home()'))+'saveExit54()',
  {online:false,local,S,writeSave:s=>{saved=s;return true}});
 const run=S.restore(L,saved);
 assert.equal(run.round,25);assert.equal(run.phase,'intermission');assert.equal(run.game,null);
 S.launch(run);assert.equal(run.game.tanks.find(t=>t.id==='local').armor,3);
 assert.equal(local.phase,'playing');assert.equal(local.game.tanks.find(t=>t.id==='local').armor,0);
});

test('solo pre-boss timer respects unready, checkpoint history and earned inventory',()=>{
 const run=S.start(L,[{id:'local'}],{mode:'campaign',startRound:29,planner36:false});
 assert.equal(run.checkpoint.number,5);assert.equal(run.checkpoint.round,25);
 assert.equal(run.flags,0);assert.equal(run.intelReports,0);
 S.launch(run);win(run);run.intelReminder=run.checkpointReminder=true;
 run.ready.local=true;for(let i=0;i<330;i++)S.tick(run,{});
 assert.equal(run.countdown,5);run.ready.local=false;run.intelReminder=run.checkpointReminder=false;
 for(let i=0;i<300;i++)S.tick(run,{});assert.equal(run.phase,'playing');assert.equal(run.round,30);
 win(run);assert.equal(run.flags,1);assert.equal(run.intelReports,1);
 const restored=S.restore(L,S.snapshot(run));assert.equal(restored.checkpoint.number,5);
 assert.equal(restored.flags,1);assert.equal(restored.intelReports,1);
});
test('repair the old mission picker without awarding unplayed resources',()=>{
 const run=S.start(L,[{id:'local'}],{mode:'campaign',startRound:29});
 delete run.checkpointVersion;run.checkpoint={number:1,round:29,armor:{}};
 Object.assign(run,{round:30,highest:29,flagMilestone:5,flags:5,intelMilestone:2,intelReports:3});
 const r=S.restore(L,S.snapshot(run));
 assert.equal(r.flags,0);assert.equal(r.intelReports,0);assert.equal(r.checkpoint.number,5);
 assert.equal(r.checkpoint.round,25);assert.equal(r.checkpoint.previous.round,20);
});

test('team lobby enforces the middle, capacity and captain order, preserving personal profiles',async t=>{
 const {client,step}=await setup(t);
 const a=await client({type:'create',cfg:{mode:'team',maxPlayers:8},profile:{name:'Red',color:'#994444'}});
 const join=name=>client({type:'join',code:a.w.code,profile:{name,color:'#116611'}});
 const b=await join('Green'),c=await join('Guest');
 await step();assert.ok(a.lobby.players.every(p=>!p.team));
 for(const p of [a,b,c])p.act('ready',{value:false});
 a.act('start');assert.match(a.errors.pop(),/team/);
 const side=(p,side)=>p.act('side57',{side});
 side(b,'red');side(a,'red');side(c,'red');assert.match(c.errors.pop(),/full/);
 const get=p=>a.lobby.players.find(q=>q.id===p.w.id);
 assert.equal(get(a).teamName,'Team Green');assert.equal(get(a).color,'#116611');
 side(b,null);assert.equal(get(a).captain,true);assert.equal(get(a).color,'#994444');
 side(c,'blue');side(b,'blue');a.act('start');await step();
 assert.equal(a.state.phase,'playing');assert.equal(a.state.view.floorCount,2);
});
test('all campaign tiers preserve valid geometry, enemy targets, spawn clearances and bosses',()=>{
 for(const map of L)for(let tier=0;tier<4;tier++){
  const a=E.campaignMap(map,1+tier*2,map.mission),b=E.campaignMap(map,2+tier*2,map.mission);
  assert.deepEqual(a,b);assert.ok(E.validate(a),map.name);
  assert.equal(a.width,Math.round(map.width*(1+tier*.1)));
  assert.equal(a.enemies.length,Math.round(map.enemies.length*(1+tier*.25)),map.name);
  assert.equal(a.enemies.filter(p=>E.BOSSES[p.type]).length,map.enemies.filter(p=>E.BOSSES[p.type]).length);
  for(const e of a.enemies.slice(map.enemies.length))assert.ok(a.playerSpawnSlots.every(p=>p.floor||Math.hypot(p.x-e.x,p.y-e.y)>=5));
 }
});
test('two-floor arenas have clear landings and FFA spectating works across floors',()=>{
 for(const mode of ['team','ffa'])for(const n of [2,8,9,16]){
  const g=E.create(E.arena(),Array.from({length:n},(_,i)=>({id:'p'+i})),{mode,maxPlayers:16,range:1});
  assert.equal(g.floorCount,2);const total=n+(mode==='team'?n%2:0);assert.equal(g.tanks.length,total);
  assert.equal(new Set(g.tanks.map(p=>p.x+','+p.y)).size,total);
  for(const r of g.ramps)assert.ok(E.free(g,r.tx,r.ty));
  if(mode==='team')continue;
  const [a,b]=g.tanks;b.x+=g.floorStride;
  assert.ok(!E.view(g,a.id).tanks.some(t=>t.id===b.id));
  a.state='destroyed';const view=E.view(g,a.id);
  assert.equal(view.cfg.visibility,'full');
  assert.equal([...view.tanks,...view.ghosts].filter(p=>p.state!=='destroyed').length,n-1);
  assert.notEqual(E.view(g,b.id).cfg.visibility,'full');
 }
});

test('mission reminders hold the clock until a choice, without charging on dismissal',()=>{
 const run=S.start(L,[{id:'local'}],{mode:'campaign'});
 for(let i=1;i<=6;i++){
  S.launch(run);win(run);
  assert.equal(run.checkpointReminder,i===6);
 }
 assert.equal(run.flags,1);
 for(let i=0;i<360;i++)S.tick(run,{});
 assert.equal(run.phase,'intermission');assert.equal(run.countdown,5);
 assert.ok(S.setCheckpoint(run));assert.equal(run.flags,0);assert.equal(run.checkpointReminder,false);
 run.round=10;run.intelReports=1;S.prepare37(run);
 assert.equal(run.intelReminder,true);
 for(let i=0;i<340;i++)S.tick(run,{});
 assert.equal(run.phase,'intermission');
 assert.ok(S.confirmIntermission(run));assert.equal(run.intelReports,1);
});
test('a campaign adjusts to a departing player at the next launch',async t=>{
 const {start,client,step}=await setup(t);
 const {room,host}=await start('campaign',{startRound:1});
 win(room.run);
 const extra=await client({type:'join',code:host.w.code});await step();
 host.act('skip');assert.equal(room.run.game.floorWidth,Math.round(L[1].width*1.1));
 extra.emit('message',Buffer.from(JSON.stringify({type:'leave'})),false);
 assert.equal(room.run.game.floorWidth,Math.round(L[1].width*1.1));
 win(room.run);await step();host.act('skip');
 assert.equal(room.run.game.floorWidth,L[2].width);assert.equal(room.run.players.length,2);
});

test('online host cannot skip locked missions and can select a previously reached mission',async t=>{
 const {client}=await setup(t);
 const locked=await client({type:'create',cfg:{mode:'campaign',startRound:7}});
 assert.equal(locked.w,undefined);assert.match(locked.errors[0],/mission locked/i);
 const allowed=await client({type:'create',cfg:{mode:'campaign',startRound:7},campaignHighest66:6});
 assert.ok(allowed.w);assert.equal(allowed.lobby.cfg.startRound,7);
 const past=await client({type:'create',cfg:{mode:'campaign',startRound:2},campaignHighest66:6});
 assert.ok(past.w);
});
