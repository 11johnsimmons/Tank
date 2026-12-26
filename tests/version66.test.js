'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../lib/engine'),S=require('../lib/session'),T=require('../lib/campaign-transfer'),L=require('../lib/campaign.json');
const host={id:'local',name:'Rev5',color:'#223344',secondary:'#d4ccb0',pattern:'chevron',emblem:'star',emblemColorMode:'custom',emblemColor:'#bb0000'};
const manual=[{id:'local-bot-1',ai:true,manualBot63:true,color:'#347fc5',pattern:'stripe'},{id:'local-bot-2',ai:true,manualBot63:true,color:'#347fc5'}];
const fields=t=>[t.color,t.secondary,t.pattern,t.emblem,t.emblemColor];
test('automatic and manual campaign AI use inverse host colors, matching pattern, unique emblems across missions',()=>{
 for(const [players,cfg] of [[[host],{mode:'campaign',aiTeammates:2,maxPlayers:4}],[[host,...manual],{mode:'campaign',manualBots63:true,maxPlayers:4}]]){
  const r=S.start(L,players,cfg);S.launch(r);
  const bots=r.game.tanks.filter(t=>t.companion);assert.equal(bots.length,2);
  for(const b of bots){assert.equal(b.color,host.secondary);assert.equal(b.secondary,host.color);assert.equal(b.pattern,host.pattern);assert.notEqual(b.emblem,host.emblem);assert.equal(b.emblemColor,host.color);}
  assert.equal(new Set(bots.map(b=>b.emblem)).size,2);
  const before=bots.map(fields);r.round=2;S.launch(r);assert.deepEqual(r.game.tanks.filter(t=>t.companion).map(fields),before);
 }
});
test('manual bot campaign saves restore with current player design and preserve the bot seats',()=>{
 const r=S.start(L,[host,...manual],{mode:'campaign',manualBots63:true,maxPlayers:4});S.launch(r);
 const restored=S.restore(L,S.snapshot(r));assert.ok(restored);assert.equal(restored.players.length,3);
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const apply=vm.runInNewContext(source.slice(source.indexOf('function applyCampaignProfile'),source.indexOf("$('resumeCampaign').onclick"))+'applyCampaignProfile',{E});
 const changed={...host,color:'#111111',secondary:'#ffff90',pattern:'stripe',emblem:'star'};apply(restored,changed);
 for(const g of [restored.game,restored.roundStart33,restored.pristine40])for(const b of g.tanks.filter(t=>t.companion)){assert.equal(b.color,changed.secondary);assert.equal(b.secondary,changed.color);assert.equal(b.pattern,changed.pattern);assert.notEqual(b.emblem,'none');}
 assert.equal(restored.round,r.round);
});
test('team battle still uses team captain colors rather than inverse bot colors',()=>{
 const r=E.rosterFor([{...host,team:'blue'},{...manual[0],team:'blue'},{id:'red',team:'red',color:'#334455',secondary:'#447788'}],{mode:'team',manualBots63:true,maxPlayers:4});
 const b=r.find(p=>p.ai);assert.equal(b.color,host.color);assert.equal(b.secondary,host.secondary);
});
test('campaign unlock boundary honors individual slot progress, replay and legacy reached saves',()=>{
 assert.equal(T.unlockedMission66(0,null,100),1);
 assert.equal(T.unlockedMission66(9,null,100),10);
 assert.equal(T.canStart66(10,9,null,100),true);
 assert.equal(T.canStart66(11,9,null,100),false);
 assert.equal(T.unlockedMission66(0,{round:25,highest:0},100),25);
 assert.equal(T.unlockedMission66(0,{round:1,history:[{round:5,win:true},{round:90,bonus:true,win:true}]},100),6);
 assert.equal(T.unlockedMission66(100,null,100),100);
});
test('HTTP lobby also rejects a locked mission and accepts prior progress',async()=>{
 const {service}=require('../lib/rooms'),{createMemoryStore}=require('../lib/store'),svc=service(createMemoryStore());
 await assert.rejects(svc.connect({type:'create',cfg:{mode:'campaign',startRound:8}},'a'),/Mission locked/);
 const r=await svc.connect({type:'create',cfg:{mode:'campaign',startRound:8},campaignHighest66:7},'b');
 assert.ok(r.packets.some(p=>p.type==='welcome'));
});
test('mission picker disables locked options and refreshes after a campaign switch',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const select={options:[],value:'1',replaceChildren(...options){this.options=options;}};
 class Option{constructor(text,value){this.textContent=text;this.value=value;}}
 const ctx={CampaignTransfer:T,L:L.slice(0,10),highest36:0,Option,$:()=>select};
 vm.runInNewContext(source.slice(source.indexOf('function checkpointOptions()'),source.indexOf("checkpointOptions();\nconst CAMPAIGN_SAVE"))+'checkpointOptions()',ctx);
 assert.equal(select.options.filter(o=>!o.disabled).length,1);
 assert.match(select.options[1].textContent,/Locked/);
 vm.runInNewContext('highest36=4;checkpointOptions()',ctx);
 assert.equal(select.options.filter(o=>!o.disabled).length,5);
 select.value='5';
 vm.runInNewContext('highest36=0;checkpointOptions()',ctx);
 assert.equal(select.value,'1');
});
