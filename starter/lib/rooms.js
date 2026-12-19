'use strict';
const crypto=require('node:crypto'),game=require('./game');
const token=()=>crypto.randomBytes(24).toString('base64url');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const code=()=>Array.from(crypto.randomBytes(6),n=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n%32]).join('');
const clone=x=>JSON.parse(JSON.stringify(x));
function service(store,{clock=Date.now}={}){
 const visible=(r,p)=>({code:r.code,host:r.host,id:p.id,players:r.players.map(({id,name,ready,seen})=>({id,name,ready,online:clock()-seen<12000})),game:r.game?game.view(clone(r.game),p.id):null,ack:p.seq});
 async function mutate(c,fn){
  if(!/^[A-Z2-9]{6}$/.test(c))fail('Invalid room code');
  for(let n=0;n<8;n++){const record=await store.get(c);if(!record)fail('Room expired',404);const r=record.room,result=fn(r);if(await store.save(c,record.rev,r))return result;await new Promise(r=>setTimeout(r,5+Math.random()*12))}
  fail('Room busy, retry',409)
 }
 const member=(r,b)=>{const p=r.players.find(p=>p.resume===b.token);if(!p)fail('Invalid token',401);return p};
 const add=(r,b)=>{if(r.game||r.players.length>=8)fail('Room has started or is full',409);const p={id:token(),resume:token(),name:String(b.name||'Player').trim().slice(0,20),ready:false,seen:clock(),lastAction:0,seq:0};r.players.push(p);return p};
 async function handle(b,clientKey){
  if(b.op==='create'||b.op==='join'){
   if(!await store.limit(clientKey))fail('Too many attempts',429);
   if(b.op==='create'){for(let i=0;i<8;i++){const r={code:code(),players:[],game:null},p=add(r,b);r.host=p.id;if(await store.create(r))return{...visible(r,p),token:p.resume}}fail('Unable to create room',503)}
   return mutate(String(b.code).toUpperCase(),r=>{const p=b.token?member(r,b):add(r,b);p.seen=clock();return{...visible(r,p),token:p.resume}})
  }
  if(b.op!=='poll'&&b.op!=='action')fail('Unsupported request');
  return mutate(String(b.code).toUpperCase(),r=>{
   const p=member(r,b);p.seen=clock();
   if(b.op==='action'){
    if(!Number.isSafeInteger(b.seq)||b.seq<1)fail('Invalid action sequence');
    if(b.seq>p.seq){
     if(clock()-p.lastAction<100)fail('Slow down',429);
     if(b.action==='ready'&&!r.game)p.ready=!p.ready;
     else if(b.action==='start'){if(p.id!==r.host)fail('Host only',403);if(!r.game&&r.players.every(p=>p.ready&&clock()-p.seen<12000))r.game=game.start(r.players);else if(!r.game)fail('Everyone must be ready')}
     else if(r.game)game.act(r.game,p.id,b.action);
     p.lastAction=clock();p.seq=b.seq;
    }
   }
   return {...visible(r,p),ack:p.seq}
  })
 }
 return {handle};
}
module.exports={service};
