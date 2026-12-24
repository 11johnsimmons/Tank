'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const R=require('../lib/rooms'),E=require('../lib/engine'),C=require('../lib/validate'),{createHub}=require('../lib/realtime'),{memoryBus}=require('../lib/realtime-bus');
const drain=()=>new Promise(r=>setImmediate(r));
async function setup(t){
 let now=100000;const clock=()=>now,bus=memoryBus(clock),a=createHub(bus,{clock,manual:true}),b=createHub(bus,{clock,manual:true});await a.start();await b.start();t.after(async()=>{await a.close();await b.close()});
 async function client(hub,msg){
  let i=0;const s=new EventEmitter();Object.assign(s,{readyState:1,bufferedAmount:0,packets:[],close(){this.readyState=3;this.emit('close')},send(raw){const p=JSON.parse(raw);this.packets.push(p);if(p.type==='welcome')this.w=p;if(p.type==='lobby')this.lobby=p;if(p.type==='joinPending64')this.pending=p;}});
  s.raw=p=>s.emit('message',Buffer.from(JSON.stringify(p)),false);s.act=(type,fields={})=>s.raw({type:'action',id:++i,message:{type,...fields}});hub.attach(s);s.raw(msg);await drain();return s;
 }
 async function step(ms=1600){now+=ms;a.step();b.step();await drain();}
 return {a,b,bus,client,step};
}
test('locked rooms reject fresh joins, allow saved-seat reconnect; code rooms are not public',async t=>{
 const {a,b,client,step,bus}=await setup(t),host=await client(a,{type:'create',joinPolicy64:'locked',cfg:{mode:'ffa'},profile:{name:'Host'}});assert.equal(host.lobby.joinPolicy64,'locked');
 const code=host.w.code,g=await client(b,{type:'join',code});assert.equal(g.w,undefined);assert.match(g.packets.at(-1).message,/locked/i);
 const saved=await client(b,{type:'join',code,token:host.w.token,resumeOnly:true});assert.equal(saved.w.id,host.w.id);
 saved.act('policy64',{policy:'code'});await step();assert.deepEqual(await bus.listLobbies(),[]);
 const next=await client(a,{type:'join',code});assert.ok(next.w);assert.equal(next.lobby.joinPolicy64,'code');
});
test('public directory works across workers; closing access removes discovery and rejects stale public joins',async t=>{
 const {a,b,client,step}=await setup(t),host=await client(a,{type:'create',joinPolicy64:'open',cfg:{mode:'team'},profile:{name:'Open Host'}});await step();
 const browse=await client(b,{type:'browse64'});assert.equal(browse.packets.find(p=>p.type==='publicLobbies64').rooms[0].name,'Open Host');
 const guest=await client(b,{type:'join',code:host.w.code,publicJoin64:true});assert.ok(guest.w);
 guest.act('policy64',{policy:'locked'});await drain();assert.match(guest.packets.find(p=>p.type==='error').message,/host/i);
 host.act('policy64',{policy:'code'});await step();
 const browse2=await client(b,{type:'browse64'});assert.deepEqual(browse2.packets.find(p=>p.type==='publicLobbies64').rooms,[]);
 const stale=await client(b,{type:'join',code:host.w.code,publicJoin64:true});assert.match(stale.packets.at(-1).message,/no longer open/i);
});
test('approval creates no seat until host acceptance and never exposes secret to other lobby members',async t=>{
 const {a,b,client,step}=await setup(t),host=await client(a,{type:'create',joinPolicy64:'approval',cfg:{mode:'team'},profile:{name:'Host'}});const code=host.w.code;
 const guest=await client(b,{type:'join',code,profile:{name:'Guest'}});assert.ok(guest.pending);assert.equal(guest.w,undefined);await step();
 const request=host.lobby.joinRequests64[0];assert.equal(request.name,'Guest');assert.ok(!JSON.stringify(host.lobby).includes(guest.pending.requestToken64));assert.equal(host.lobby.players.filter(p=>!p.ai).length,1);
 host.act('approval64',{id:request.id,accept:true});await drain();
 guest.raw({type:'join',code,profile:{name:'Guest'},requestToken64:guest.pending.requestToken64});await drain();assert.ok(guest.w);
 const denied=await client(b,{type:'join',code,profile:{name:'Denied'}});await step();host.act('approval64',{id:host.lobby.joinRequests64[0].id,accept:false});await drain();
 denied.raw({type:'join',code,requestToken64:denied.pending.requestToken64});await drain();assert.match(denied.packets.at(-1).message,/declined/i);assert.equal(denied.w,undefined);
});
test('host settings synchronize and cannot change mode or reduce capacity below occupied seats',async t=>{
 const {a,b,client,step}=await setup(t),host=await client(a,{type:'create',cfg:{mode:'team',maxPlayers:8}}),guest=await client(b,{type:'join',code:host.w.code});
 guest.act('settings64',{cfg:{difficulty:'expert'}});await drain();assert.match(guest.packets.find(p=>p.type==='error').message,/host/i);
 host.act('settings64',{cfg:{mode:'campaign',difficulty:'hard',battlefield:'random',teamMode:'tdm',maxPlayers:16,radarInterval:20}});await step();assert.equal(guest.lobby.cfg.mode,'team');assert.equal(guest.lobby.cfg.difficulty,'hard');assert.equal(guest.lobby.cfg.battlefield,'random');assert.equal(guest.lobby.cfg.maxPlayers,16);
 host.act('side57',{side:'blue'});guest.act('side57',{side:'red'});await drain();host.act('bot63',{op:'add',side:'blue'});await drain();host.act('settings64',{cfg:{maxPlayers:2}});await drain();assert.match(host.packets.filter(p=>p.type==='error').at(-1).message,/occupied/);
 host.act('ready',{value:false});guest.act('ready',{value:false});await drain();host.act('start');await drain();const r=a.rooms.get(host.w.code).r;assert.equal(r.cfg.battlefield,'random');assert.ok(['junction','citadel','harbor'].includes(r.run.game.cfg.battlefield));assert.equal(r.run.game.tanks.length,3);
});
test('random battlefield selects only supported arenas and never mutates requested setting',()=>{
 const cfg=C.cleanConfig({mode:'team',teamMode:'tdm',battlefield:'random'}),p=[{id:'a',team:'blue'},{id:'b',team:'red'}];
 for(let i=0;i<10;i++){const g=E.create(E.arena(),p,cfg,1);assert.ok(['junction','citadel','harbor'].includes(g.cfg.battlefield));}assert.equal(cfg.battlefield,'random');
});
