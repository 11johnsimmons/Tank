'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../lib/engine'),S=require('../lib/session'),C=require('../lib/validate'),L=require('../lib/campaign.json'),maps=require('../lib/battlefields.json');
const player=(id,team)=>({id,team,name:id,color:'#112233',secondary:'#aabbcc',pattern:'stripe',emblem:'yak'});
const setup=(mode,map='junction')=>E.create(E.arena(),[player('blue','blue'),player('red','red')],C.cleanConfig({mode:'team',teamMode:mode,battlefield:map,aiTeammates:0}),1);
const shoot=(g,t,from)=>{t.armor=0;E.hit(g,t,{owner:from.id,team:from.team,kind:'shot'});};
const clock=(g,seconds)=>{for(let i=0;i<Math.round(seconds/E.DT)&&!g.result;i++)E.step(g,{});};
test('three extended arenas have unique balanced unobstructed seats and reachable sites',()=>{
 for(const [key,m] of Object.entries(maps)){
  assert.ok(E.validate(m),key);assert.ok(m.width>22&&m.height>13);
  const g=E.create(E.arena(),Array.from({length:16},(_,i)=>player('p'+i,i%2?'red':'blue')),{mode:'team',maxPlayers:16,teamMode:'tdm',battlefield:key},1);
  assert.equal(g.tanks.length,16); assert.equal(g.tanks.filter(t=>t.team==='blue').length,8);
  for(let p of [...m.sites,...Object.values(m.bases)])assert.ok(E.free({...g,tanks:[]},p.x,p.y),key);
  const blocked=(x,y)=>m.obstacles.some(o=>x>=o.x&&y>=o.y&&x<o.x+o.width&&y<o.y+o.height);
  const q=[[2,3]],seen=new Set(['2,3']);for(let i=0;i<q.length;i++){let [x,y]=q[i];for(let [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){let a=x+dx,b=y+dy,k=a+','+b;if(a<0||b<0||a>=m.width||b>=m.height||seen.has(k)||blocked(a,b))continue;seen.add(k);q.push([a,b]);}}
  for(let p of [...m.sites,...Object.values(m.bases),...m.playerSpawnSlots])assert.ok(seen.has(Math.floor(p.x)+','+Math.floor(p.y)),key);
 }
});
test('TDM grants kill points, respawns, and reaches score limit',()=>{
 const g=setup('tdm'),[b,r]=g.tanks;shoot(g,r,b);assert.equal(g.battle62.score.blue,1);assert.equal(r.state,'destroyed');assert.equal(g.result,null);clock(g,4.1);assert.equal(r.state,'active');assert.equal(r.stats.deaths,1);clock(g,1.1);g.battle62.score.blue=19;shoot(g,r,b);clock(g,.05);assert.equal(g.result.winner,'blue');
});
test('Front Lines base spawn and protection',()=>{
 const g=setup('frontlines'),[b,r]=g.tanks;shoot(g,r,b);assert.equal(r.state,'active');clock(g,3.2);shoot(g,r,b);assert.equal(r.state,'destroyed');clock(g,4.2);assert.equal(r.state,'active');assert.ok(r.x>g.w-6);assert.ok(r.protectedUntil62>g.t+2);
});
test('CTF pickup, capture, drop, return, visibility',()=>{
 const g=setup('ctf'),[b,r]=g.tanks;let f=g.battle62.flags.red,home=g.battle62.flags.blue.home;Object.assign(b,{x:f.x,y:f.y});Object.assign(r,{x:30.5,y:21.5});clock(g,.05);assert.equal(f.carrier,b.id);
 Object.assign(b,home);clock(g,.05);assert.equal(g.battle62.score.blue,1);assert.equal(f.carrier,null);
 Object.assign(b,f.home);clock(g,.05);shoot(g,b,r);assert.equal(f.carrier,null);assert.ok(f.returnAt>g.t);
 Object.assign(r,{x:f.x,y:f.y});clock(g,.05);assert.equal(f.returnAt,0);
 assert.equal(E.view(g,r.id).battle62.distributed,undefined);
});
test('S&D plant, defuse, no respawn, and alternating attacker',()=>{
 const g=setup('snd'),[b,r]=g.tanks;Object.assign(b,g.battle62.sites[0]);clock(g,3.1);assert.ok(g.battle62.planted);
 shoot(g,b,r);assert.equal(b.state,'destroyed');assert.equal(g.result,null);Object.assign(r,g.battle62.sites[0]);clock(g,3.2);assert.equal(g.result.winner,'red');assert.equal(b.state,'destroyed');
 const next=E.create(E.arena(),[player('blue','blue'),player('red','red')],g.cfg,2);assert.equal(next.battle62.attack,'red');
});
test('S&D active objective wins on expiry, even without surviving attackers',()=>{
 const g=setup('snd'),[b,r]=g.tanks;Object.assign(b,g.battle62.sites[1]);clock(g,3.1);shoot(g,b,r);g.battle62.planted.end=g.t+.01;clock(g,.1);assert.equal(g.result.winner,'blue');
});
test('campaign snapshots retain mission/armor but exclude cosmetics; originals stay intact',()=>{
 const r=S.start(L,[{...player('local','players'),nick:'Johnny'}],{mode:'campaign'},null);S.launch(r);const before=r.game.tanks.find(t=>t.id==='local');before.armor=3;
 const snap=S.snapshot(r);assert.equal(snap.run.players[0].emblem,undefined);assert.equal(snap.run.game.tanks.find(t=>t.id==='local').color,undefined);assert.equal(before.emblem,'yak');let back=S.restore(L,snap);assert.equal(back.game.tanks.find(t=>t.id==='local').armor,3);
});
