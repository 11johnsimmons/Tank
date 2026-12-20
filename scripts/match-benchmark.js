// Local deterministic timing harness. No hosted requests, latency or browser work.
'use strict';
const {createHub}=require('../lib/realtime'),{memoryBus}=require('../lib/realtime-bus');
const {EventEmitter}=require('node:events'),assert=require('node:assert/strict');
async function match(n){
 let now=100000,code,bytes=0,frames=0;
 const clock=()=>now,hub=createHub(memoryBus(clock),{clock,manual:true}),clients=[],samples=[];
 await hub.start();
 try{
  for(let i=0;i<n;i++){
   const socket=new EventEmitter();
   const send=m=>socket.emit('message',Buffer.from(JSON.stringify(m)),false);
   Object.assign(socket,{readyState:1,bufferedAmount:0,close(){},send(raw){
    bytes+=Buffer.byteLength(raw);
    if(!code)code=JSON.parse(raw).code;
    if(raw.startsWith('{"type":"delta"')||raw.startsWith('{"type":"state"'))frames++;
    if(raw.startsWith('{"type":"error"'))throw Error(raw);
   }});
   hub.attach(socket);
   send(i?{type:'join',wire:48,code}:{type:'create',wire:48,cfg:{mode:n>8?'team':'campaign',maxPlayers:n,visibility:'shared',aiTeammates:0}});
   await new Promise(r=>setImmediate(r));clients.push(send);
   send({type:'action',id:1,message:{type:'ready',value:false}});
  }
  clients[0]({type:'action',id:2,message:{type:'start'}});
  const run=hub.rooms.get(code).r.run;
  assert.equal(run.players.filter(p=>!p.ai).length,n);
  run.countdown=0;
  for(let seq=1;seq<=180;seq++){
   if(seq===21)bytes=frames=0;
   now+=50;const t=performance.now();
   clients.forEach((send,i)=>send({type:'input',seq,input:{aim:seq/12+i,x:Math.sin(seq/8+i),y:Math.cos(seq/8+i)}}));
   hub.step();await new Promise(r=>setImmediate(r));
   if(seq>20)samples.push(performance.now()-t);
  }
  assert.equal(run.phase,'playing');assert.equal(frames,160*n);
  samples.sort((a,b)=>a-b);
  console.log(JSON.stringify({players:n,p95ms:+samples[151].toFixed(3),maxMs:+samples.at(-1).toFixed(3),bytesPerPlayerSecond:Math.round(bytes/n/8),over50:samples.filter(t=>t>50).length}));
 }finally{await hub.close()}
}
(async()=>{for(const n of [2,3,4,8,16])await match(n)})().catch(e=>{console.error(e);process.exitCode=1});
