'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../lib/engine'),R=require('../lib/rooms'),C=require('../lib/validate'),maps=require('../lib/battlefields.json');
const profile=(name,color,secondary='#222222')=>({name,nick:name,color,secondary});
const player=(id,team,color,secondary,teamSince=1)=>({id,team,teamSince,...profile(id,color,secondary)});
function room(mode='team'){
 const r={cfg:C.cleanConfig({mode,maxPlayers:8}),host:'host',members:[{id:'host',profile:profile('Captain','#00aa00'),seenAt:1,side57:'blue',since57:1},{id:'guest',profile:profile('Guest','#aa0000'),seenAt:1,side57:'red',since57:2}],ready:{},run:null};
 return r;
}
test('host assigns lobby bots to chosen teams, removes them, and starts a synchronized match',()=>{
 let r=room(),[h,g]=r.members;
 assert.throws(()=>R.apply(r,g,{type:'bot63',op:'add',side:'red'},1),/Only the host/);
 R.apply(r,h,{type:'bot63',op:'add',side:'blue'},1);
 R.apply(r,h,{type:'bot63',op:'add',side:'red'},1);
 let bots=R.lobby(r,1).players.filter(p=>p.manualBot63);
 assert.equal(bots.length,2);assert.equal(bots.find(p=>p.team==='blue').color,'#00aa00');assert.equal(bots.find(p=>p.team==='red').color,'#aa0000');
 R.apply(r,h,{type:'bot63',op:'remove',id:bots[0].id},1);
 R.apply(r,h,{type:'start'},1);
 assert.equal(r.run.game.tanks.length,3);assert.equal(r.run.game.tanks.filter(t=>t.ai&&t.team==='red').length,1);
});
test('manual FFA bots are independent competitors rather than human seats',()=>{
 let r=room('ffa'),[h]=r.members;R.apply(r,h,{type:'bot63',op:'add'},1);R.apply(r,h,{type:'start'},1);
 assert.equal(r.run.game.tanks.length,3);assert.equal(new Set(r.run.game.tanks.map(t=>t.team)).size,3);
});
test('each map and team ruleset uses captain colors, including respawn and bots',()=>{
 const p=[player('captain','blue','#123456','#fedcba'),player('mate','blue','#e34022','#112211',2),player('red','red','#776655','#ffeeaa'),{...player('bot','red','#ffffff','#000000',3),ai:true}];
 for(const battlefield of Object.keys(maps))for(const teamMode of ['elimination','tdm','frontlines','ctf','snd']){
  let g=E.create(E.arena(),p,{mode:'team',teamMode,battlefield,manualBots63:true,maxPlayers:8,chain:false},1);
  assert.equal(g.tanks.length,4);
  for(const t of g.tanks){const captain=p.find(a=>a.team===t.team);assert.equal(t.color,captain.color);assert.equal(t.secondary,captain.secondary);assert.equal(t.teamName,'Team '+captain.name);}
  if(teamMode==='tdm'){const t=g.tanks.find(t=>t.id==='mate');t.armor=0;E.hit(g,t,{owner:'red',team:'red',kind:'shot'});for(let i=0;i<250;i++)E.step(g,{});assert.equal(t.color,'#123456');assert.equal(t.secondary,'#fedcba');}
 }
 assert.equal(p[1].color,'#e34022');
});
function game(){return E.create(E.arena(),[player('a','blue','#123456','#ffffff'),player('b','red','#654321','#ffffff')],{mode:'team',teamMode:'tdm',battlefield:'junction',radar:true,visibility:'shared',chain:false},1);}
test('bomb position is private to the personal aim cone, including close bombs and full visibility',()=>{
 let g=game(),[a,b]=g.tanks;g.obs=[];Object.assign(a,{x:10,y:10,aim:0});Object.assign(b,{x:16,y:10,aim:Math.PI});
 g.mines=[{id:100,x:10.5,y:10,owner:'b',team:'red',at:0,end:7.5},{id:101,x:9.5,y:10,owner:'a',team:'blue',at:0,end:7.5}];
 for(const visibility of ['shared','individual','full']){g.cfg.visibility=visibility;assert.deepEqual(E.view(g,'a').mines.map(m=>m.id),[100]);}
 a.aim=Math.PI;assert.deepEqual(E.view(g,'a').mines.map(m=>m.id),[101]);
 a.aim=0;g.obs=[{type:'solid_wall',x:10.2,y:9,width:.1,height:2}];assert.deepEqual(E.view(g,'a').mines,[]);
});
test('radar needs 15 quiet seconds, resets on damaging shots, and ignores misses',()=>{
 let g=game(),[a,b]=g.tanks;g.obs=[];a.x=2;a.y=2;b.x=36;b.y=22;
 const tick=n=>{for(let i=0;i<n;i++)E.step(g,{})};
 tick(600);assert.equal(g.radarStart,-100);E.hit(g,b,{owner:a.id,team:a.team,kind:'shot'});
 tick(899);assert.equal(g.radarStart,-100);tick(1);assert.ok(g.radarStart>=24.99);
 E.hit(g,a,{owner:b.id,team:b.team,kind:'shot'});assert.equal(g.radarStart,-100);assert.equal(g.blips.length,0);
 g.cfg.friendly=false;a.y=1.1;a.aim=-Math.PI/2;E.fire(g,a);assert.ok(g.nextRadar>=g.t+14.99);tick(900);assert.ok(g.radarStart>39.9);
});
test('bomb blast radius is precisely two blocks',()=>{
 let g=game(),[a,b]=g.tanks;g.obs=[];Object.assign(a,{x:12,y:10});Object.assign(b,{x:12.1,y:10});g.mines=[{id:100,x:10,y:10,owner:'a',team:'blue',at:0,end:0}];
 E.step(g,{});assert.equal(E.MINE_RADIUS,2);assert.equal(a.armor,1);assert.equal(b.armor,2);assert.ok(g.fx.some(f=>f.kind==='bombBlast'&&f.r===2));
});
