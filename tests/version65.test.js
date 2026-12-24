'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../lib/engine'),C=require('../lib/validate');
const p=(id,team,ai=false)=>({id,team,ai,name:id,color:'#123456'});
const setup=(mode,extra=[])=>E.create(E.arena(),[p('left','blue'),p('right','red'),...extra],C.cleanConfig({mode:'team',teamMode:mode,battlefield:'junction',aiTeammates:0,friendly:true,revive:false}),1);
const hit=(g,target,owner,kind='shot')=>{target.armor=0;target.protectedUntil62=0;E.hit(g,target,{owner:owner.id,team:owner.team,kind});};
test('self-elimination deducts one point at zero and publishes a private self-death count',()=>{
 for(const mode of ['tdm','frontlines']){
  const g=setup(mode),[a,b]=g.tanks;
  hit(g,a,a,'mine');
  assert.equal(g.battle62.score.blue,-1);assert.equal(g.battle62.score.red,0);
  assert.deepEqual(g.battle62.scoreEvents65,[{id:1,team:'blue',delta:-1}]);
  assert.equal(E.view(g,a.id).selfEliminations65,1);
  assert.equal(E.view(g,b.id).selfEliminations65,0);
  hit(g,a,a);assert.equal(g.battle62.score.blue,-1);
  for(let i=0;i<Math.ceil(4.2/E.DT);i++)E.step(g,{});
  assert.equal(a.state,'active');assert.equal(E.view(g,a.id).selfEliminations65,1);
  hit(g,b,a);assert.equal(g.battle62.score.blue,0);
  assert.deepEqual(g.battle62.scoreEvents65[1],{id:2,team:'blue',delta:1});
 }
});
test('friendly fire is not self elimination; objectives retain their scoring semantics',()=>{
 const g=setup('tdm',[p('friend','blue')]),[a,b,f]=g.tanks;
 hit(g,a,f);assert.equal(g.battle62.score.blue,0);assert.equal(E.view(g,a.id).selfEliminations65,0);
 const c=setup('ctf'),[x,y]=c.tanks;
 hit(c,x,x);assert.equal(c.battle62.score.blue,0);assert.equal(E.view(c,x.id).selfEliminations65,1);
});
test('visible human player identities and own team color survive snapshots, bots are not human',()=>{
 const g=setup('tdm',[p('bot','red',true)]);g.cfg.visibility='full';
 const v=E.view(g,'left');assert.equal(v.teamColor65,'#123456');
 assert.equal(v.tanks.find(x=>x.id==='right').human65,true);
 assert.equal(v.tanks.find(x=>x.id==='bot').human65,false);
});
test('last self-elimination remains visible in intermission state',()=>{
 const S=require('../lib/session'),L=require('../lib/campaign.json');
 const r=S.start(L,[p('local','blue'),p('other','red')],{mode:'team',teamMode:'elimination',aiTeammates:0,friendly:true,revive:false});
 S.launch(r);const t=r.game.tanks.find(t=>t.id==='local');hit(r.game,t,t);r.countdown=0;for(let i=0;i<100&&r.phase==="playing";i++)S.tick(r,{});
 assert.notEqual(r.phase,'playing');assert.equal(S.state(r,'local').combatFeedback65.selfEliminations65,1);
});
test('opponent label uses real player name and contrasting red for matching team colors',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const label=vm.runInNewContext(source.slice(source.indexOf('function enemyLabel65'),source.indexOf('function tankPaint'))+'enemyLabel65',{online:true,latest:{view:{teamColor65:'#123456'}}});
 assert.equal(label({human65:true,team:'red',name:'Alex',color:'#123456'},'blue').color,'#b33131');
 assert.equal(label({human65:true,team:'red',name:'Alex',color:'#abcdef'},'blue').label,'Alex');
 assert.equal(label({human65:false,team:'red',name:'Alpha'},'blue').label,'Enemy');
});
