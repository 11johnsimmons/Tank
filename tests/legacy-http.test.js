const test=require('node:test'),assert=require('node:assert/strict');
const {createService,cleanInput}=require('../runtime/server');
const E=require('../lib/engine');
async function client(base,data){
 const r=await fetch(base+'/api/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});assert.equal(r.status,200);const {connection}=await r.json();
 const abort=new AbortController(),stream=await fetch(base+'/api/events?connection='+connection,{signal:abort.signal});assert.equal(stream.status,200);
 const reader=stream.body.getReader(),decoder=new TextDecoder(),events=[];let buf='';
 const loop=(async()=>{try{while(true){const {done,value}=await reader.read();if(done)break;buf+=decoder.decode(value,{stream:true});let i;while((i=buf.indexOf('\n\n'))>=0){const line=buf.slice(0,i);buf=buf.slice(i+2);if(line.startsWith('data: '))events.push(JSON.parse(line.slice(6)))}}}catch{}})();
 const wait=async(type,pred=()=>true)=>{for(let i=0;i<200;i++){let e=events.find(x=>x.type===type&&pred(x));if(e)return e;await new Promise(r=>setTimeout(r,5))}throw Error('Timed out waiting for '+type)};
 const send=async(message)=>fetch(base+'/api/message',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connection,message})});
 const welcome=await wait('welcome');
 return {connection,events,welcome,wait,send,close:()=>abort.abort(),loop};
}
test('two real HTTP clients create/join, ready, chat, authoritative simulation, reconnect',async()=>{
 const svc=createService({manual:true});await new Promise(r=>svc.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+svc.server.address().port;
 const clients=[];
 try {
   const page=await fetch(base);assert.equal(page.status,200);assert.match(await page.text(),/src="\/js\/game.js"/);assert.match(await (await fetch(base+'/js/game.js')).text(),/new TankConnection\(\)/);
   const a=await client(base,{type:'create',cfg:{mode:'campaign',maxPlayers:4,aiTeammates:1},profile:{name:'Alpha'}});clients.push(a);
   assert.match(a.welcome.code,/^[A-Z2-9]{6}$/);
   const b=await client(base,{type:'join',code:a.welcome.code,profile:{name:'Bravo'}});clients.push(b);
   await a.wait('lobby',m=>m.players.filter(p=>!p.ai).length===2);
   assert.equal((await b.send({type:'start'})).status,400);
   assert.equal((await a.send({type:'start'})).status,400);
   await a.send({type:'ready',value:false});await b.send({type:'ready',value:false});
   await b.send({type:'chat',text:'Ready for battle'});await a.wait('chat',m=>m.text==='Ready for battle');
   assert.equal((await a.send({type:'start'})).status,200);
   const av=(await a.wait('state')).state,bv=(await b.wait('state')).state;
   assert.equal(av.phase,'playing');assert.equal(av.view.own,a.welcome.id);assert.equal(bv.view.own,b.welcome.id);
   const room=svc.rooms.get(a.welcome.code),run=room.run;
   assert.equal(run.game.tanks.filter(t=>t.companion).length,1);
   for(let i=0;i<310;i++)svc.step();
   assert.equal(run.countdown,0);
   const t=run.game.tanks.find(t=>t.id===b.welcome.id),x=t.x,y=t.y;
   assert.equal((await b.send({type:'input',input:{x:0,y:1,aim:0,fire:true}})).status,200);
   for(let i=0;i<30;i++)svc.step();
   assert.ok(Math.hypot(t.x-x,t.y-y)>0.05,'guest movement was applied on server');
   assert.ok(t.stats.shots>0,'guest fired on authoritative server');
   const as=(await a.wait('state',m=>m.state.view?.t>0.2)).state;
   const bs=(await b.wait('state',m=>m.state.view?.t>0.2)).state;
   assert.equal(as.view.t,bs.view.t);
   assert.equal(as.view.own,a.welcome.id);
   assert.equal(bs.view.own,b.welcome.id);
   assert.equal((await b.send({type:'checkpoint'})).status,400);
   b.close();
   const b2=await client(base,{type:'join',code:a.welcome.code,token:b.welcome.token,profile:{name:'Different'}});clients.push(b2);
   assert.equal(b2.welcome.id,b.welcome.id);assert.equal((await b2.wait('state')).state.phase,'playing');
   const third=await fetch(base+'/api/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'join',code:a.welcome.code,profile:{name:'Intruder'}})});assert.equal(third.status,400);
 } finally {clients.forEach(c=>c.close());svc.close();svc.server.closeAllConnections()}
});
test('inputs are constrained and cannot supply positions or armor',()=>{const i=cleanInput({x:800,y:-900,armor:99,fire:true,aim:10000});assert.equal(i.x,1);assert.equal(i.y,-1);assert.equal(i.armor,undefined);assert.ok(Math.abs(i.aim)<=Math.PI)});
test('all enabled match modes initialize and process game ticks',()=>{
 const S=require('../lib/session'),levels=require('../lib/campaign.json');
 for(const mode of ['campaign','classic','team','ffa']){
   const r=S.start(levels,[{id:'p1',name:'Alpha',color:'#123456'},{id:'p2',name:'Bravo',color:'#654321'}],{...E.defaults,mode,planner36:false,maxPlayers:4,aiTeammates:1});
   assert.ok(S.launch(r));assert.equal(r.phase,'playing');assert.ok(r.game.tanks.some(t=>t.id==='p1'));assert.ok(r.game.tanks.some(t=>t.id==='p2'));r.countdown=0;
   for(let n=0;n<10;n++)S.tick(r,{p1:{aim:0},p2:{aim:1}});
   assert.ok(r.game.t>0);assert.equal(S.state(r,'p2').view.own,'p2');
 }
});
test('checkpoint is only awarded after completed mission and bonus is nighttime',()=>{
 const S=require('../lib/session'),levels=require('../lib/campaign.json');
 const r=S.start(levels,[{id:'p1',name:'Alpha'}],{...E.defaults,startRound:5,planner36:false});
 S.launch(r);r.countdown=0;
 assert.equal(S.setCheckpoint(r),false);
 // Complete the mission through the real engine round-result path, without playing an entire battle.
 for(const t of r.game.tanks)if(t.team!=='players')t.state='destroyed';
 for(let n=0;n<300&&r.phase==='playing';n++)S.tick(r,{});
 assert.equal(r.phase,'intermission');assert.equal(r.round,6);assert.equal(r.flags,1);
 // Mission 5 now begins at checkpoint 1. Its completion earns the first flag.
 assert.equal(r.checkpoint.round,1);
 assert.equal(S.setCheckpoint(r),true);assert.equal(r.checkpoint.round,5);
 assert.equal(S.setCheckpoint(r),false);
 const fresh=S.start(levels,[{id:'p1',name:'Alpha'}],{...E.defaults,planner36:false});
 fresh.round=5;S.launch(fresh);fresh.countdown=0;
 for(const t of fresh.game.tanks)if(t.team!=='players')t.state='destroyed';
 for(let n=0;n<300&&fresh.phase==='playing';n++)S.tick(fresh,{});
 assert.equal(S.setCheckpoint(fresh),true);assert.equal(fresh.checkpoint.round,5);
 fresh.round=8;fresh.bonusRound=8;S.launch(fresh);assert.equal(fresh.game.cfg.night,true);
});
