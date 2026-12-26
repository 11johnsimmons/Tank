'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),E=require('../lib/engine'),S=require('../lib/session'),L=require('../lib/campaign.json');
const players=[{id:'left',name:'Rev5',team:'blue',color:'#ffffff',secondary:'#226655'},{id:'right',name:'Rival',team:'red',color:'#aa4444',secondary:'#222222'}];
const cfg={mode:'team',teamMode:'ctf',battlefield:'junction',manualBots63:true,maxPlayers:8};
test('briefings exist for every game mode and the actual battlefield is shown during opening',()=>{
 for(const mode of ['campaign','classic','survival','team','ffa','custom']){
  const r=S.start(L,players,{...cfg,mode,customRule:'team'},E.arena());
  assert.equal(S.state(r,'left').briefing69.sourceMode,mode);
  S.launch(r);const state=S.state(r,'left');assert.equal(state.briefing69.name,r.game.name);assert.equal(state.matchSummary69,null);
 }
});
test('team score and played roster are frozen before the next intermission',()=>{
 const r=S.start(L,players,cfg);S.launch(r);r.countdown=0;
 r.game.battle62.score={blue:3,red:1};r.game.tanks[0].stats.captures69=3;E.step(r.game,{});S.tick(r,{});
 const a=S.state(r,'right');assert.equal(a.phase,'intermission');assert.equal(a.matchSummary69.round,1);assert.equal(a.briefing69.round,2);
 assert.equal(a.matchSummary69.winner,'blue');assert.deepEqual(a.matchSummary69.score,{blue:3,red:1});
 assert.equal(a.matchSummary69.players.find(p=>p.id==='left').stats.captures69,3);
 r.players[0].color='#000000';assert.equal(S.state(r,'left').matchSummary69.players[0].color,'#ffffff');
 assert.equal(r.countdown,20);
});
test('capture and return events increment the responsible tank only',()=>{
 const g=E.create(E.arena(),players,cfg,1),a=g.tanks.find(t=>t.id==='left'),b=g.battle62;
 b.flags.red.carrier=a.id;Object.assign(a,b.flags.blue.home);E.step(g,{});
 assert.equal(a.stats.captures69,1);assert.equal(b.score.blue,1);
 Object.assign(b.flags.blue,{x:a.x,y:a.y,carrier:null,returnAt:g.t+10});E.step(g,{});
 assert.equal(a.stats.returns69,1);assert.equal(g.tanks.find(t=>t.id==='right').stats.returns69,undefined);
});
test('winning banner picks a contrasting accent for a white hull and uses readable text',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8'),ctx={};
 const fn=vm.runInNewContext(source.slice(source.indexOf('function palette69'),source.indexOf('function missionObjectives69'))+'palette69',ctx);
 assert.equal(fn({color:'#ffffff',secondary:'#226655'}).bg,'#226655');assert.equal(fn({color:'#ffffff',secondary:'#226655'}).fg,'#ffffff');
 assert.equal(fn({color:'#ffdd00'}).fg,'#111713');assert.equal(fn({color:'invalid'}).bg,'#376653');
});
test('search and destroy instructions differ for attackers and defenders',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8');
 const fn=vm.runInNewContext(source.slice(source.indexOf('function missionObjectives69'),source.indexOf('const briefingNames69'))+'missionObjectives69',{});
 assert.match(fn({mode:'team',teamMode:'snd',attack:'red'},'red')[0],/plant/i);
 assert.match(fn({mode:'team',teamMode:'snd',attack:'red'},'blue')[0],/defend/i);
});
test('briefing and round result rendering use correct viewer outcome and competitive roster',()=>{
 const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8'),nodes={};
 const $=id=>nodes[id]??={hidden:false,dataset:{},innerHTML:'',classList:{toggle(){}},querySelector:()=>null};
 const ctx={$,me:'right',online:false,local:null,paused:false,esc:s=>String(s),playerButton54:p=>p.name,readiness54:()=>'',window:{}};
 const render=vm.runInNewContext(source.slice(source.indexOf('function palette69'),source.indexOf('function syncUI'))+'matchScreen69',ctx);
 const r=S.start(L,[{...players[0],color:'#123456'},{...players[1]}],cfg);
 render(S.state(r,'right'));assert.match($('matchScreen69').innerHTML,/CAPTURE|Capture the Flag/);assert.match($('matchScreen69').innerHTML,/teamGrid69/);
 S.launch(r);render(S.state(r,'right'));assert.equal($('opening69').hidden,false);
 r.countdown=0;r.game.battle62.score={blue:3,red:1};E.step(r.game,{});S.tick(r,{});render(S.state(r,'right'));
 assert.equal($('opening69').hidden,true);assert.match($('matchScreen69').innerHTML,/DEFEAT/);assert.match($('matchScreen69').innerHTML,/Team Rev5 WINS/);assert.match($('matchScreen69').innerHTML,/--team69:#123456/);assert.match($('matchScreen69').innerHTML,/Captures/);
});
