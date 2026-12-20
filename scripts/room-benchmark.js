// Synthetic local workload. No production traffic or network latency.
const {createHub}=require('../lib/realtime'),{memoryBus}=require('../lib/realtime-bus');
const {EventEmitter}=require('node:events');
const drain=()=>new Promise(r=>setImmediate(r));
async function benchmark(n){
 let now=100000;const clock=()=>now,hub=createHub(memoryBus(clock),{clock,manual:true});
 await hub.start();
 const clients=[];
 for(let j=0;j<n;j++){
  let code;
  for(let i=0;i<3;i++){
   const socket=new EventEmitter();
   const emit=m=>socket.emit('message',Buffer.from(JSON.stringify(m)),false);
   Object.assign(socket,{readyState:1,bufferedAmount:0,close(){},send(raw){
    if(!code)code=JSON.parse(raw).code;
   }});
   hub.attach(socket);
   emit(i?{type:'join',wire:48,code}:{type:'create',wire:48,cfg:{mode:'campaign',maxPlayers:3,visibility:'shared'}});
   await drain();clients.push(emit);emit({type:'action',id:1,message:{type:'ready',value:false}});
  }
  clients.at(-3)({type:'action',id:2,message:{type:'start'}});
  const run=hub.rooms.get(code).r.run;run.countdown=0;
 }
 const samples=[];
 for(let seq=1;seq<=140;seq++){
  now+=50;const before=performance.now();
  for(const send of clients)send({type:'input',seq,input:{aim:seq/12,x:Math.sin(seq/8),y:Math.cos(seq/8),fire:seq%10===0}});
  hub.step();await drain();
  if(seq>20)samples.push(performance.now()-before);
 }
 samples.sort((a,b)=>a-b);
 console.log(JSON.stringify({rooms:n,players:n*3,p95ms:+samples[113].toFixed(2),maxMs:+samples.at(-1).toFixed(2),over50ms:samples.filter(t=>t>50).length}));
 await hub.close();
}
(async()=>{for(const n of [1,4,8,16])await benchmark(n)})().catch(e=>{console.error(e);process.exitCode=1});
