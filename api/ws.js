'use strict';
const http=require('node:http'),{WebSocketServer}=require('ws');
const {createHub}=require('../lib/realtime'),{redisBus}=require('../lib/realtime-bus');
function createRealtimeServer(bus){
 const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ok:true,transport:'websocket',version:'0.68.0'}))});
 const wss=new WebSocketServer({server,maxPayload:131072,perMessageDeflate:false});
 const hub=createHub(bus);
 wss.on('connection',(socket,req)=>hub.attach(socket,String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').split(',')[0].trim()));
 server.on('close',()=>{wss.close();void hub.close()});
 return {server,wss,hub};
}
// Vercel's documented WebSocket entry point exports a Node HTTP server.
// Lazy initialization avoids connecting to Redis during the build.
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify({ok:true,transport:'websocket',version:'0.68.0'}))});
const wss=new WebSocketServer({server,maxPayload:131072,perMessageDeflate:false});let hub;
wss.on('connection',(socket,req)=>{try{hub||=createHub(redisBus());hub.attach(socket,String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'unknown').split(',')[0].trim())}catch{socket.send(JSON.stringify({type:'error',message:'Multiplayer storage is unavailable.'}));socket.close(1011,'Storage unavailable')}});
server.on('close',()=>{wss.close();void hub?.close()});
module.exports=server;module.exports.createRealtimeServer=createRealtimeServer;
