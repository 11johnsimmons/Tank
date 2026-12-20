'use strict';
const {createRedisStore}=require('../lib/store'),{service}=require('../lib/rooms');
const crypto=require('node:crypto');
function createHandler(storeFactory=createRedisStore){return async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 try{
   const store=storeFactory();
   if(req.method==='GET'){const ok=await store.health();return res.status(ok?200:503).json({ok,version:'0.53.0-vercel-beta'})}
   if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
   if(!String(req.headers['content-type']).startsWith('application/json'))return res.status(415).json({error:'JSON required'});
   let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body}catch{return res.status(400).json({error:'Invalid JSON.'})}
   if(!body||typeof body!=='object'||Array.isArray(body)||JSON.stringify(body).length>131072)return res.status(400).json({error:'Invalid request.'});
   const svc=service(store);
   const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].trim();
   const key=crypto.createHash('sha256').update(ip).digest('hex').slice(0,24);
   const result=body.op==='connect'?await svc.connect(body,key):body.op==='poll'?await svc.poll(body):body.op==='disconnect'?await svc.disconnect(body):null;
   if(!result)return res.status(400).json({error:'Invalid operation.'});
   return res.status(200).json(result);
 }catch(e){const status=e.status||500;return res.status(status).json({error:e.status?e.message:'Multiplayer request failed. Try again or check the server configuration.'})}
}}
module.exports=createHandler();
module.exports.createHandler=createHandler;
