'use strict';
const I=require('./intermission');
const E=require('./engine'),S=require('./session'),campaign=require('./campaign.json'),classic=require('./classic.json');
const crypto=require('node:crypto'),{random,str,clamp,cleanProfile,cleanConfig,cleanInput}=require('./validate');
global.window={CLASSIC40:classic};
const P=require('./online-pause');
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const err=(message,status=400)=>Object.assign(Error(message),{status});
const codeOf=x=>str(x,6).toUpperCase();
const present=(p,now)=>!p.left&&now-p.seenAt<12000;
const teamRoom63=r=>r.cfg.mode==='team'||r.cfg.mode==='custom'&&r.cfg.customRule==='team';
const roomLimit63=r=>Math.min(r.cfg.maxPlayers,r.custom?.playerSpawnSlots.length||Infinity,r.run?.custom?.playerSpawnSlots.length||Infinity);
const memberPlayers=(r,now)=>r.members.map(p=>({...p.profile,id:p.id,connected:present(p,now),...(teamRoom63(r)?{team:p.side57||null,teamSince:p.since57}: {})})).concat((r.bots63||[]).map(b=>({...b,connected:true})));
function teams57(r,now){
 const players=memberPlayers(r,now).filter(p=>p.connected);
 const cap=Math.ceil((r.cfg.manualBots63?roomLimit63(r):players.length)/2);
 for(const team of ['blue','red']){
  const side=players.filter(p=>p.team===team).sort((a,b)=>a.teamSince-b.teamSince);
  for(const q of side.slice(cap)){
   q.team=null;const member=r.members.find(p=>p.id===q.id);if(member)member.side57=null;
  }
 }
 return {players,cap};
}
function lobbyRoster57(r,now){
 if(!teamRoom63(r))return E.rosterFor(memberPlayers(r,now),r.cfg);
 const {players}=teams57(r,now);
 if(players.some(p=>!p.team)){
  const selected=E.rosterFor(players.filter(p=>p.team),{...r.cfg,aiTeammates:0,manualBots63:true});
  return players.map(p=>selected.find(q=>q.id===p.id)||p);
 }
 return E.rosterFor(players,r.cfg);
}
function syncSeats57(r,now){
 if(!r.run||r.run.phase!=='intermission')return;
 const live=teamRoom63(r)?teams57(r,now).players:memberPlayers(r,now).filter(p=>p.connected);
 if(!live.length)return;
 r.run.players=live;
 for(const p of live){
  r.run.armor[p.id]??={value:2,max:4};
  if(teamRoom63(r)&&!p.team)r.run.ready[p.id]=true;
 }
}
const allReady=(r,now)=>r.members.filter(p=>present(p,now)).length>0&&r.members.filter(p=>present(p,now)).every(p=>!(r.run?.ready||r.ready)[p.id]);
const policies64=['locked','open','code','approval'];
const policy64=r=>policies64.includes(r.joinPolicy64)?r.joinPolicy64:'code';
function requestList64(r,now){return (r.joinRequests64||[]).filter(q=>q.expires>now&&q.status==='pending').map(({id,name})=>({id,name}));}
function listing64(r,now){
 if(policy64(r)!=='open'||r.run&&r.run.phase!=='intermission'||r.run?.complete||r.members.length+(r.bots63||[]).length>=roomLimit63(r))return null;
 const host=r.members.find(p=>p.id===r.host&&present(p,now));if(!host)return null;
 return {code:r.code,name:host.profile.name,mode:r.cfg.mode,teamMode:r.cfg.teamMode,players:r.members.filter(p=>present(p,now)).length+(r.bots63||[]).length,capacity:roomLimit63(r)};
}
function joinGate64(r,b,now){
 if(b.type==='create'||b.token&&r.members.some(q=>q.resume===b.token))return null;
 if(b.resumeOnly)throw err('Saved seat unavailable. Check the lobby code.');
 if(policy64(r)==='locked')throw err('This lobby is locked to new guests.',403);
 if(b.publicJoin64&&policy64(r)!=='open')throw err('This lobby is no longer open to public joining.',403);
 if(r.run&&(r.run.phase!=='intermission'||r.run.complete))throw err('Match already started. Join during intermission.');
 if(r.members.length+(r.bots63||[]).length>=roomLimit63(r))throw err('Lobby is full.');
 if(policy64(r)!=='approval')return null;
 const requests=r.joinRequests64=(r.joinRequests64||[]).filter(q=>q.expires>now);
 let q=requests.find(q=>q.secret===b.requestToken64);
 if(q?.status==='denied')throw err('The host declined your join request.',403);
 if(q?.status==='approved'){r.joinRequests64=requests.filter(a=>a!==q);return null;}
 if(!q){
  if(requests.length>=16)throw err('Too many pending requests. Try again later.',429);
  q={id:random(9),secret:random(),name:cleanProfile(b.profile||{}).name,status:'pending',expires:now+120000};requests.push(q);
 }
 return {type:'joinPending64',requestToken64:q.secret,message:'Waiting for the host to accept your join request.'};
}
const lobby=(r,now)=>({type:'lobby',...P.metadata(r,r.members),cfg:r.cfg,joinPolicy64:policy64(r),joinRequests64:requestList64(r,now),ready:r.run?.ready||r.ready,players:lobbyRoster57(r,now)});
function state(r,p,now,frame){const v={...S.state(r.run,p.id,frame),...I.details(r,p,r.members),...P.metadata(r,r.members)};// Never serialize the recursive checkpoint tree or its historical totals into every frame.
 if(r.run.phase==='intermission'){v.joinPolicy64=policy64(r);v.joinRequests64=requestList64(r,now);if(teamRoom63(r)||r.cfg.manualBots63)v.players=lobbyRoster57(r,now);v.cfg=r.cfg;}
 if(v.checkpoint)v.checkpoint={round:v.checkpoint.round,number:v.checkpoint.number,failures:v.checkpoint.failures};
 v.players=v.players.map(q=>({...q,connected:q.ai||r.members.some(m=>m.id===q.id&&present(m,now))}));return {type:'state',state:v}}
function storeRun(r){if(r.run){delete r.run.levels;delete r.run.review42;delete r.run.pristine40;delete r.run.roundStart33}}
function loadRun(r){if(r.run)r.run.levels=campaign;return r}
function addEvent(r,event,recipients=null){r.seq++;r.events.push({seq:r.seq,event,recipients});if(r.events.length>40)r.events.shift()}
function packets(r,p,now,cursor=0,frame){
 const out=[...r.events.filter(x=>x.seq>cursor&&(!x.recipients||x.recipients.includes(p.id))).map(x=>x.event)];
 // Lobby only before a game, or when joining a game so the host controls are known.
 if(!r.run)out.unshift(lobby(r,now));else out.push(state(r,p,now,frame));
 return {packets:out,cursor:r.seq,phase:r.paused?'paused':r.run?.phase||'lobby'};
}
// Convert a client's visible-floor cursor to an angle using the actual server tank position.
function aimInput(run,id,input){
 if(!run?.game||!Number.isFinite(input.aimX)||!Number.isFinite(input.aimY))return input;
 const g=run.game,t=g.tanks.find(t=>t.id===id);
 if(!t)return input;
 const stride=g.floorStride||g.w,f=Math.floor(t.x/stride);
 if(input.aimFloor!==f)return input;
 const x=input.aimX+f*stride-t.x,y=input.aimY-t.y;
 return Math.hypot(x,y)>.05?{...input,aim:Math.atan2(y,x)}:input;
}
function advance(r,now){
 if(!r.run)return;
 const delta=Math.max(0,now-r.clock);
 // A paused or abandoned room never simulates hours of catch-up.
 const dt=Math.min(500,delta);r.clock=now;
 if(r.paused){r.carry=0;return;}
 r.carry=(r.carry||0)+dt/1000;
 if(!r.members.some(p=>present(p,now))){r.carry=0;return}
 syncSeats57(r,now);
 if(r.run.phase==='intermission'&&policy64(r)==='approval'&&requestList64(r,now).length){r.run.countdown=5;r.carry=0;return;}
 if(r.run.phase==='intermission')for(const p of r.members)if(!present(p,now))delete r.run.ready[p.id];
 let steps=0;
 while(r.carry+1e-9>=E.DT&&steps<30){
  const inputs=Object.fromEntries(r.members.map(p=>{
   let input=present(p,now)&&now-p.inputAt<=500?p.input:{};
   if(p.trigger){
    if(present(p,now)&&r.run.phase==='playing'&&r.run.countdown<=0){
     const {fire,mine}=p.trigger;
     if(fire&&now-fire.at<=500)input={...input,...fire.input,fire:true};
     if(mine&&now-mine.at<=500)input={...input,mine:true};
    }
    p.trigger=null;
   }
   return [p.id,aimInput(r.run,p.id,input)];
  }));
  S.tick(r.run,inputs);r.carry-=E.DT;steps++;
 }
 if(r.run.countdown<=0||r.run.phase!=='playing')r.resuming=false;
}
function apply(r,p,m,now){
 const run=r.run,host=p.id===r.host;
 if(!m||typeof m.type!=='string')throw err('Invalid message.');
 const deny=()=>{throw err('Only the host can perform that action.',403)};
 switch(m.type){
 case 'side57':{
  if(!teamRoom63(r)||run&&run.phase!=='intermission'||![null,'blue','red'].includes(m.side))throw err('Team selection unavailable.');
  const {players,cap}=teams57(r,now);
  if(m.side===p.side57)break;
  if(m.side&&players.filter(q=>q.team===m.side).length>=cap)throw err('That team is full.');
  p.side57=m.side;p.since57=r.sideOrder57=(r.sideOrder57||0)+1;
  if(run){run.ready[p.id]=!m.side;run.countdown=5;syncSeats57(r,now)}
  break;
 }
 case 'settings64':{
  if(!host)deny();
  if(run)throw err('Change match settings before starting.');
  const old=r.cfg,mapped=cleanConfig({...old,...m.cfg,mode:old.mode,customRule:old.customRule,startRound:old.startRound,campaignName:old.campaignName,botDifficulties67:old.botDifficulties67});
  if(mapped.maxPlayers>roomLimit63({...r,cfg:mapped}))mapped.maxPlayers=roomLimit63({...r,cfg:mapped});
  if(mapped.maxPlayers<r.members.length+(r.bots63||[]).length)throw err('Capacity cannot be below occupied seats.');
  if(old.manualBots63){mapped.manualBots63=true;mapped.aiTeammates=0;if(teamRoom63(r)&&['blue','red'].some(side=>memberPlayers(r,now).filter(q=>q.team===side).length>Math.ceil(mapped.maxPlayers/2)))throw err('Capacity is too small for the current teams.');}
  r.cfg=mapped;break;
 }
 case 'policy64':{
  if(!host)deny();
  if(run&&run.phase!=='intermission')throw err('Change lobby access before starting or during intermission.');
  if(!policies64.includes(m.policy))throw err('Invalid lobby access setting.');
  if(policy64(r)!==m.policy)r.joinRequests64=[];
  r.joinPolicy64=m.policy;break;
 }
 case 'approval64':{
  if(!host)deny();
  if(policy64(r)!=='approval')throw err('Host approval is not enabled.');
  const q=(r.joinRequests64||[]).find(q=>q.id===m.id&&q.status==='pending'&&q.expires>now);
  if(!q)throw err('Join request expired.');
  q.status=m.accept===true?'approved':'denied';break;
 }
 case 'bot63':{
  if(!host)deny();
  if(run)throw err('Change bots in the lobby before starting.');
  const team=teamRoom63(r),side=team?m.side:null;
  if(m.op==='difficulty'){
   if(!lobbyRoster57(r,now).some(q=>q.ai&&q.id===m.id))throw err('Unknown lobby bot.');
   if(!E.setBotDifficulty67(r.cfg,m.id,m.difficulty))throw err('Invalid bot difficulty.');
   break;
  }
  if(m.op==='add'){
   if(team&&!['blue','red'].includes(side))throw err('Choose a bot team.');
   if(r.members.length+(r.bots63||[]).length>=roomLimit63(r))throw err('Lobby is full.');
   if(team&&memberPlayers(r,now).filter(q=>q.team===side).length>=Math.ceil(roomLimit63(r)/2))throw err('That team is full.');
   if(m.difficulty!=null&&m.difficulty!=='match'&&!E.BOT_DIFFICULTIES67.includes(m.difficulty))throw err('Invalid bot difficulty.');
   const index=r.botSeq63=(r.botSeq63||0)+1;
   const color=side==='red'?'#b94d48':'#347fc5';
   (r.bots63??=[]).push({id:'lobby-bot-'+index,name:'Bot '+index,nick:'Bot '+index,ai:true,manualBot63:true,team:side,teamSince:1000000+index,color,secondary:'#242824',pattern:'stripe'});
   E.setBotDifficulty67(r.cfg,'lobby-bot-'+index,m.difficulty||'match');
  }else if(m.op==='remove'){
   if(!(r.bots63||[]).some(q=>q.id===m.id))throw err('Unknown lobby bot.');
   r.bots63=r.bots63.filter(q=>q.id!==m.id);E.setBotDifficulty67(r.cfg,m.id,'match');if(run)delete run.ready[m.id];
  }else throw err('Invalid bot action.');
  r.cfg.manualBots63=true;r.cfg.aiTeammates=0;
  if(run){run.cfg.manualBots63=true;run.cfg.aiTeammates=0;run.countdown=5;syncSeats57(r,now);}
  break;
 }
 case 'role': case 'prepare': case 'dismiss': I.handle(r,p,m,r.members,q=>present(q,now),deny);break;
 case 'transferHost':{
  if(!host)deny();
  if(run&&run.phase!=='intermission')throw err('Change hosts in the lobby or intermission.');
  const next=r.members.find(q=>q.id===m.id&&q.id!==p.id&&present(q,now));
  if(!next)throw err('Choose a connected player.');
  r.host=r.preferredHost=next.id;
  next.coHost=false;p.coHost=false;
  break;
 }
 case 'coHost': P.assign(r,r.members,p,m);break;
      case 'pause':if(!host&&!p.coHost)deny();if(P.pauseRoom(r,r.members,true,p)){r.clock=now;r.carry=0}break;
 case 'resume':if(!host&&!p.coHost)deny();if(P.pauseRoom(r,r.members,false)){r.clock=now;r.carry=0}break;
 case 'trigger':if(run?.phase==='playing'&&!r.paused&&run.countdown<=0&&['fire','mine'].includes(m.kind)){
  const i=cleanInput(m.input||{});const shot={};for(const k of ['aim','aimX','aimY','aimFloor'])if(i[k]!==undefined)shot[k]=i[k];
  // Coalesce repeated edges of one kind, never overwrite a simultaneous bomb with a shot.
  (p.trigger??={})[m.kind]={input:shot,at:now};
 }break;
 case 'build':{
  if(!host)deny();
  if(run?.cfg.mode!=='survival'||run.phase!=='build'||r.paused||run.round!==m.round)throw err('This build phase has ended.');
  let ok=false;
  switch(m.op){
   case 'place':ok=S.placeBlock(run,m.x,m.y,m.block);break;
   case 'expand':ok=S.expandBuild(run,m.horizontal,m.vertical);break;
   case 'undo':ok=S.undoBuild(run);break;
   case 'move':ok=typeof m.id==='string'&&S.moveBlock(run,m.id,m.x,m.y);break;
   case 'submit':
    ok=S.submitBuild(run);
    if(ok)run.ready={};
    break;
  }
  if(!ok)throw err('Invalid build action. Check the remaining blocks, occupied squares and open paths.');
  if(run.buildUndo.length>32)run.buildUndo.shift();
  break;
 }
 case 'ready':if(run&&teamRoom63(r)&&!p.side57)break;if(!run||run.phase==='intermission'){(run?.ready||r.ready)[p.id]=m.value===true;if(run)run.countdown=5}break;
 case 'start':if(!host)deny();if(run)break;
 if(teamRoom63(r)&&teams57(r,now).players.some(p=>!p.team))throw err('Everyone must choose a team.');
 if(teamRoom63(r)&&r.cfg.manualBots63&&!['blue','red'].every(side=>teams57(r,now).players.some(q=>q.team===side)))throw err('Add at least one player or bot to each team.');
 if(!allReady(r,now))throw err('Everyone must be ready before starting.');r.members=r.members.filter(q=>present(q,now));r.run=S.start(campaign,memberPlayers(r,now),r.cfg,r.custom);delete r.custom;require('./progress').apply(r.run,r.saved);delete r.saved;r.run.onlineMatch=true;r.run.ready={};S.launch(r.run);r.clock=now;r.carry=0;break;
 case 'skip':
  if(!host)deny();
  if(r.paused||run?.phase!=='intermission'||run.complete||m.round!=null&&m.round!==run.round)break;
  syncSeats57(r,now);
  if(policy64(r)==='approval'&&requestList64(r,now).length)throw err('Accept or decline pending join requests first.');
  if(!allReady(r,now)||teamRoom63(r)&&teams57(r,now).players.some(q=>!q.team))throw err('Wait for everyone to choose a team and ready up.');
  // Manual start skips only the intermission. Keep the normal aim countdown.
  run.ready={};
  S.confirmIntermission(run);
  S.launch(run);
  r.clock=now;r.carry=0;
  break;
 case 'checkpoint':if(!host)deny();if(run?.phase==='intermission')S.setCheckpoint(run);break;
 case 'skipBonus':if(!host)deny();if(!r.paused&&run)S.skipBonus(run);break;
 case 'chat':{const text=str(m.text,240);if(text)addEvent(r,{type:'chat',name:p.profile.name,text});break;}
 case 'ping':if(!r.paused&&run?.phase==='playing'){const t=run.game.tanks.find(t=>t.id===p.id);if(t){const v=E.view(run.game,p.id);const to=r.members.filter(q=>{const a=run.game.tanks.find(t=>t.id===q.id);return q.id!==p.id&&a?.team===t.team&&Math.floor(a.x/run.game.floorStride)===Math.floor(t.x/run.game.floorStride)}).map(q=>q.id);addEvent(r,{type:'ping',name:p.profile.name,x:clamp(m.x,0,v.w,0),y:clamp(m.y,0,v.h,0)},to)}}break;
 default:throw err('Unsupported command in this beta.');
 }
}
function addMember(r,b,now,checked=false){
 if(!checked){const pending=joinGate64(r,b,now);if(pending)throw err(pending.message,403);}
 let p=b.token&&r.members.find(q=>q.resume===b.token);
 if(!p&&b.resumeOnly)throw err('Saved seat unavailable. Check the lobby code.');
 if(!p){if(r.run&&(r.run.phase!=='intermission'||r.run.complete))throw err('Match already started. Join during intermission. Existing players can reconnect.');if(r.members.length+(r.bots63||[]).length>=roomLimit63(r))throw err('Lobby is full.');p={id:'p-'+random(9),profile:cleanProfile(b.profile||{}),resume:random(),input:{},inputAt:0,actions:0};r.members.push(p);r.ready[p.id]=true;P.admit(r,p);}
 if(r.run?.phase==='intermission'&&b.token===p.resume&&!present(p,now)){
  r.run.ready[p.id]=false;
 }
 p.connection=random();p.seenAt=now;p.left=false;p.input={};p.inputAt=0;p.trigger=null;p.actions=0;p.lastPoll=0;
 P.updateHost(r,r.members,q=>present(q,now));return p;
}
const welcome=(r,p,now)=>({connection:r.code+'.'+p.connection,packets:[{type:'welcome',id:p.id,code:r.code,token:p.resume},...(r.run?[lobby(r,now)]:[]),...packets(r,p,now,Math.max(0,r.seq-30)).packets],cursor:r.seq,phase:r.paused?'paused':r.run?.phase||'lobby'});
function service(store,{clock=Date.now}={}){
 async function mutate(code,fn){
  for(let i=0;i<8;i++){
   const data=await store.get(code);if(!data)throw err('Lobby code not found or expired. Create or rejoin a lobby.',404);
   const r=loadRun(data.room),now=clock(),output=fn(r,now);storeRun(r);
   if(await store.save(code,data.rev,r))return output;
   await new Promise(resolve=>setTimeout(resolve,5+Math.random()*12));
  }
  throw err('Lobby is busy. Retrying…',409);
 }
 async function connect(b,clientKey){
  if(!await store.limit(clientKey))throw err('Too many lobby attempts. Try again in a minute.',429);
  if(b.type==='create'){
   const cfg=cleanConfig(b.cfg||{});
    const custom=cfg.mode==='custom'?require('./custom-arena')(b.custom,cfg):null;
    const saved=cfg.mode==='campaign'?require('./campaign-transfer').clean(b.progress,cfg.startRound,campaign.length):null;
    if(cfg.mode==='campaign'&&!require('./campaign-transfer').canStart66(cfg.startRound,b.campaignHighest66,saved,campaign.length))throw err('Mission locked. Complete the preceding campaign missions first.');
   for(let n=0;n<8;n++){
    const now=clock(),code=Array.from(crypto.randomBytes(6),v=>alphabet[v%alphabet.length]).join('');
    const r={code,cfg,saved,custom,joinPolicy64:policies64.includes(b.joinPolicy64)?b.joinPolicy64:'code',host:null,members:[],ready:{},seq:0,events:[],run:null,clock:now,carry:0};
    const p=addMember(r,b,now);
    if(await store.create(r))return welcome(r,p,now);
   }
   throw err('Could not create a lobby. Try again.',503);
  }
  if(b.type==='join')return mutate(codeOf(b.code),(r,now)=>{advance(r,now);const pending=joinGate64(r,b,now);if(pending)return {pending:true,packets:[pending]};const p=addMember(r,b,now,true);return welcome(r,p,now)});
  throw err('Invalid connection request.');
 }
 function auth(r,connection){const p=r.members.find(q=>q.connection===connection&&!q.left);if(!p)throw err('Connection expired. Return home and rejoin the lobby.',401);return p}
 async function poll(b){
  const [code,connection]=str(b.connection,100).split('.');
  if(!/^[A-Z2-9]{6}$/.test(code)||!connection)throw err('Invalid connection.',401);
  return mutate(code,(r,now)=>{
   const p=auth(r,connection);if(now-p.lastPoll<80)throw err('Please wait before sending another update.',429);
   p.seenAt=now;P.updateHost(r,r.members,q=>present(q,now));advance(r,now);p.lastPoll=now;
   if(b.input&&r.run?.phase==='playing'&&!r.paused){p.input=cleanInput(b.input);p.inputAt=now;}
   const errors=[];for(const a of Array.isArray(b.actions)?b.actions.slice(0,8):[]){
    if(!Number.isSafeInteger(a?.id)||a.id<=p.actions)continue;
    try{apply(r,p,a.message,now)}catch(e){errors.push({type:'error',message:e.message})}
    p.actions=a.id;
   }
   const cursor=Number.isSafeInteger(b.cursor)?Math.min(Math.max(0,b.cursor),r.seq):0;
   const result=packets(r,p,now,cursor);result.packets.unshift(...errors);result.ack=p.actions;return result;
  });
 }
 async function disconnect(b){
  const [code,connection]=str(b.connection,100).split('.');
  if(!code||!connection)return {ok:true};
  try{await mutate(code,(r,now)=>{const p=auth(r,connection);p.left=true;p.input={};p.inputAt=0;if(!r.run){r.members=r.members.filter(q=>q!==p);delete r.ready[p.id]}else (r.run?.ready||r.ready)[p.id]=true;P.updateHost(r,r.members,q=>present(q,now));return {ok:true}})}catch(e){if(e.status!==401&&e.status!==404)throw e}
  return {ok:true};
 }
 return {connect,poll,disconnect};
}
module.exports={service,advance,aimInput,apply,addMember,packets,lobby,state,present,storeRun,loadRun,memberPlayers,joinGate64,listing64,policy64,policies64};
