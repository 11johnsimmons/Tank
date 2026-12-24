'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
test('built static files and local HTTP service support two independent clients',async t=>{
 // Never connect a local integration test to the deployed Redis service.
 for(const key of ['UPSTASH_REDIS_REST_URL','KV_REST_API_URL','REDIS_URL','KV_URL'])delete process.env[key];
 require('../scripts/build');
 const server=require('../scripts/local-server');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 const request=async body=>{const r=await fetch(base+'/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return{status:r.status,data:await r.json()}};
 const page=await fetch(base+'/');assert.equal(page.status,200);const html=await page.text();
 const paths=[...html.matchAll(/<script src="([^"]+)"/g)].map(m=>m[1]);assert.equal(paths.length,11);assert.ok(paths.includes('/generated/battlefields.js'));assert.ok(paths.includes('/js/badges55.js'));assert.ok(paths.includes('/generated/campaign-transfer.js'));assert.ok(paths.includes('/generated/wire.js'));assert.ok(paths.includes('/js/online-motion.js'));
 for(const path of paths){const r=await fetch(base+path);assert.equal(r.status,200,path);assert.ok((await r.text()).length>100);}
 const music=await fetch(base+'/assets/music/shadows.mp3');assert.equal(music.status,200);assert.equal(music.headers.get('content-type'),'audio/mpeg');
 assert.equal((await (await fetch(base+'/api/room')).json()).ok,true);
 const h=await request({op:'connect',type:'create',cfg:{mode:'campaign',maxPlayers:2},profile:{name:'Host'}});
 assert.equal(h.status,200);const code=h.data.packets.find(p=>p.type==='welcome').code;
 const g=await request({op:'connect',type:'join',code,profile:{name:'Guest'}});
 assert.equal(g.status,200);assert.ok(g.data.packets.some(p=>p.type==='lobby'&&p.players.some(q=>q.name==='Host')));
 const invalid=await request({op:'poll',connection:code+'.invalid'});assert.equal(invalid.status,401);
 const invalidJson=await fetch(base+'/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:'not JSON'});assert.equal(invalidJson.status,400);
});
