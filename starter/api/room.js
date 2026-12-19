'use strict';
const {createRedisStore}=require('../lib/store'),{service}=require('../lib/rooms'),crypto=require('node:crypto');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 try{
  const s=createRedisStore();if(req.method==='GET')return res.status(200).json({ok:await s.health()});
  if(req.method!=='POST')return res.status(405).json({error:'POST required'});
  let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body}catch{return res.status(400).json({error:'Invalid JSON'})}
  if(!body||typeof body!=='object'||Array.isArray(body)||JSON.stringify(body).length>4096)return res.status(400).json({error:'Invalid request'});
  const key=crypto.createHash('sha256').update(String(req.headers['x-forwarded-for']||'unknown').split(',')[0]).digest('hex');
  return res.status(200).json(await service(s).handle(body,key));
 }catch(e){return res.status(e.status||500).json({error:e.status?e.message:'Server error'})}
};
