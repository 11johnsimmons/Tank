'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../lib/engine'),fs=require('node:fs'),vm=require('node:vm');
const players=[{id:'host',name:'Rev5',team:'blue',color:'#222222'},...Array.from({length:3},(_,i)=>({id:'blue'+i,team:'blue',ai:true})),{id:'red',name:'Red Captain',team:'red',color:'#a23344'}];
const setup=(teamMode,battlefield='junction')=>E.create(E.arena(),players,{mode:'team',teamMode,battlefield,manualBots63:true,maxPlayers:8},2);
const step=(g,n)=>{for(let i=0;i<n&&!g.result;i++)E.step(g,{});};
const activeBots=g=>g.tanks.filter(t=>t.ai&&t.team==='blue');
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function twoStolenFlags(g){
 const own=g.battle62.flags.blue,other=g.battle62.flags.red,host=g.tanks.find(t=>t.id==='host'),red=g.tanks.find(t=>t.id==='red');
 own.carrier=red.id;other.carrier=host.id;
 // Put the flag carriers near their bases without teleporting onto a randomly located teammate.
 for(const [carrier,home] of [[host,own.home],[red,other.home]]){
  const p=[home,...[1,-1,2,-2].flatMap(d=>[{x:home.x,y:home.y+d},{x:home.x+d,y:home.y}])].find(p=>E.free(g,p.x,p.y,carrier));
  assert.ok(p);Object.assign(carrier,p);
 }
}
test('CTF non-carriers move out to recover their stolen flag when both flags are held',()=>{
 for(const battlefield of ['junction','citadel','harbor']){
  const g=setup('ctf',battlefield);twoStolenFlags(g);const bots=activeBots(g),start=bots.map(t=>({x:t.x,y:t.y}));
  step(g,360);
  for(let i=0;i<bots.length;i++){assert.ok(dist(bots[i],start[i])>2,battlefield+' '+bots[i].id+' did not leave spawn');assert.notEqual(bots[i].task,'Waiting for own flag');}
  assert.equal(g.battle62.flags.blue.carrier,'red');
 }
});
test('group MOVE command overrides automatic CTF and S&D objectives and assigns separate destinations',()=>{
 for(const mode of ['ctf','snd']){
  const g=setup(mode);if(mode==='ctf')twoStolenFlags(g);
  const bots=activeBots(g),start=bots.map(t=>({x:t.x,y:t.y}));
  assert.equal(E.issueOrder(g,'host','all','move',{x:13.5,y:12.5}),true);
  const goals=bots.map(t=>t.orders33[0].destination68);
  assert.ok(goals.every(Boolean));assert.equal(new Set(goals.map(p=>p.x+','+p.y)).size,bots.length);
  step(g,10);
  for(const t of bots){assert.equal(t.task,'Order: move');assert.ok(t.orders33[0].started!=null);}
  step(g,150);
  for(let i=0;i<bots.length;i++)assert.ok(dist(bots[i],start[i])>1.5,mode+' '+bots[i].id);
 }
});
test('an individual aim/wait order takes precedence over the CTF objective',()=>{
 const g=setup('ctf');twoStolenFlags(g);const t=activeBots(g)[0];
 assert.ok(E.issueOrder(g,'host',t.id,'wait',{x:t.x,y:t.y}));
 step(g,30);assert.equal(t.task,'Order: wait');assert.ok(t.orders33[0].started!=null);
});
test('competitive AI and humans display their names in team colors even in a locked solo lobby',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const ctx={online:false,latest:{view:{cfg:{mode:'team'},teamColor65:'#222222'}}};
 const label=vm.runInNewContext(source.slice(source.indexOf('function enemyLabel65'),source.indexOf('function tankPaint'))+'enemyLabel65',ctx);
 const ai={type:'player',team:'red',name:'Bravo',color:'#a23344',human65:false};
 assert.equal(label(ai,'blue').label,'Bravo');assert.equal(label(ai,'blue').color,'#a23344');
 assert.equal(label({...ai,color:'#222222'},'blue').color,'#b33131');
 assert.equal(label({...ai,name:'Morgan',human65:true},'blue').label,'Morgan');
 ctx.latest.view.cfg.mode='ffa';assert.equal(label(ai,'blue').label,'Bravo');
 ctx.latest.view.cfg.mode='campaign';assert.equal(label({type:'brown',team:'enemy',name:'brown'},'players').label,'Enemy');
});
