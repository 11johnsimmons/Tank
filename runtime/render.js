// Dedicated WebSocket process. Static files and solo play stay on Vercel.
'use strict';
const http=require('node:http');
const {WebSocketServer}=require('ws');
const {createHub}=require('../lib/realtime');
const {memoryBus,redisBus}=require('../lib/realtime-bus');
async function createBackend(env=process.env){
 const persistent=!!(env.REDIS_URL||env.KV_URL);
 if(!persistent&&env.TANK_TEST_MEMORY!=='1')throw Error('Configure Redis before starting multiplayer.');
 const hub=createHub(persistent?redisBus(env):memoryBus());
 await hub.start();
 let draining=false;
 const server=http.createServer((req,res)=>{
  const health=req.url==='/healthz';
  res.writeHead(!health?404:draining?503:200,{'Content-Type':'application/json','Cache-Control':'no-store'});
  res.end(JSON.stringify(health?{ok:!draining,version:require('../package.json').version,persistent}:{}));
 });
 const sockets=new WebSocketServer({noServer:true,maxPayload:131072,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{
  if(draining||req.url!=='/api/ws')return socket.destroy();
  sockets.handleUpgrade(req,socket,head,ws=>{
   const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').pop().trim();
   hub.attach(ws,ip);
  });
 });
 async function stop(){
  if(draining)return;
  draining=true;
  server.close();
  const timer=setTimeout(()=>{for(const s of sockets.clients)s.terminate()},2500);
  timer.unref();
  await hub.close();sockets.close();
 }
 return {server,stop};
}
if(require.main===module)createBackend().then(({server,stop})=>{
 process.once('SIGTERM',stop);process.once('SIGINT',stop);
 server.listen(Number(process.env.PORT||10000),'0.0.0.0');
}).catch(()=>{console.error('Backend startup failed. Check storage and port configuration.');process.exit(1)});
module.exports={createBackend};
