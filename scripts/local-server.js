'use strict';
// Single-process local development only. Production always uses shared Redis.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {createHandler}=require('../api/room'),{createMemoryStore,createRedisStore}=require('../lib/store');
const store=process.env.UPSTASH_REDIS_REST_URL||process.env.KV_REST_API_URL?createRedisStore():createMemoryStore();
const handler=createHandler(()=>store);
const publicRoot=path.resolve(__dirname,'../public');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'};
const {WebSocketServer}=require('ws'),{createHub}=require('../lib/realtime'),{memoryBus,redisBus}=require('../lib/realtime-bus');
const hub=createHub(process.env.REDIS_URL||process.env.KV_URL?redisBus():memoryBus());
const server=http.createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(pathname==='/healthz'){res.writeHead(200);res.end('ok');return}
 if(pathname==='/api/room'){
  try {
   let body='',size=0;
   for await(const chunk of req){size+=chunk.length;if(size>131072){res.writeHead(413);res.end();return}body+=chunk.toString('utf8')}
   req.body=body;
   res.status=c=>{res.statusCode=c;return res};
   res.json=data=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data))};
   return await handler(req,res);
  }catch{if(!res.headersSent)res.writeHead(500);res.end();return}
 }
 let file;try{file=path.resolve(publicRoot,'.'+decodeURIComponent(pathname==='/'?'/index.html':pathname))}catch{res.writeHead(400);res.end();return}
 if(!file.startsWith(publicRoot+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
 fs.createReadStream(file).pipe(res);
});
const wss=new WebSocketServer({noServer:true,maxPayload:131072,perMessageDeflate:false});
server.on('upgrade',(req,socket,head)=>{if(new URL(req.url,'http://localhost').pathname!=='/api/ws'){socket.destroy();return}wss.handleUpgrade(req,socket,head,ws=>hub.attach(ws,req.socket.remoteAddress))});
server.on('close',()=>{wss.close();void hub.close()});
if(require.main===module)server.listen(Number(process.env.PORT||3000),process.env.RENDER?'0.0.0.0':'127.0.0.1',()=>console.log('My Tank dev server at http://localhost:' + server.address().port));
module.exports=server;
