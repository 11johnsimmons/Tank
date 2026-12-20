const test=require('node:test'),assert=require('node:assert/strict');
const E=require('../lib/engine'),S=require('../lib/session'),R=require('../lib/rooms');
test('artillery boundaries',()=>{
 for(const type of ['mortar','siege'])for(const d of [1,1.5,8,9,9.01]){
  const s={shots:[],fx:[],t:1,uid:0,cfg:{}};
  E.fire(s,{id:'a',type,x:0,y:0,cd:0,stats:{shots:0}},{x:d,y:0});
  assert.equal(s.shots.length,Number(d>=1.5&&d<=9));
 }
});
test('join in intermission, ready, reconnect, launch',()=>{
 const cfg=require('../lib/validate').cleanConfig({mode:'campaign',maxPlayers:3,aiTeammates:1});
 const r={members:[],ready:{},cfg};
 const host=R.addMember(r,{profile:{name:'Host'}},1);
 r.host=host.id;
 const run=r.run=S.start(require('../lib/campaign.json'),R.memberPlayers(r,1),cfg,null);
 run.phase='intermission';run.roundStats=[];run.countdown=1;
 const p=R.addMember(r,{profile:{name:'New'}},2);
 assert.equal(S.state(run,p.id).players.length,3);
 assert.equal(run.ready[p.id],true);
 assert.equal(run.roundStats.length,0);
 R.addMember(r,{token:p.resume},3);
 assert.equal(run.players.length,2);
 R.apply(r,p,{type:'ready',value:false},4);
 R.apply(r,host,{type:'skip'},4);
 assert.equal(run.phase,'intermission');
 for(let i=0;i<300;i++)S.tick(run,{});
 assert.equal(run.phase,'playing');
 assert.equal(run.game.tanks.filter(t=>t.type==='player').length,3);
 assert.ok(run.game.tanks.some(t=>t.id===p.id));
 assert.throws(()=>R.addMember(r,{},5),/already started/);
});
test('awards credit ties, exclude zero accuracy and use resolved shots',()=>{
 const rows=[0,1].map(id=>({name:String(id),id,team:'players',state:id?'active':'destroyed',stats:{kills:2,shots:6,resolved:4,hits:0}}));
 const awards=()=>Object.fromEntries(S.roundAwards(rows,'players').map(a=>[a.name,a]));
 assert.deepEqual(awards().MVP.ids,[0,1]);
 assert.equal(awards().Sharpshooter,undefined);
 rows[1].stats.hits=3;
 assert.equal(awards().Sharpshooter.value,'75%');
 assert.deepEqual(awards().Clutch.ids,[1]);
 assert.deepEqual(awards().Stormtrooper.ids,[0]);
});
