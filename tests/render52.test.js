'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {WebSocket}=require('ws'),{once}=require('node:events');
const {createBackend}=require('../runtime/render'),endpoint=require('../lib/endpoint'),wire=require('../lib/wire');
test('only configured secure game endpoints can replace same-origin routing',async()=>{
 assert.equal(endpoint(''),'');
 assert.equal(endpoint('wss://example.org/api/ws'),'wss://example.org/api/ws');
 for(const url of ['ws://example.org/api/ws','wss://user:secret@example.org/api/ws','wss://example.org/api/ws?token=x'])assert.throws(()=>endpoint(url));
 await assert.rejects(createBackend({}),/Redis/);
});
test('a cold start can exceed five seconds and a returned lobby does not wait for a board',()=>{
 let now=0,timeout;
 class Socket{static OPEN=1;readyState=1;bufferedAmount=0;constructor(url){this.url=url}send(){}close(){this.closed=true}}
 const ctx={window:{TANK_WS_URL:'wss://example.org/api/ws'},WebSocket:Socket,performance:{now:()=>now},setTimeout(fn,delay){timeout=delay},clearTimeout(){},setInterval(){},clearInterval(){}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../public/connection.js'),'utf8'),ctx);
 const c=new ctx.window.TankConnection();
 assert.equal(c.socket.url,ctx.window.TANK_WS_URL);assert.equal(timeout,90000);
 now=60000;c.socket.onopen();c.send(JSON.stringify({type:'join',resumeOnly:true}));
 c.socket.onmessage({data:JSON.stringify({type:'welcome',inMatch:false})});
 now+=4000;c.checkLink();assert.equal(c.readyState,1);assert.equal(c.awaitingBoard,false);
});
test('shared terrain isolates floors, different baselines and private views',()=>{
 const make=(index,x,floor,terrain)=>wire.snapshot({view:{own:index,floor,obs:[{id:1,x}],tanks:[{id:index,x}]}},terrain);
 const a=new Map(),b=new Map(),cache=new Map();
 const p=make(1,5,0,a),q=make(2,5,0,a),u=make(1,6,0,b),v=make(2,6,0,b),w=make(3,7,1,b);
 assert.equal(u.view.obs,v.view.obs);assert.notEqual(v.view.obs,w.view.obs);
 for(const [prev,next] of [[p,u],[q,v],[make(2,6,0,new Map()),v]])assert.deepEqual(wire.apply(prev,wire.patch(prev,next,cache)),next);
});
test('real backend sockets support three players, host recovery, inputs and full pause',async t=>{
 const {server,stop}=await createBackend({TANK_TEST_MEMORY:'1'});
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(stop);
 const addr='127.0.0.1:'+server.address().port;
 assert.equal((await (await fetch('http://'+addr+'/healthz')).json()).persistent,false);
 async function client(join){
  const ws=new WebSocket('ws://'+addr+'/api/ws'),messages=[];
  ws.on('message',raw=>messages.push(JSON.parse(raw)));
  const send=m=>ws.send(JSON.stringify(m));
  async function wait(fn){
   for(let i=0;i<300;i++){
    const packet=messages.find(fn);if(packet)return packet;
    await new Promise(r=>setTimeout(r,10));
   }
   throw Error('Timed out: '+messages.slice(-4).map(m=>m.type+' '+(m.message||'')));
  }
  await once(ws,'open');send({...join,wire:48});
  const welcome=await wait(m=>m.type==='welcome');
  return {ws,send,wait,welcome,action:(id,type)=>send({type:'action',id,message:{type,value:false}})};
 }
 const h=await client({type:'create',cfg:{mode:'campaign'}});
 const {code,token,id}=h.welcome,join={type:'join',code};
 const a=await client(join),b=await client(join);
 for(const p of [h,a,b]){p.action(1,'ready');await p.wait(m=>m.type==='ack')}
 h.action(2,'start');
 for(const p of [h,a,b]){
  await p.wait(m=>m.type==='state');p.send({type:'input',input:{aim:1},seq:1});
  await p.wait(m=>m.patch?.ackInput===1||m.state?.ackInput===1);
 }
 h.ws.terminate();const host=await client({...join,token,resumeOnly:true});
 assert.equal(host.welcome.id,id);host.action(1,'pause');
 for(const p of [host,a,b])await p.wait(m=>m.state?.onlinePaused);
 host.action(2,'resume');await b.wait(m=>m.state?.onlineResuming);
});
test('frame cache preserves each observer across teams, smoke and individual sight',()=>{
 const E=require('../lib/engine'),S=require('../lib/session'),maps=require('../lib/campaign.json');
 for(const mode of ['campaign','team','ffa'])for(const visibility of ['shared','individual','full']){
  const players=Array.from({length:8},(_,i)=>({id:'p'+i}));
  const run=S.start(maps,players,{...E.defaults,mode,visibility,maxPlayers:8});S.launch(run);
  const g=run.game,first=g.tanks[0];
  g.obs.push({type:'smoke',x:first.x-.5,y:first.y-.5,width:1,height:1});
  const frame={rows:new Map(),sight:new Map()};
  for(const p of players)assert.deepEqual(S.state(run,p.id,frame),S.state(run,p.id));
 }
});
