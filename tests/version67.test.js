'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../lib/engine'),S=require('../lib/session'),L=require('../lib/campaign.json'),C=require('../lib/validate');
const host={id:'local',name:'Host',team:'blue'},manual=[{id:'local-bot-1',ai:true,manualBot63:true,team:'red'},{id:'local-bot-2',ai:true,manualBot63:true,team:'red'}];
test('every mode supports independently selected automatic or manual lobby bot difficulty',()=>{
 for(const mode of ['campaign','classic','survival','team','ffa','custom']){
  const cfg={mode,customRule:'team',manualBots63:true,maxPlayers:8,difficulty:'normal',botDifficulties67:{'local-bot-1':'easy','local-bot-2':'expert'}};
  const roster=E.rosterFor([host,...manual],cfg);assert.deepEqual(roster.filter(p=>p.ai).map(p=>p.botDifficulty67),['easy','expert']);
 }
 const cfg={mode:'campaign',aiTeammates:2,maxPlayers:4,difficulty:'hard'};
 assert.ok(E.setBotDifficulty67(cfg,'ally-bot-0','easy'));assert.ok(E.setBotDifficulty67(cfg,'ally-bot-1','expert'));
 assert.deepEqual(E.rosterFor([host],cfg).filter(p=>p.ai).map(p=>p.botDifficulty67),['easy','expert']);
 E.setBotDifficulty67(cfg,'ally-bot-0','match');assert.equal(E.rosterFor([host],cfg)[1].botDifficulty67,'hard');
 assert.equal(E.setBotDifficulty67(cfg,'ally-bot-1','invalid'),false);
});
test('per-bot difficulty changes authoritative firing cooldown and leaves mission enemies on match settings',()=>{
 const cfg={mode:'campaign',manualBots63:true,maxPlayers:8,difficulty:'normal',friendly:false,botDifficulties67:{'local-bot-1':'easy','local-bot-2':'expert'}};
 const g=E.create(L[0],[host,...manual],cfg,1),a=g.tanks.find(t=>t.id===manual[0].id),b=g.tanks.find(t=>t.id===manual[1].id),enemy=g.tanks.find(t=>t.team==='enemy');
 assert.equal(E.botDifficulty67(g,a),'easy');assert.equal(E.botDifficulty67(g,b),'expert');assert.equal(E.botDifficulty67(g,enemy),'normal');
 g.obs=[];for(const t of g.tanks){t.x=9;t.y=7;}a.x=2;a.y=2;a.aim=0;b.x=2;b.y=5;b.aim=0;g.shots=[];enemy.x=6;enemy.y=2;E.fire(g,a);enemy.y=5;E.fire(g,b);
 assert.ok(a.cd>0&&b.cd>0);assert.ok(a.cd>b.cd);assert.equal(a.cd,E.TYPES.player[2]/.75);assert.equal(b.cd,E.TYPES.player[2]/1.2);
});
test('bot overrides survive campaign saves and round restarts, and settings validation rejects invalid IDs and values',()=>{
 const cfg=C.cleanConfig({mode:'campaign',aiTeammates:1,difficulty:'normal',botDifficulties67:{'ally-bot-0':'expert','ally-bot-1':'impossible','local':'expert','__proto__':'hard'}});
 assert.deepEqual(cfg.botDifficulties67,{'ally-bot-0':'expert'});
 const run=S.start(L,[host],cfg);S.launch(run);const snap=S.snapshot(run),restored=S.restore(L,snap);
 assert.ok(restored);assert.equal(E.botDifficulty67(restored.game,restored.game.tanks.find(t=>t.companion)),'expert');S.restartRound(restored);assert.equal(E.botDifficulty67(restored.game,restored.game.tanks.find(t=>t.companion)),'expert');
});
test('online lobby host sets individual difficulties; guests and invalid bot IDs are rejected; launch retains choices',async()=>{
 const {service}=require('../lib/rooms'),{createMemoryStore}=require('../lib/store');
 let now=10000;const store=createMemoryStore(),svc=service(store,{clock:()=>now});
 const h=await svc.connect({type:'create',cfg:{mode:'campaign',maxPlayers:4,aiTeammates:1}},'host');
 const hw=h.packets.find(p=>p.type==='welcome'),guest=await svc.connect({type:'join',code:hw.code},'guest');
 const poll=(c,id,message)=>{now+=100;return svc.poll({connection:c.connection,actions:[{id,message}]});};
 const diff=(id,difficulty)=>({type:'bot63',op:'difficulty',id,difficulty});
 let r=await poll(guest,1,diff('ally-bot-0','expert'));assert.match(r.packets.find(p=>p.type==='error').message,/host/i);
 r=await poll(h,1,diff('unknown','expert'));assert.match(r.packets.find(p=>p.type==='error').message,/unknown/i);
 r=await poll(h,2,diff('ally-bot-0','easy'));let room=(await store.get(hw.code)).room;assert.equal(room.cfg.botDifficulties67['ally-bot-0'],'easy');assert.ok(!room.cfg.manualBots63);
 await poll(h,3,{type:'settings64',cfg:{difficulty:'hard'}});room=(await store.get(hw.code)).room;assert.equal(room.cfg.botDifficulties67['ally-bot-0'],'easy');
 await poll(h,4,{type:'ready',value:false});await poll(guest,2,{type:'ready',value:false});await poll(h,5,{type:'start'});
 room=(await store.get(hw.code)).room;const bot=room.run.game.tanks.find(p=>p.companion);assert.equal(E.botDifficulty67(room.run.game,bot),'easy');assert.equal(room.run.game.cfg.difficulty,'hard');
});
test('lobby bot row has compact per-bot options for host and read-only difficulty for guests',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const p={id:'local-bot-1',name:'Bravo',ai:true,manualBot63:true,color:'#123456',botDifficultyOverride67:'expert'};
 const ctx={me:'host',esc:String,readiness54:()=>'<button>Remove</button>'};
 const render=vm.runInNewContext(source.slice(source.indexOf('function botRow67'),source.indexOf('function teams57'))+'botRow67',ctx);
 const html=render(p,{host:'host',cfg:{difficulty:'normal'}});assert.match(html,/data-bot-difficulty67="local-bot-1"/);assert.match(html,/value="expert" selected/);assert.match(html,/Remove/);
 assert.doesNotMatch(render(p,{host:'other',cfg:{difficulty:'normal'}}),/<select|Remove/);
});
test('manual bot choices transfer on add, change independently, and are removed with seats',async()=>{
 const {service}=require('../lib/rooms'),{createMemoryStore}=require('../lib/store');
 let now=20000;const store=createMemoryStore(),svc=service(store,{clock:()=>now});
 const h=await svc.connect({type:'create',cfg:{mode:'team',teamMode:'tdm',maxPlayers:8}},'host');
 const hw=h.packets.find(p=>p.type==='welcome');
 const poll=(id,message)=>{now+=100;return svc.poll({connection:h.connection,actions:[{id,message}]});};
 await poll(1,{type:'side57',side:'blue'});
 await poll(2,{type:'bot63',op:'add',side:'red',difficulty:'expert'});
 await poll(3,{type:'bot63',op:'add',side:'red',difficulty:'easy'});
 let room=(await store.get(hw.code)).room;const [a,b]=room.bots63;assert.equal(room.cfg.botDifficulties67[a.id],'expert');assert.equal(room.cfg.botDifficulties67[b.id],'easy');
 await poll(4,{type:'bot63',op:'difficulty',id:a.id,difficulty:'hard'});
 await poll(5,{type:'bot63',op:'remove',id:b.id});
 room=(await store.get(hw.code)).room;assert.equal(room.cfg.botDifficulties67[a.id],'hard');assert.equal(room.cfg.botDifficulties67[b.id],undefined);assert.equal(room.bots63.length,1);
 await poll(6,{type:'ready',value:false});await poll(7,{type:'start'});
 room=(await store.get(hw.code)).room;const bot=room.run.game.tanks.find(t=>t.id===a.id);assert.equal(E.botDifficulty67(room.run.game,bot),'hard');
});
