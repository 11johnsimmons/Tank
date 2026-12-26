'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../lib/engine'),maps=require('../lib/battlefields.json');
const pair=[{id:'blue',name:'Blue',team:'blue'},{id:'red',name:'Red',team:'red'}];
const dimensions={junction:[40,24],citadel:[38,24],harbor:[40,22]};
function reachable(map,origin,floor=0){
 const blocked=new Set(map.obstacles.filter(o=>(o.floor||0)===floor&&o.type!=='pressure_plate'&&o.type!=='smoke'&&o.type!=='armor_station').flatMap(o=>Array.from({length:o.width*o.height},(_,i)=>(o.x+i%o.width)+','+(o.y+Math.floor(i/o.width)))));
 const seed=[Math.floor(origin.x),Math.floor(origin.y)],q=[seed],seen=new Set([seed.join(',')]);
 assert.ok(!blocked.has(seed.join(',')));
 for(let i=0;i<q.length;i++)for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
  const x=q[i][0]+dx,y=q[i][1]+dy,k=x+','+y;
  if(x>=0&&y>=0&&x<map.width&&y<map.height&&!blocked.has(k)&&!seen.has(k)){seen.add(k);q.push([x,y]);}
 }
 return p=>seen.has(Math.floor(p.x)+','+Math.floor(p.y));
}
function checkGeometry(map){
 const seats=new Set();
 for(const o of map.obstacles)for(let x=o.x;x<o.x+o.width;x++)for(let y=o.y;y<o.y+o.height;y++){
  const k=[o.floor||0,x,y].join(',');assert.ok(!seats.has(k),map.name+' overlapping obstacles '+k);seats.add(k);
 }
 const gates=map.obstacles.filter(o=>o.type==='gate');
 assert.ok(gates.length>=2);
 for(const g of gates){
  const plates=map.obstacles.filter(o=>o.type==='pressure_plate'&&o.linkId===g.linkId);
  assert.equal(plates.length,2);assert.ok(plates.every(p=>(p.floor||0)===(g.floor||0)));
  assert.ok(g.openSeconds>=6);
 }
}
test('objective maps are larger, balanced and connected even when every gate is closed',()=>{
 for(const [key,m] of Object.entries(maps)){
  const [w,h]=dimensions[key];assert.ok(m.width>w&&m.height>h);
  assert.ok(E.validate(m));assert.ok(m.distributed.length>=54);
  checkGeometry(m);assert.equal(m.obstacles.filter(o=>o.type==='gate').length,4);
  const seen=reachable(m,m.playerSpawnSlots[0]);
  for(const p of [...m.playerSpawnSlots,...m.distributed,...Object.values(m.bases),...m.sites,...m.obstacles.filter(o=>o.type==='pressure_plate')])assert.ok(seen(p),key+' unreachable '+p.x+','+p.y);
  for(let i=0;i<m.playerSpawnSlots.length;i+=2){const [a,b]=m.playerSpawnSlots.slice(i,i+2);assert.equal(a.x+b.x,m.width-1);assert.equal(a.y+b.y,m.height-1);}
  for(const o of m.obstacles)assert.ok(m.obstacles.some(z=>z.type===o.type&&z.x===m.width-o.width-o.x&&z.y===m.height-o.height-o.y&&z.width===o.width&&z.height===o.height));
 }
});
test('two-floor team and free-for-all arenas are enlarged, gated and have accessible ramps',()=>{
 for(const mode of ['team','ffa'])for(const n of [2,16]){
  const m=E.gallery57(n,mode);assert.ok(E.validate(m));assert.equal(m.floorCount,2);
  assert.deepEqual([m.width,m.height],n>8?[36,22]:[28,18]);checkGeometry(m);
  const seen=reachable(m,m.playerSpawnSlots[0]);
  for(const p of [...m.playerSpawnSlots,...m.ramps,...m.obstacles.filter(o=>o.type==='pressure_plate')])assert.ok(seen(p),mode+' unreachable '+p.x+','+p.y);
 }
});
test('each competitive gate opens on both linked plates, then closes on its timer',()=>{
 const setups=[...Object.keys(maps).map(battlefield=>({mode:'team',teamMode:'ctf',battlefield})),{mode:'team'},{mode:'ffa'}];
 for(const cfg of setups){
  const g=E.create(E.arena(),pair,{...cfg,maxPlayers:16},1),a=g.tanks[0],home={x:a.x,y:a.y};
  for(const gate of g.obs.filter(o=>o.type==='gate')){
   const plates=g.obs.filter(o=>o.type==='pressure_plate'&&o.linkId===gate.linkId);
   for(const p of plates){
    assert.ok(E.free({...g,tanks:[]},p.x+.5,p.y+.5));
    assert.equal(gate.open||false,false);Object.assign(a,{x:p.x+.5,y:p.y+.5});E.step(g,{});
    assert.equal(gate.open,true,gate.id);assert.ok(gate.openUntil>=g.t+7.9);assert.ok(E.free({...g,tanks:[]},gate.x+gate.width/2,gate.y+gate.height/2));
    Object.assign(a,home);for(let i=0;i<Math.ceil(8.2/E.DT);i++)E.step(g,{});
    assert.equal(gate.open,false);assert.equal(a.state,'active');
   }
  }
 }
});
test('custom editor remains limited to its existing dimensions',()=>{
 const m=E.arena();m.width=44;m.height=26;assert.equal(E.validate(m),false);
});
