'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {service}=require('../lib/rooms'),{createMemoryStore}=require('../lib/store');
const {Buffer:Motion,blend}=require('../public/js/online-motion');
test('host pauses entire authoritative match; guest cannot pause or resume; countdown freezes simulation; host transfers',async()=>{
 let now=10000;const store=createMemoryStore(),a=service(store,{clock:()=>now}),b=service(store,{clock:()=>now});
 const host=await a.connect({type:'create',cfg:{mode:'campaign',maxPlayers:2},profile:{name:'Host'}},'a');
 const code=host.packets[0].code,guest=await b.connect({type:'join',code,profile:{name:'Guest'}},'b');
 let hi=0,gi=0;
 const poll=(isHost,messages=[],input={})=>(isHost?a:b).poll({connection:(isHost?host:guest).connection,actions:messages.map(message=>({id:isHost?++hi:++gi,message})),input});
 const snap=async()=>(await store.get(code)).room;
 const state=r=>r.packets.find(p=>p.type==='state').state;
 now+=180;await Promise.all([poll(true,[{type:'ready',value:false}]),poll(false,[{type:'ready',value:false}])]);
 now+=180;await poll(true,[{type:'start'}]);
 for(let n=0;n<32;n++){now+=180;await Promise.all([poll(true),poll(false)])}
 assert.ok((await snap()).run.game.t>0);
 now+=180;let denied=await poll(false,[{type:'pause'}]);assert.match(denied.packets[0].message,/Only the host/);assert.equal(state(denied).onlinePaused,false);
 now+=180;let paused=await poll(true,[{type:'pause'}]);assert.equal(paused.phase,'paused');assert.equal(state(paused).onlinePaused,true);
 const frozen=JSON.stringify((await snap()).run.game);
 for(let n=0;n<8;n++){now+=600;let replies=await Promise.all([poll(true,[],{fire:true,x:1}),poll(false,[],{fire:true,x:-1,mine:true})]);assert.equal(state(replies[1]).onlinePaused,true);}
 assert.equal(JSON.stringify((await snap()).run.game),frozen);
 now+=180;denied=await poll(false,[{type:'resume'}]);assert.match(denied.packets[0].message,/Only the host/);assert.equal(state(denied).onlinePaused,true);
 now+=180;const resume=await poll(true,[{type:'resume'}],{fire:true});assert.equal(state(resume).onlinePaused,false);assert.equal(state(resume).countdown,5);assert.equal(state(resume).onlineResuming,true);assert.deepEqual((await snap()).members.map(p=>p.input),[{},{}]);
 for(let n=0;n<22;n++){now+=200;await Promise.all([poll(true),poll(false)])}
 assert.equal(JSON.stringify((await snap()).run.game),frozen);
 for(let n=0;n<5;n++){now+=200;await Promise.all([poll(true),poll(false)])}
 assert.ok((await snap()).run.game.t>JSON.parse(frozen).t);
 now+=180;await poll(true,[{type:'pause'}]);await a.disconnect({connection:host.connection});
 now+=180;const transferred=await poll(false);assert.equal(state(transferred).host,guest.packets[0].id);assert.equal(state(transferred).onlinePaused,true);
 now+=180;assert.equal(state(await poll(false,[{type:'resume'}])).countdown,5);
});
test('motion interpolates visible entities only and snaps on bounce, state change, floor switch and freeze',()=>{
 const v=(t,x,extra={})=>({round:1,name:'Test',floor:0,observer:'a',t,tanks:[{id:'a',x,y:0,state:'active',aim:0}],shots:[{id:2,x,y:0,bounces:1,dx:1,dy:0,age:t}],...extra});
 const a=v(1,0),b=v(1.18,.6),m=new Motion();m.push(a,1000);m.push(b,1180);assert.ok(Math.abs(m.read(1180).tanks[0].x-.35)<1e-6);assert.equal(m.read(1270).tanks[0].x,.6);
 const c=v(1.36,1.2,{shots:[{id:2,x:.9,y:1,bounces:0,dx:-1,dy:0,age:1.36}],tanks:[]});const blended=blend(b,c,.5);assert.equal(blended.tanks.length,0);assert.equal(blended.shots[0].x,.9);
 m.push(c,1360,true);assert.deepEqual(m.read(1361),c);m.push(v(1.5,20,{floor:1}),1500);assert.equal(m.read(1501).tanks[0].x,20);
 assert.equal(blend(a,{...b,tanks:[{...b.tanks[0],state:'disabled'}]},.5).tanks[0].x,.6);
});
