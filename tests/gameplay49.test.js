'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),{EventEmitter}=require('node:events');
const E=require('../lib/engine'),S=require('../lib/session'),Wire=require('../lib/wire');
const Motion=require('../public/js/online-motion'),levels=require('../lib/campaign.json');
const {createHub}=require('../lib/realtime'),{memoryBus}=require('../lib/realtime-bus');
const gate=view=>view.obs.find(o=>o.type==='gate');
const json=x=>JSON.parse(JSON.stringify(x));
const drain=()=>new Promise(r=>setImmediate(r));
function arena(n=1){
 const game=E.create(levels[10],Array.from({length:n},(_,j)=>({id:'p'+j})),E.defaults,11);
 for(const t of game.tanks)t.ai=false; // isolate timing from combat
 return game;
}
test('Open Sesame: either plate latches on contact in the movement tick and releases after eight seconds',()=>{
 for(const x of [7,14]){
  const g=arena(),t=g.tanks[0],pad=g.obs.find(o=>o.type==='pressure_plate'&&o.x===x);
  Object.assign(t,{x:x-.41,y:4.5});
  E.step(g);assert.equal(gate(g).open,false);
  E.step(g,{p0:{x:1}});assert.ok(t.x<x);assert.ok(pad.pressed&&gate(g).open);
  const before=Wire.snapshot({view:E.view(g,t.id)});
  E.step(g);
  const next=Wire.snapshot({view:E.view(g,t.id)}),patch=json(Wire.patch(before,next));
  assert.ok(patch.rows.obs);assert.deepEqual(Wire.apply(before,patch),next);
  assert.equal(E.free(g,12,4.5),true);
  t.y=5.5;E.step(g);assert.equal(pad.pressed,false);
  for(let j=0;j<478;j++)E.step(g);
  assert.ok(gate(g).open);E.step(g);E.step(g);
  assert.equal(gate(g).open,false);assert.equal(E.free(g,12,4.5),false);
 }
});
test('a busy board runs full fuses and chain reactions once while a gate is held',()=>{
 const g=arena(8);Object.assign(g.tanks[0],{x:14.5,y:4.5});
 for(let j=0;j<24;j++)g.mines.push({id:++g.uid,x:3+j%6*.22,y:11.8+Math.floor(j/6)*.22,at:0,end:j?7.5:7,owner:'p0',team:'players'});
 g.mines.push({id:++g.uid,x:22.5,y:5.5,at:0,end:7.5,owner:'p0',team:'players'});
 const effects=new Set();
 for(let j=0;j<460;j++){
  E.step(g);assert.ok(gate(g).open);
  if(j===410)assert.equal(g.mines.length,25);
  if(j===425)assert.equal(g.mines.length,1);
  for(const f of g.fx)if(f.kind==='bombBlast')effects.add(f.id);
 }
 assert.equal(g.mines.length,0);assert.equal(effects.size,25);
});
test('interpolation never revives detonated mines, stale terrain or hidden tanks',()=>{
 const m=new Motion.Buffer(),v={round:11,name:'Open Sesame',observer:'p',t:1,obs:[{open:false}],mines:[{id:7}],tanks:[{id:'q',state:'active',x:1,y:1}],shots:[]};
 m.push(v,0);m.push({...v,t:1.05},50);m.push({...v,t:1.1,obs:[{open:true}],mines:[],tanks:[]},100);
 const frame=m.read(100);assert.equal(frame.obs[0].open,true);assert.deepEqual(frame.mines,[]);assert.deepEqual(frame.tanks,[]);
});
test('shot preview starts on press, stops at a closed gate and yields to a single server missile',()=>{
 const g=arena(),p=g.tanks[0],fire=new Motion.LocalFire();
 Object.assign(p,{aim:Math.PI,x:13.6,y:4.5,cd:0});
 const v=E.view(g,p.id),pose=v.tanks.find(t=>t.id===p.id);
 fire.start(v,pose,100,7.5,.3);
 const at=t=>fire.draw(v,v,t,100,180,E.previewShot);
 assert.equal(at(116).length,1);assert.ok(at(116)[0].x<p.x);
 assert.ok(at(230)[0].x>=13.064);assert.equal(g.shots.length,0);assert.equal(p.stats.shots,0);
 const confirmed={...v,tanks:[{...pose,stats:{shots:1}}],shots:[{id:1,ownShot:true,dx:-7.5,dy:0,x:13.4,y:4.5,age:.03}]};
 const shots=fire.draw(confirmed,confirmed,240,235,180,E.previewShot);
 assert.equal(shots.length,1);assert.equal(shots[0].id,1);
 fire.reset();assert.deepEqual(at(255),[]);
});
test('movement replay uses the full input round trip without pulling back on a new packet',()=>{
 const p=new Motion.Predictor(),base={id:'p',body:0,aim:0,x:1,y:2,state:'active'};
 for(let j=0;j<=60;j++){
  const t=j/60,arrival=Math.floor(j/3)*.05;
  const auth={...base,x:1+3*Math.max(0,arrival-.2)};
  const out=p.read(auth,{round:11,t:arrival},{x:1,y:0},t*1000,200,()=>true,true,1,arrival>=.2?1:0,arrival*1000);
  assert.ok(Math.abs(out.x-(1+3*t))<.02);
 }
});
function connection(clock){
 class WS{
  static OPEN=1;
  constructor(){this.readyState=1;this.bufferedAmount=0;this.sent=[]}
  send(raw){this.sent.push(JSON.parse(raw))}
  close(){this.readyState=3}
  receive(packet){this.onmessage({data:JSON.stringify(packet)})}
 }
 const env={window:{},location:{protocol:'https:',host:'example.invalid'},WebSocket:WS,TankWire:Wire,performance:{now:clock},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../public/connection.js'),'utf8'),env);
 const c=new env.window.TankConnection();c.socket.onopen();return c;
}
test('lost deltas and a silent board request a fresh state even when pongs arrive, but pauses stay frozen',()=>{
 let now=0;const c=connection(()=>now),ws=c.socket;
 const state={phase:'playing',view:{t:1,mines:[{id:1}]}};
 ws.receive({type:'state',state,seq:1});
 now=100;ws.receive({type:'delta',base:2,seq:3,patch:{}});assert.equal(ws.sent.at(-1).type,'resync');
 now=610;ws.receive({type:'pong47',at:510});c.checkLink();assert.equal(c.stalled,true);
 assert.equal(ws.sent.filter(m=>m.type==='resync').length,2);
 ws.receive({type:'state',seq:4,state:{...state,onlinePaused:true,view:{t:2,mines:[]}}});
 assert.equal(c.stalled,false);assert.equal(c.state.view.mines.length,0);
 now=5000;ws.receive({type:'pong47',at:4900});c.checkLink();assert.equal(ws.readyState,1);
 ws.receive({type:'state',state,seq:5});now+=3100;ws.receive({type:'pong47',at:now-100});c.checkLink();assert.equal(ws.readyState,3);
});
test('two connected level 11 players see the same gate, pause, fuse and blast after a dropped delta',async t=>{
 let now=10000;const clock=()=>now,hub=createHub(memoryBus(clock),{clock,manual:true});await hub.start();t.after(()=>hub.close());
 function client(){
  const c=connection(clock),s=new EventEmitter();s.readyState=1;s.bufferedAmount=0;
  s.close=()=>{if(s.readyState===1){s.readyState=3;s.emit('close')}};
  s.send=raw=>{
   const m=JSON.parse(raw);
   if(m.type==='welcome')c.welcome=m;
   if(c.drop&&m.type==='delta'){c.drop=false;return}
   c.socket.receive(m);
  };
  hub.attach(s);c.flush=()=>{for(const m of c.socket.sent.splice(0))s.emit('message',Buffer.from(JSON.stringify(m)),false)};
  c.action=m=>c.send(JSON.stringify(m));return c;
 }
 const h=client(),b=client();
 h.action({type:'create',cfg:{mode:'campaign',maxPlayers:2}});h.flush();await drain();
 b.action({type:'join',code:h.welcome.code});b.flush();await drain();
 const r=hub.rooms.get(h.welcome.code).r;
 for(const c of [h,b]){c.action({type:'ready',value:false});c.flush()}
 h.action({type:'start'});h.flush();
 r.run.round=11;S.launch(r.run);r.run.countdown=0;
 const g=r.run.game;for(const a of g.tanks)a.ai=false;
 Object.assign(g.tanks[0],{x:14.5,y:4.5});Object.assign(g.tanks[1],{x:15.5,y:1.5});
 async function advance(){now+=50;hub.step();for(const c of [h,b])c.flush();await drain()}
 await advance();for(const c of [h,b])assert.ok(gate(c.state.view).open);
 b.drop=true;
 h.action({type:'trigger',kind:'fire',input:{aim:0}});h.action({type:'trigger',kind:'mine',input:{}});
 assert.equal(h.socket.sent.filter(m=>m.type==='action').length,2);h.flush();await advance();
 // The missile hits the simultaneous bomb at the muzzle under normal collision rules.
 assert.equal(g.tanks[0].stats.shots,1);assert.ok(g.fx.some(f=>f.kind==='minePlaced'));
 b.action({type:'trigger',kind:'mine',input:{}});b.flush();
 await advance();assert.equal(b.state.view.mines.length,1);
 h.action({type:'pause'});h.flush();const frozen=g.t;
 for(let j=0;j<20;j++)await advance();
 assert.equal(g.t,frozen);assert.ok(h.state.onlinePaused&&b.state.onlinePaused);
 h.action({type:'resume'});h.flush();for(let j=0;j<60;j++)await advance();
 assert.equal(g.t,frozen);
 const seen=new Set(),secondMine=g.mines[0];
 for(let j=0;j<155;j++){
  await advance();
  for(const c of [h,b]){
   assert.equal(gate(c.state.view).open,gate(g).open);
   assert.equal(c.state.view.mines.length,g.mines.length);
   if(c.state.view.fx.some(f=>f.kind==='bombBlast'&&f.x===secondMine.x&&f.y===secondMine.y))seen.add(c);
  }
 }
 assert.equal(g.mines.length,0);assert.equal(seen.size,2);
});
