'use strict';
const {random,cleanInput,str,cleanConfig}=require('./validate'),crypto=require('node:crypto');
const R=require('./rooms'),P=require('./online-pause'),{LEASE}=require('./realtime-bus');
const progress=require('./progress');
const Wire=require('./wire');
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SNAPSHOT_MS=50, IDLE_MS=30000, HEARTBEAT_MS=2000;
const safeCode=c=>/^[A-Z2-9]{6}$/.test(c);
const checkpoint=r=>{const copy={...r,run:r.run?{...r.run}:null};R.storeRun(copy);return copy};
function delta(previous,next){
 const changed={};for(const k of Object.keys(next)){if(k==='view')continue;if(JSON.stringify(previous[k])!==JSON.stringify(next[k]))changed[k]=next[k]}
 for(const k of Object.keys(previous))if(k!=='view'&&!(k in next))changed[k]=null;
 if(!previous.view||!next.view){if(previous.view!==next.view)changed.view=next.view;}
 else{
  const view={};for(const k of Object.keys(next.view))if(JSON.stringify(previous.view[k])!==JSON.stringify(next.view[k]))view[k]=next.view[k];
  for(const k of Object.keys(previous.view))if(!(k in next.view))view[k]=null;
  changed.viewDelta=view;
 }
 return changed;
}
function createHub(bus,{clock=Date.now,manual=false}={}){
 const node=random(12),rooms=new Map(),peers=new Map();let stopped=false,initialized=false,startPromise;
 function start(){return startPromise||=bus.start(node,receive).then(()=>{initialized=true}).catch(e=>{startPromise=null;throw e})}
 // An instance owns room physics while its fenced Redis lease is valid. No Redis calls on local movement/tick.
 function own(r,now){R.loadRun(r);r.clock=now;r.carry=0;for(const p of r.members){p.input={};p.inputAt=0;p.trigger=null;p.seenAt=0}
  const item={r,routes:new Map(),deadline:now+LEASE,lastSave:0,lastPush:0,lastActive:now,saving:false};rooms.set(r.code,item);return item;
 }
 function direct(peer,packet){if(!peer||peer.socket.readyState!==1)return;
  if(peer.socket.bufferedAmount>256*1024){peer.socket.close(1013,'Slow connection');return}
  peer.socket.send(JSON.stringify(packet));
 }
 // Keep reliable commands and lobby messages flowing. Deltas require an
 // unbroken baseline, so discard a congested chain until a full frame arrives.
 function relayFrame(peer,packet){
  if(packet.type==='delta'||packet.type==='state'){
   if(peer.socket.bufferedAmount>16384){peer.needsFrame=true;return}
   if(packet.type==='state')peer.needsFrame=false;
   else if(peer.needsFrame)return;
  }
  direct(peer,packet);
 }
 function routeSend(route,packet){if(route.node===node){const peer=peers.get(route.peer);if(peer&&(packet.type==='joinPending64'||packet.joinDenied64))peer.code=null;direct(peer,packet);return}return bus.send(route.node,{kind:'out',peer:route.peer,packet}).catch(()=>{});}
 function routeClose(route,replaced=false){if(route.node===node)peers.get(route.peer)?.socket.close(replaced?4001:1012,replaced?'Seat moved':'Reconnect');else bus.send(route.node,{kind:'close',peer:route.peer,replaced}).catch(()=>{})}
 function error(route,message){routeSend(route,{type:'error',message});}
 function valid(item,now=clock()){return item&&item.deadline>now;}
 function evict(item){if(rooms.get(item.r.code)!==item)return;rooms.delete(item.r.code);for(const route of item.routes.values())routeClose(route);}
 async function archive(item){
  if(!bus.archive)return;
  const entry=progress.capture(item.r);
  if(!entry)return;
  const signature=JSON.stringify(entry);
  if(signature===item.archived)return;
  await bus.archive(entry.id,entry.data);
  item.archived=signature;
  const route=item.routes.get(item.r.creatorId);
  if(route)routeSend(route,{type:'campaignSaved',round:entry.data.round});
 }
 async function save(item){if(item.saving||!valid(item))return;item.saving=true;const started=clock();item.lastSave=started;
  try{const ok=await bus.save(item.r.code,node,checkpoint(item.r));if(!ok){evict(item);return}item.deadline=started+LEASE;await bus.publishLobby?.(item.r.code,R.listing64(item.r,clock()));await archive(item)}
  catch{if(!valid(item))evict(item)}
  finally{item.saving=false}
 }
 function sendState(item,now,force=false,onlyId=null){
  const {r}=item,batches=new Map();
  // One synchronous broadcast. Only public terrain is shared, never player views.
  const terrain=new Map(),diffs=new Map(),frame={rows:new Map(),sight:new Map()};
  // Multiple connections on the same relay share a single Redis publish.
  function deliver(route,packet){
   if(route.node===node)return direct(peers.get(route.peer),packet);
   if(!route.compact)return routeSend(route,packet);
   if(!batches.has(route.node))batches.set(route.node,[]);
   batches.get(route.node).push({peer:route.peer,packet});
  }
  for(const p of r.members){
   if(onlyId&&p.id!==onlyId)continue;
   const route=item.routes.get(p.id);if(!route)continue;
   // Keep the last delivered baseline and event cursor until the socket drains.
   if(route.node===node&&peers.get(route.peer)?.socket.bufferedAmount>16384){
    // Do not send a large resync response into the same full queue.
    if(force)route.pendingFull=true;
    continue;
   }
   const result=R.packets(r,p,now,route.cursor||0,frame);route.cursor=result.cursor;
   for(const packet of result.packets){
    if(packet.type==='state'){
     const next={...packet.state,ackInput:p.inputSeq||0},prev=route.previous;
     const full=route.compact?Wire.snapshot(next,terrain):JSON.parse(JSON.stringify(next));
     const seq=route.seq+1;
     const reset=force||route.pendingFull||!prev||prev.phase!==full.phase||prev.onlinePaused!==full.onlinePaused||
       prev.round!==full.round||prev.view?.floor!==full.view?.floor;
     // Refresh during the last second of pre-round aim, before movement begins.
     const opening=full.phase==='playing'&&prev?.countdown>1&&full.countdown>0&&full.countdown<=1;
     const refresh=route.compact?(opening||now-route.lastFull>=5000):seq%20===0;
     let message;
     if(reset||refresh){
      message={type:'state',state:full,seq};route.lastFull=now;route.pendingFull=false;
     }else{
      const patch=route.compact?Wire.patch(prev,full,diffs):delta(prev,full);
      if(route.compact&&!Object.keys(patch).length)continue;
      message={type:'delta',base:route.seq,seq,patch};
     }
     route.previous=full;route.seq=seq;deliver(route,message);
    }else if(packet.type==='lobby'){
     const sig=JSON.stringify(packet);
     if(sig!==route.lobby){route.lobby=sig;deliver(route,packet)}
    }else deliver(route,packet);
   }
  }
  for(const [target,entries] of batches){
   if(entries.length===1)void bus.send(target,{kind:'out',...entries[0]}).catch(()=>{});
   else void bus.send(target,{kind:'batch',entries}).catch(()=>{});
  }
 }
 async function joinOwned(item,route,body){
  if(!valid(item))return routeClose(route);
  const {r}=item,now=clock();
  try{
   const existing=body.token&&r.members.find(q=>q.resume===body.token),old=existing&&item.routes.get(existing.id);
   const pending=R.joinGate64(r,body,now);if(pending){routeSend(route,pending);sendState(item,now);void save(item);return;}
   const p=R.addMember(r,body,now,true);
   if(old&&(old.node!==route.node||old.peer!==route.peer))routeClose(old,true);
   p.inputSeq=0;route.compact=body.wire===48;route.cursor=r.seq;route.seq=0;route.previous=null;route.lobby=null;item.routes.set(p.id,route);item.lastActive=now;
   // A reconnect starts with a fresh baseline, never stale controls.
   routeSend(route,{type:'welcome',id:p.id,code:r.code,token:p.resume,inMatch:!!r.run});
   if(r.run)routeSend(route,R.lobby(r,now));
   sendState(item,now,true,r.run?p.id:null);
   void save(item);
  }catch(e){routeSend(route,{type:'error',joinDenied64:true,message:e.message||'Could not join game.'});}
 }
 function handleOwned(item,route,m){
  if(!valid(item))return routeClose(route);
  const {r}=item,now=clock(),p=r.members.find(p=>{const q=item.routes.get(p.id);return q?.node===route.node&&q.peer===route.peer});
  if(!p){if(m.type!=='leave')routeClose(route);return;}
  item.lastActive=now;p.seenAt=now;
  if(m.type==='leave'){
   item.routes.delete(p.id);p.input={};p.inputAt=0;p.trigger=null;
   if(m.explicit){p.left=true;if(!r.run){r.members=r.members.filter(q=>q!==p);delete r.ready[p.id]}else r.run.ready[p.id]=true;P.updateHost(r,r.members,q=>R.present(q,now));}
   void save(item);sendState(item,now);return;
  }
  if(m.type==='ping47'){routeSend(route,{type:'pong47',at:m.at});return;}
  if(m.type==='heartbeat'){routeSend(route,{type:'heartbeat47'});return;}
  if(m.type==='resync'){
   const dest=item.routes.get(p.id);
   if(dest.lastResync==null||now-dest.lastResync>=250){dest.lastResync=now;sendState(item,now,true,p.id)}
   return;
  }
  if(m.type==='input'){
   if(r.run?.phase==='playing'&&!r.paused&&Number.isSafeInteger(m.seq)&&m.seq>p.inputSeq){p.input=cleanInput(m.input||{});p.inputAt=now;p.inputSeq=m.seq;}
   return;
  }
  if(m.type==='action'&&Number.isSafeInteger(m.id)&&m.id>0){
   if(m.id===p.actions+1){
    try{R.apply(r,p,m.message,now)}catch(e){error(route,e.message||'Command failed.')}
    p.actions=m.id;
    if(['side57','build','role','prepare','dismiss','coHost','transferHost','start','pause','resume','ready','checkpoint','skip','skipBonus','bot63','settings64','policy64','approval64'].includes(m.message?.type)){
     sendState(item,now,false);void save(item)
    }
   }
   routeSend(route,{type:'ack',id:p.actions});return;
  }
 }
 function receive(m){
  if(stopped||!m)return;
  if(m.kind==='batch'){for(const entry of m.entries)receive({kind:'out',...entry});return}
  if(m.kind==='out'){const p=peers.get(m.peer);if(p){p.lastIn=clock();if(m.packet.type==='joinPending64'||m.packet.joinDenied64)p.code=null;relayFrame(p,m.packet)}return}
  if(m.kind==='close'){peers.get(m.peer)?.socket.close(m.replaced?4001:1012,m.replaced?'Seat moved':'Reconnect');return}
  if(m.kind==='join'){const item=rooms.get(m.code);if(valid(item))void joinOwned(item,m.route,m.body);else routeClose(m.route);return}
  if(m.kind==='message'){handleOwned(rooms.get(m.code),m.route,m.message)}
 }
 async function connect(peer,m){
  if(peer.connecting||peer.code)return;peer.connecting=true;
  try{
   await start();
   const route={node,peer:peer.id};
   if(!await bus.limit(peer.ip))throw Error('Too many lobby attempts. Try again in a minute.');
   let code,owner;
   if(m.type==='create'){
    if(rooms.size>=100)throw Error('Server is busy. Try again later.');
    const cfg=cleanConfig(m.cfg||{});
    const custom=cfg.mode==='custom'?require('./custom-arena')(m.custom,cfg):null;
    let saved=cfg.mode==='campaign'?require('./campaign-transfer').clean(m.progress,cfg.startRound,require('./campaign.json').length):null;
    if(m.campaignKey&&cfg.mode==='campaign'){
     try{saved=await bus.progress(m.campaignKey)}catch{throw Error('Could not load campaign progress. Try again later.')}
     if(!saved)throw Error('Campaign save unavailable. Check the server or create a fresh lobby.');
     cfg.startRound=saved.round;
    }
    if(cfg.mode==='campaign'&&!require('./campaign-transfer').canStart66(cfg.startRound,m.campaignHighest66,saved,require('./campaign.json').length))throw Error('Mission locked. Complete the preceding campaign missions first.');
    for(let i=0;i<8;i++){
     const candidate=Array.from(crypto.randomBytes(6),v=>ALPHABET[v%ALPHABET.length]).join(''),now=clock(),r={code:candidate,cfg,saved,custom,joinPolicy64:R.policies64.includes(m.joinPolicy64)?m.joinPolicy64:'code',host:null,members:[],ready:{},seq:0,events:[],run:null,clock:now,carry:0};
     if(await bus.create(candidate,node,r)){own(r,now);code=candidate;break}
    }
    if(!code)throw Error('Unable to create lobby.');
    owner=node;
   }else{
    code=str(m.code,6).toUpperCase();if(!safeCode(code))throw Error('Enter a valid lobby code.');
    owner=await bus.owner(code);
    if(!owner){const recovered=await bus.claim(code,node);if(recovered){own(recovered,clock());owner=node}else owner=await bus.owner(code)}
    if(!owner)throw Error('Lobby not found or expired.');
   }
   if(peer.socket.readyState!==1)return;
   peer.code=code;peer.owner=owner;peer.lastIn=clock();
   const msg={kind:'join',code,route,body:m};
   if(owner===node)receive(msg);else await bus.send(owner,msg);
  }catch(e){direct(peer,{type:'error',message:e.message==='Game Redis connection unavailable.'?e.message:'Unable to connect: '+(e.message||'server unavailable')});peer.code=null}
  finally{peer.connecting=false}
 }
 function forward(peer,message){
  if(!peer.code)return;
  const msg={kind:'message',code:peer.code,route:{node,peer:peer.id},message};
  if(peer.owner===node)receive(msg);else bus.send(peer.owner,msg).catch(()=>{});
 }
 function attach(socket,ip='local'){
  const peer={id:random(12),socket,ip:crypto.createHash('sha256').update(ip).digest('hex').slice(0,24),lastIn:clock(),lastBeat:clock(),budget:100,budgetTime:clock()};
  peers.set(peer.id,peer);
  socket.on('message',(raw,isBinary)=>{
   if(isBinary||raw.length>131072||peer.code&&raw.length>32000)return socket.close(1009,'Invalid message');
   const now=clock();peer.budget=Math.min(100,peer.budget+(now-peer.budgetTime)*.065);peer.budgetTime=now;if(--peer.budget<0)return;
   let m;try{m=JSON.parse(raw.toString())}catch{return}if(!m||typeof m.type!=='string')return;
   if(m.type==='ping47'){if(peer.code)forward(peer,m);else direct(peer,{type:'pong47',at:m.at});return}
   if(m.type==='browse64'&&!peer.code){void start().then(async()=>{if(!await bus.limit(peer.ip))throw Error('Too many requests.');direct(peer,{type:'publicLobbies64',rooms:await bus.listLobbies?.()||[]});}).catch(e=>direct(peer,{type:'error',message:e.message}));return}
   if(m.type==='create'||m.type==='join'){if(raw.length>32000&&(m.type!=='create'||m.cfg?.mode!=='custom'))return socket.close(1009,'Invalid message');void connect(peer,m);return}
   if(['input','action','resync','leave','heartbeat'].includes(m.type)){if(m.type==='leave')m={type:'leave',explicit:true};forward(peer,m);}
  });
  socket.on('close',()=>{forward(peer,{type:'leave',explicit:false});peers.delete(peer.id)});
  socket.on('error',()=>{});
 }
 function step(){
  if(stopped||!initialized)return;const now=clock();
  for(const item of rooms.values()){
   if(!valid(item,now)){evict(item);continue}
   const {r}=item;
   for(const p of r.members)if(item.routes.has(p.id)&&!R.present(p,now)){const route=item.routes.get(p.id);item.routes.delete(p.id);routeClose(route);p.input={};p.inputAt=0;}
   P.updateHost(r,r.members,p=>R.present(p,now));
   if(!item.routes.size&&now-item.lastActive>IDLE_MS){rooms.delete(r.code);void bus.release(r.code,node);continue}
   if(item.routes.size)R.advance(r,now);
   const interval=r.run?.phase==='playing'&&!r.paused?SNAPSHOT_MS:r.run?200:750;
   if(now-item.lastPush>=interval){item.lastPush=now-((now-item.lastPush)%interval);sendState(item,now);}
   if(now-item.lastSave>=1500)void save(item);
  }
  for(const peer of peers.values()){
   if(!peer.code)continue;
   if(peer.needsFrame&&peer.socket.bufferedAmount<4096&&now>=(peer.nextFrameRequest||0)){
    peer.nextFrameRequest=now+350;forward(peer,{type:'resync'});
   }
   if(now-peer.lastBeat>=HEARTBEAT_MS){peer.lastBeat=now;forward(peer,{type:'heartbeat'});}
   if(peer.owner!==node&&now-peer.lastIn>7000)peer.socket.close(1012,'Reconnect');
  }
 }
 // Remote relays need a heartbeat even when lobby/state is unchanged.
 const timer=manual?null:setInterval(step,8);timer?.unref();
 async function close(){stopped=true;clearInterval(timer);for(const peer of peers.values())peer.socket.close(1012,'Reconnect');await Promise.allSettled([...rooms.values()].map(async i=>{if(await bus.save(i.r.code,node,checkpoint(i.r)))await archive(i);await bus.release(i.r.code,node)}));rooms.clear();bus.close()}
 return {node,rooms,peers,start,attach,step,close,receive};
}
module.exports={createHub,delta,SNAPSHOT_MS};
