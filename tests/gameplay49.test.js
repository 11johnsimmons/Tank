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
 const g=arena(8),plate=g.obs.filter(o=>o.type==='pressure_plate').sort((a,b)=>b.x-a.x)[0];
 Object.assign(g.tanks[0],{x:plate.x+.5,y:plate.y+.5});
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
 await advance();assert.equal(g.mines.length,1);assert.equal(b.state.view.ownMines,1);
 h.action({type:'pause'});h.flush();const frozen=g.t;
 for(let j=0;j<20;j++)await advance();
 assert.equal(g.t,frozen);assert.ok(h.state.onlinePaused&&b.state.onlinePaused);
 h.action({type:'resume'});h.flush();for(let j=0;j<100;j++)await advance();
 assert.equal(g.t,frozen);
 const seen=new Set(),secondMine=g.mines[0];
 for(let j=0;j<155;j++){
  await advance();
  for(const c of [h,b]){
   assert.equal(gate(c.state.view).open,gate(g).open);
   assert.equal(JSON.stringify(c.state.view.mines.map(m=>m.id)),JSON.stringify(E.view(g,c.state.view.own).mines.map(m=>m.id)));
   if(c.state.view.fx.some(f=>f.kind==='bombBlast'&&f.x===secondMine.x&&f.y===secondMine.y))seen.add(c);
  }
 }
 assert.equal(g.mines.length,0);assert.equal(seen.size,2);
});

test('input loss while board updates still arrive triggers recovery',()=>{
 let now=0;const c=connection(()=>now),ws=c.socket;
 ws.receive({type:'welcome',code:'ABCDEF',token:'test'});
 for(let i=1;i<=12;i++){
  now=i*200;
  ws.receive({type:'state',seq:i,state:{phase:'playing',ackInput:0,view:{t:i}}});
  c.send(JSON.stringify({type:'input',input:{x:1}}));c.checkLink();
 }
 assert.ok(ws.sent.some(m=>m.type==='resync'));
 assert.equal(ws.readyState,3);assert.equal(c.retry,1);
});

test('two to three players across intermission, co-host authorization and repeated round input',async t=>{
 let now=100000;
 const clock=()=>now,hub=createHub(memoryBus(clock),{clock,manual:true});
 await hub.start();t.after(()=>hub.close());
 function client(){
  const c=connection(clock),s=new EventEmitter();
  s.readyState=1;s.bufferedAmount=0;s.close=()=>s.emit('close');
  s.send=raw=>{const m=JSON.parse(raw);if(m.type==='welcome')c.welcome=m;c.socket.receive(m)};
  hub.attach(s);
  c.sendGame=m=>{c.send(JSON.stringify(m));for(const packet of c.socket.sent.splice(0))s.emit('message',Buffer.from(JSON.stringify(packet)),false)};
  return c;
 }
 const h=client(),b=client(),c=client();
 h.sendGame({type:'create',cfg:{mode:'campaign',maxPlayers:4}});await drain();
 const code=h.welcome.code,r=hub.rooms.get(code).r;
 b.sendGame({type:'join',code,profile:{name:'B'}});await drain();
 const role=(p,value)=>({type:'coHost',id:p.welcome.id,value});
 h.sendGame(role(b,true));assert.ok(r.members[1].coHost);
 for(const p of [h,b])p.sendGame({type:'ready',value:false});
 h.sendGame({type:'start'});b.sendGame({type:'pause'});
 assert.equal(r.paused,true);assert.equal(h.state.pausedBy,'B');
 b.sendGame({type:'resume'});assert.equal(r.paused,false);
 h.sendGame(role(b,false));assert.ok(r.members[1].coHost);
 const step=async()=>{now+=50;hub.step();await drain()};
 for(let j=0;j<10;j++){
  r.run.game.result={winner:r.run.game.tanks[0].team,stats:r.run.game.tanks.map(({id,name,team,state,stats})=>({id,name,team,state,stats}))};r.run.countdown=0;
  S.tick(r.run,{});assert.equal(r.run.phase,'intermission');
  if(j===0){
   c.sendGame({type:'join',code});await drain();
   assert.equal(c.state.players.filter(p=>!p.ai).length,3);
   b.sendGame({type:'skip'});assert.equal(r.run.phase,'intermission');
   b.sendGame(role(c,true));assert.ok(!r.members[2].coHost);
   h.sendGame(role(b,false));h.sendGame(role(c,true));
   b.sendGame({type:'pause'});assert.equal(r.paused,false);
   c.sendGame({type:'pause'});assert.ok(r.paused);c.sendGame({type:'resume'});
  }
  for(const p of [h,b,c])assert.ok(!r.run.ready[p.welcome.id]);
  if(j%2===0)h.sendGame({type:'skip'});
  else {
   for(const key of ['flag','intel'])h.sendGame({type:'dismiss',key,round:r.run.round,reminder57:true});
   for(let tick=0;tick<299;tick++)S.tick(r.run,{});
   assert.equal(r.run.phase,'intermission');
   S.tick(r.run,{});
  }
  assert.equal(r.run.phase,'playing');
  r.run.countdown=0;
  for(const p of [h,b,c])p.sendGame({type:'input',input:{x:1,aim:.4+j*.01}});
  await step();
  for(const p of [h,b,c]){
   assert.equal(p.state.view.own,p.welcome.id);
   assert.equal(p.state.ackInput,j+1);
   assert.ok(p.state.view.tanks.some(t=>t.id===p.welcome.id&&!t.ai));
  }
 }
});

test('reopen game in a fresh tab, cancel leaving by default, then confirm once',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const db=new Map(),store={get:(k,d)=>db.get(k)??d,set:(k,v)=>db.set(k,v)};
 const button={},dialog={style:{},querySelector:()=>({}),addEventListener(){},showModal(){this.open=true}};
 const env={store,mode:'team',networkAvailable:true,online:true,latest:{host:'p1',phase:'playing'},me:'p1',room:'ABCDEF',
  document:{createElement:tag=>tag==='button'?button:dialog,body:{append(){}}},
  $:()=>({before(){}}),resetInput(){},sessionStorage:{getItem:()=>null},leaveRoom(){env.left++},left:0};
 dialog.setAttribute=()=>{};
 const seats=source.slice(source.indexOf('const resumeKey='),source.indexOf('function connect(action'));
 vm.runInNewContext(seats+"currentKey='private-key';saveSeat('playing');",{...env});
 vm.runInNewContext(seats+source.slice(source.indexOf('const leaveCheck='),source.indexOf('function leaveRoom()'))+
  "this.restored=tokenFor(room);home();",env);
 assert.equal(env.restored,'private-key');assert.equal(env.tokenFor('ZZZZZZ'),'');assert.ok(!source.includes("id='rejoinGame'"));
 assert.equal(dialog.open,true);assert.equal(dialog.returnValue,'stay');
 dialog.onclose();assert.equal(env.left,0);
 dialog.returnValue='leave';dialog.onclose();assert.equal(env.left,1);
});

test('old browser drawing and movement work without native roundRect, at, hasOwn or findLast',()=>{
 const html=fs.readFileSync(require.resolve('../public/index.html'),'utf8');
 const ctx=vm.createContext({window:{CanvasRenderingContext2D:class {moveTo(){} arcTo(){this.edges=(this.edges||0)+1} closePath(){}}}});
 vm.runInContext('delete Array.prototype.at;delete Array.prototype.findLast;delete Object.hasOwn;',ctx);
 vm.runInContext(html.match(/<script id="mobileSupport">([\s\S]+?)<\/script>/)[1],ctx);
 vm.runInContext(fs.readFileSync(require.resolve('../public/js/online-motion'),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{
  const c=new window.CanvasRenderingContext2D();c.roundRect(0,0,4,3,.1);
  const p=new window.TankMotion.Predictor(),auth={id:'a',state:'active',x:0,y:0};
  for(let j=0;j<5;j++)p.read({...auth,x:j*.05},{round:1,t:j*.02},{x:1,y:0},j*20,50,()=>true,true,j,j);
  return c.edges===4&&Object.hasOwn(c,'edges')&&[1,2].at(-1)===2&&p.pose.x>0;
 })()`,ctx);
 assert.equal(result,true);
});

test('multi-touch movement and aim recover after interruptions at phone and tablet sizes',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const stick=source.slice(source.indexOf('function stick('),source.indexOf("for(let [id,k] of [['fireBtn'"));
 for(const [w,h] of [[568,320],[667,375],[844,390],[915,412],[1024,768],[1366,1024],[390,844]]){
  const size=Math.max(58,Math.min(h*.17,76));
  function control(left){
   return {firstElementChild:{style:{}},getBoundingClientRect(){return {left,top:h-size,width:size,height:size}},
    setPointerCapture(id){this.id=id},hasPointerCapture(id){return id===this.id},releasePointerCapture(){this.id=null}};
  }
  const moveStick=control(0),aimStick=control(w-size);
  const env={resetSticks:[],$:id=>({moveStick,aimStick})[id]};vm.runInNewContext(stick,env);
  const event=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY,preventDefault(){}});
  moveStick.onpointerdown(event(1,size,h-size/2));aimStick.onpointerdown(event(2,w-size/2,h-size));
  assert.equal(env.mv.x,1);assert.ok(Math.abs(env.pointerAim+Math.PI/2)<1e-10);
  moveStick.onpointercancel({pointerId:1});assert.equal(env.mv.x,0);assert.equal(env.aimHeld,true);
  aimStick.resetStick();assert.equal(env.aimHeld,false);
  moveStick.onpointerdown(event(3,0,h-size/2));assert.equal(env.mv.x,-1);
  moveStick.releasePointerCapture();moveStick.onpointerdown(event(4,size,h-size/2));assert.equal(env.mv.x,1);
 }
});

test('lost first board after reconnect recovers even with heartbeats',()=>{
 let now=0;const c=connection(()=>now);
 c.socket.receive({type:'welcome',code:'ABCDEF',token:'test'});
 c.socket.receive({type:'state',seq:1,state:{phase:'playing',ackInput:0}});
 c.socket.onclose();c.open();const ws=c.socket;ws.onopen();
 now=800;ws.receive({type:'heartbeat47'});c.checkLink();
 assert.equal(ws.sent.at(-1).type,'resync');
 now=3200;ws.receive({type:'heartbeat47'});c.checkLink();
 assert.equal(ws.readyState,3);
});

test('saturated mobile uplink reconnects even when every input is blocked before sequencing',()=>{
 let now=0;const c=connection(()=>now),ws=c.socket;
 ws.receive({type:'welcome',code:'ABCDEF',token:'test'});ws.bufferedAmount=150000;
 for(let seq=1;seq<=11;seq++){
  now=seq*250;
  ws.receive({type:'state',seq,state:{phase:'playing',ackInput:0}});
  c.send(JSON.stringify({type:'input',input:{x:1}}));c.checkLink();
 }
 assert.equal(c.inputSeq,0);assert.equal(ws.readyState,3);assert.equal(c.retry,1);
});

test('ready countdown resets on unready, host cannot bypass, then five seconds of pre-round aim',()=>{
 const run=S.start(levels,[{id:'a'},{id:'b'}],{mode:'campaign',planner36:false});
 run.ready={a:false,b:true};const tick=n=>{for(let i=0;i<n;i++)S.tick(run,{a:{aim:1.2}})};
 tick(360);assert.equal(run.countdown,5);assert.equal(S.confirmIntermission(run),false);
 run.ready.b=false;tick(180);run.ready.a=true;tick(1);assert.equal(run.countdown,5);
 run.ready.a=false;assert.equal(S.confirmIntermission(run),true);
 tick(299);assert.equal(run.phase,'intermission');tick(1);assert.equal(run.phase,'playing');
 assert.equal(run.countdown,5);tick(300);assert.equal(run.countdown,0);
 assert.equal(run.game.t,0);assert.equal(run.game.tanks.find(t=>t.id==='a').aim,1.2);
 tick(1);assert.ok(run.game.t>0);assert.equal(run.game.cfg.repair,5);
});
test('render resolution adapts gradually and steady updates use a shorter buffer',()=>{
 const b=new Motion.FrameBudget(),m=new Motion.Buffer();
 for(let i=0;i<90;i++)b.sample(1/30,true);
 assert.equal(b.fps,30);assert.equal(b.scale,.75);
 for(let i=0;i<480;i++)b.sample(1/60,true);
 assert.equal(b.scale,1);
 for(let i=0;i<15;i++)m.push({round:1,t:i*.05,tanks:[],shots:[]},i*50);
 assert.equal(m.delay,.055);m.push({round:1,t:.75,tanks:[],shots:[]},820);
 assert.equal(m.delay,.075);
});

test('duplicate simulation times refresh state without resetting the motion buffer',()=>{
 const b=new Motion.Buffer(),v={round:1,t:1,tanks:[],shots:[]};
 b.push(v,0);b.push({...v,t:1.05},50);b.read(61);
 const at=b.presentT;
 b.push({...v,t:1.05,mines:[]},75);
 assert.equal(b.history.length,2);assert.equal(b.at,50);assert.equal(b.presentT,at);
 assert.deepEqual(b.read(80).mines,[]);
});

test('fresh network packets cannot mask a frozen simulation or a lost rejoin welcome',()=>{
 let now=0;const c=connection(()=>now),ws=c.socket;
 for(let seq=1;seq<=12;seq++){
  now+=200;ws.receive({type:'state',seq,state:{phase:'playing',ackInput:seq,view:{t:2}}});
  c.checkLink();if(ws.readyState===3)break;
 }
 assert.ok(ws.sent.some(x=>x.type==='resync'));assert.equal(ws.readyState,3);
 const d=connection(()=>now);d.socket.receive({type:'welcome',code:'ABCDEF',token:'seat'});
 d.open();const next=d.socket;next.onopen();assert.ok(next.sent[0].resumeOnly);
 now+=4200;next.receive({type:'pong47',at:now-10});d.checkLink();assert.equal(next.readyState,3);
});
test('all new badge choices draw, and plates follow total hits including the base hit',()=>{
 const read=p=>fs.readFileSync(require.resolve('../public/'+p),'utf8');
 const source=read('js/game.js'),html=read('index.html');
 const visuals=vm.runInNewContext(source.slice(source.indexOf('function armorVisual55'),source.indexOf('function tankPaint'))+'armorVisual55');
 for(let i=0;i<5;i++){const a=visuals({type:'player',armor:i});assert.equal(a.plates.length,[0,1,2,2,2][i]);assert.equal(a.turret,i>=3);assert.equal(a.dark,i===4);assert.ok(a.plates.every(p=>p[2]<.115&&p[3]<.44))}
 const env={window:{},Path2D:class {}};vm.runInNewContext(read('js/badges55.js'),env);
 const ids=["steamBull","hallows","dollar","yak","highland","lizard","puppy","watch","cross","trex","tigerFace","england","usa","drop","waves","storm","jadeWyrm","kame","thumb","sleigh","devil","pirate","axe","wingFoot","knives","thorns","charging","horse","rearHorse","piranha","fist","trophy","gold","note"];
 for(const emblem of ids){
  assert.ok(html.includes('value="'+emblem+'"'));let calls=0;
  const ctx=new Proxy({},{get:()=>()=>{calls++}});
  assert.ok(env.window.TankBadges55(ctx,{emblem}));assert.ok(calls>3);
 }
 assert.match(html,/value="stripe" selected/);
});

test('delayed browser wake probes first, drains queued state and preserves the seat',()=>{
 let now=0;const c=connection(()=>now),ws=c.socket;
 const deliver=seq=>ws.receive({type:'state',seq,state:{phase:'playing',ackInput:0,view:{t:seq}}});
 deliver(1);now=2300;c.checkLink();assert.equal(ws.readyState,1);
 assert.ok(ws.sent.some(m=>m.type==='resync'));
 now+=20;deliver(2);c.send(JSON.stringify({type:'input',input:{x:1}}));
 now+=240;c.checkLink();assert.equal(ws.readyState,1);assert.equal(c.stalled,false);
 now+=2300;c.checkLink();now+=510;c.checkLink();assert.equal(ws.readyState,3);
 assert.equal(c.diagnostics.lastDrop,'missing updates');
});

test('bursty 20Hz delivery smooths without hiding a stopped stream and returns to low delay',()=>{
 const b=new Motion.Buffer();let n=0,at=0,previous=-1,stops=0;
 const push=ms=>b.push({round:1,t:n++*.05,tanks:[],shots:[]},ms);
 for(let ms=0;ms<12000;ms+=1000/60){
  while(at<=ms){push(at);at=Math.ceil(n/3)*150}
  const time=b.read(ms).t;
  assert.ok(time>=previous&&time<=b.to.t);
  if(ms>1000&&time===previous)stops++;
  previous=time;
 }
 assert.equal(stops,0);assert.equal(b.read(14000).t,b.to.t);
 for(let i=0;i<14;i++)push(14100+i*50);
 assert.equal(b.delay,.055);
});
test('obsolete input samples are dropped on a backed up connection and current controls resume',()=>{
 let now=0;const c=connection(()=>now),ws=c.socket;
 ws.bufferedAmount=5000;
 for(let i=0;i<12;i++){now+=50;c.send(JSON.stringify({type:'input',input:{x:1}}))}
 assert.equal(c.inputSeq,0);ws.bufferedAmount=0;
 c.send(JSON.stringify({type:'input',input:{x:-1}}));
 assert.equal(c.inputSeq,1);assert.equal(ws.sent.at(-1).input.x,-1);
});

test('live player armor steps down from five hits with a clear emblem and no track plates',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const g=arena(),tank=g.tanks[0];tank.armor=4;
 Object.assign(tank,{emblem:'star',pattern:'stripe',color:'#de3100',secondary:'#efffaf'});
 const events=[],ctx=new Proxy({},{get(obj,key){return obj[key]??((...args)=>events.push([key,...args]))}});
 const paint=vm.runInNewContext(source.slice(source.indexOf('function armorVisual55'),source.indexOf('function terrain('))+'tankPaint',{
  E,TAU:2*Math.PI,enemyEmblems40:{},paintPattern:(_,t)=>events.push(['pattern',t.pattern]),
  drawEmblem:(_,t)=>events.push(['badge',t.emblem])
 });
 for(let hp=5;hp>=1;hp--){
  events.length=0;paint(ctx,tank,1,false);
  const plates=events.filter(a=>a[0]==='translate').slice(1);
  assert.equal(plates.length,Math.min(2,hp-1));
  if(hp>=2)assert.ok(plates[0][1]>0);
  if(hp>=3)assert.ok(plates[1][1]<0);
  assert.ok(plates.every(a=>a[2]===0&&Math.abs(a[1])-.083/2-.008>.226+.062/2));
  const ring=events.findIndex(a=>a[0]==='arc'&&a[3]===.226);
  assert.equal(ring>=0,hp>=4);
  assert.ok(events.findIndex(a=>a[0]==='badge'&&a[1]==='star')>ring);
  assert.ok(events.some(a=>a[0]==='pattern'&&a[1]==='stripe'));
  assert.equal(tank.color,'#de3100');assert.equal(tank.armor,hp-1);
  if(hp>1)E.hit(g,tank,{team:'enemy',owner:'e0'});
 }
});

test('repeated large round openings preserve aim and stagger initial AI decisions',()=>{
 const players=Array.from({length:8},(_,i)=>({id:'p'+i}));
 const run=S.start(levels,players,{mode:'campaign',planner36:false});
 for(const round of [89,90]){
  run.round=round;S.launch(run);
  const g=run.game,bots=g.tanks.filter(t=>t.ai);
  const positions=()=>g.tanks.map(t=>[t.x,t.y]);
  const initial=positions();
  for(let i=0;i<300;i++)S.tick(run,{p0:{aim:1.23,x:1,fire:true}});
  assert.equal(run.countdown,0);assert.equal(g.t,0);
  assert.equal(g.tanks.find(t=>t.id==='p0').aim,1.23);
  assert.deepEqual(positions(),initial);assert.equal(g.shots.length,0);
  assert.ok(bots.length>1);
  const pending=new Set(bots);
  for(let i=0;i<6;i++){
   S.tick(run,{});
   const decided=[...pending].filter(t=>t.think>6*E.DT);
   assert.ok(decided.length<=Math.ceil(bots.length/6));
   for(const t of decided)pending.delete(t);
  }
  assert.equal(pending.size,0);
 }
});

test('Team Battle guest can choose a side and return to middle even after everyone chose',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const sent=[],box={dataset:{}},timer={textContent:'Starting in 4s'};
 const env={me:'guest',mode:'team',online:true,esc:String,send:m=>sent.push(m),$:id=>id==='prep57'?box:timer};
 const picker=source.slice(source.indexOf('function sides61'),source.indexOf('function playerRows'));
 const prep=source.slice(source.indexOf('function prep57'),source.indexOf('\n}',source.indexOf('function prep57'))+2);
 vm.runInNewContext(picker+'\n'+prep,env);
 const host={id:'host',team:'blue'},guest={id:'guest',team:null};
 const r={players:[host,guest],phase:'intermission',host:'host'};
 const html=env.teamPicker61(r);
 assert.match(html,/Left · Full/);
 assert.match(html,/Join right →/);
 const click=side=>({target:{closest:()=>({dataset:{side57:side}})}});
 env.chooseSide61(click('red'));
 assert.deepEqual(json(sent.pop()),{type:'side57',side:'red'});
 guest.team='red';
 env.prep57(r);
 assert.equal(box.hidden,false);
 assert.match(box.innerHTML,/Move to middle/);
 assert.equal(timer.textContent,'Starting in 4s');
 box.onclick(click(''));
 assert.deepEqual(json(sent.pop()),{type:'side57',side:null});
});
