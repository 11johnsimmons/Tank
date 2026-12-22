const test=require('node:test'),assert=require('node:assert/strict');
const {service}=require('../lib/rooms'),{createMemoryStore,createRedisStore,pack,unpack}=require('../lib/store');
const E=require('../lib/engine');
test('two independent server instances share one room and authorize all actions',async()=>{
 let now=10000;const storage=createMemoryStore(),a=service(storage,{clock:()=>now}),b=service(storage,{clock:()=>now});
 const host=await a.connect({type:'create',cfg:{mode:'campaign',maxPlayers:3,aiTeammates:1},profile:{name:'Alpha'}},'ip1');
 const hw=host.packets.find(x=>x.type==='welcome'),guest=await b.connect({type:'join',code:hw.code,profile:{name:'Bravo'}},'ip2');
 const gw=guest.packets.find(x=>x.type==='welcome');assert.ok(gw.id!==hw.id);
 const poll=(svc,c,actions=[],input)=>svc.poll({connection:c.connection,cursor:0,actions,input});
 now+=100;let r=await poll(b,guest,[{id:1,message:{type:'start'}}]);assert.equal(r.phase,'lobby');assert.match(r.packets[0].message,/Only the host/);
 now+=100;await poll(a,host,[{id:1,message:{type:'ready',value:false}}]);await poll(b,guest,[{id:2,message:{type:'ready',value:false}},{id:3,message:{type:'chat',text:'Ready'}}]);
 now+=100;r=await poll(a,host,[{id:2,message:{type:'start'}}]);assert.equal(r.phase,'playing');assert.ok(r.packets.some(x=>x.type==='chat'&&x.text==='Ready'));
 let data=await storage.get(hw.code);assert.equal(data.room.run.game.tanks.filter(t=>t.companion).length,1);assert.equal(data.room.run.levels,undefined);
 // Poll both API instances at the same time to force a storage CAS retry.
 for(let i=0;i<32;i++){now+=180;await Promise.all([poll(a,host,[],{aim:0}),poll(b,guest,[],{aim:0})])}
 data=await storage.get(hw.code);let g=data.room.run.game,old=g.tanks.find(x=>x.id===gw.id);assert.equal(data.room.run.countdown,0);
 for(let i=0;i<4;i++){now+=180;await Promise.all([poll(a,host,[],{aim:0}),poll(b,guest,[],{x:0,y:1,aim:0,fire:true})])}
 data=await storage.get(hw.code);let t=data.room.run.game.tanks.find(x=>x.id===gw.id);assert.ok(Math.hypot(t.x-old.x,t.y-old.y)>.05);assert.ok(t.stats.shots>0);
 now+=180;const result=await poll(b,guest);const v=result.packets.find(x=>x.type==='state').state.view;
 assert.equal(v.own,gw.id);assert.equal(JSON.stringify(result).includes(hw.token),false);assert.equal(JSON.stringify(result).includes(gw.token),false);
 const rejoin=await a.connect({type:'join',code:hw.code,token:gw.token,profile:{name:'Other'}},'ip2');const reconnect=rejoin.packets.find(x=>x.type==='welcome');assert.equal(reconnect.id,gw.id);
 await assert.rejects(poll(b,guest),/Connection expired/);assert.equal(rejoin.phase,'playing');
 await assert.rejects(a.connect({type:'join',code:hw.code,profile:{name:'Intruder'}},'ip3'),/Match already started/);
});
test('ready reset, checkpoint permission, repeated action IDs and expired input',async()=>{
 let now=10000;const store=createMemoryStore(),svc=service(store,{clock:()=>now});const h=await svc.connect({type:'create',cfg:{mode:'campaign',maxPlayers:2},profile:{name:'Alpha'}},'a');const code=h.packets[0].code;
 const p=(actions=[],input)=>{now+=180;return svc.poll({connection:h.connection,cursor:0,actions,input})};
 await p([{id:1,message:{type:'ready',value:false}},{id:2,message:{type:'start'}},{id:3,message:{type:'chat',text:'Once'}}]);await p([{id:3,message:{type:'chat',text:'Once'}}]);
 const r=await store.get(code);assert.equal(r.room.events.filter(x=>x.event.text==='Once').length,1);
 assert.equal(r.room.run.game.t,0);
 const sent=await p([{id:4,message:{type:'checkpoint'}}]);assert.equal(sent.phase,'playing');assert.equal((await store.get(code)).room.run.checkpoint.round,1);
});
test('Redis serialization, revision comparison and missing setup',async()=>{
 const x={code:'ABCDEF',n:123,run:{game:{tanks:[{x:1,y:2}]}},members:[]};const packed=pack(x);assert.deepEqual(unpack(packed).room,x);
 assert.throws(()=>createRedisStore({}),/connect Upstash/);
 // Exercise the outbound REST command and credential mapping without real credentials.
 let seen=[];const store=createRedisStore({KV_REST_API_URL:'https://example.invalid',KV_REST_API_TOKEN:'test'},async(url,req)=>{const a=JSON.parse(req.body);seen.push(a);return {ok:true,json:async()=>({result:a[0]==='PING'?'PONG':a[0]==='SET'?'OK':a[0]==='GET'?packed:1})}});
 assert.equal(await store.health(),true);assert.equal(await store.create(x),true);assert.equal((await store.get(x.code)).room.n,123);assert.equal(await store.save(x.code,unpack(packed).rev,x),true);assert.equal(seen[3][0],'EVAL');
});
test('all supported modes survive cross-instance JSON persistence',async()=>{
 let now=50000;const store=createMemoryStore(),a=service(store,{clock:()=>now}),b=service(store,{clock:()=>now});
 for(const mode of ['classic','team','ffa','campaign']){
 const host=await a.connect({type:'create',cfg:{mode,maxPlayers:2},profile:{name:'Alpha'}},'ip');
 const guest=await b.connect({type:'join',code:host.packets[0].code,profile:{name:'Bravo'}},'ip2');
 now+=180;await Promise.all([a.poll({connection:host.connection,actions:[{id:1,message:{type:'ready',value:false}}]}),b.poll({connection:guest.connection,actions:[{id:1,message:{type:'ready',value:false}}]})]);
 if(mode==='team'){
  now+=180;await a.poll({connection:host.connection,actions:[{id:2,message:{type:'side57',side:'blue'}}]});
  await b.poll({connection:guest.connection,actions:[{id:2,message:{type:'side57',side:'red'}}]});
 }
 now+=180;await a.poll({connection:host.connection,actions:[{id:mode==='team'?3:2,message:{type:'start'}}]});
 for(let i=0;i<32;i++){now+=180;await a.poll({connection:host.connection,input:{x:0,y:0,aim:0}})}
 const game=(await store.get(host.packets[0].code)).room.run.game;
 assert.ok(game.t>0);assert.ok(game.tanks.some(t=>t.id===guest.packets[0].id));
 const bytes=Buffer.byteLength(pack((await store.get(host.packets[0].code)).room));assert.ok(bytes<250000);console.log(mode,'compressed room bytes',bytes);
 }
});
test('API gives actionable setup error when Redis is not configured',async()=>{
 const handler=require('../api/room'),old=Object.fromEntries(['UPSTASH_REDIS_REST_URL','UPSTASH_REDIS_REST_TOKEN','KV_REST_API_URL','KV_REST_API_TOKEN'].map(k=>[k,process.env[k]]));for(const k of Object.keys(old))delete process.env[k];
 let code,output;
 try{await handler({method:'GET',headers:{}},{setHeader(){},status(c){code=c;return this},json(v){output=v}});assert.equal(code,503);assert.match(output.error,/connect Upstash/)}
 finally{for(const [k,v] of Object.entries(old))if(v!==undefined)process.env[k]=v}
});
