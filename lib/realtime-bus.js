'use strict';
const {packAsync,unpack}=require('./store');
const progress=require('./progress');
const LEASE=6000, TTL=1800;
const CREATE="if redis.call('EXISTS',KEYS[1],KEYS[2])~=0 then return 0 end; redis.call('SET',KEYS[1],ARGV[1],'PX',ARGV[2]); redis.call('SET',KEYS[2],ARGV[3],'EX',ARGV[4]); return 1";
const CLAIM="if redis.call('EXISTS',KEYS[1])~=0 then return nil end; local data=redis.call('GET',KEYS[2]); if not data then return nil end; redis.call('SET',KEYS[1],ARGV[1],'PX',ARGV[2]); return data";
const SAVE="if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end; redis.call('PEXPIRE',KEYS[1],ARGV[2]); redis.call('SET',KEYS[2],ARGV[3],'EX',ARGV[4]); return 1";
const RELEASE="if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end; return 0";
const LIMIT="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n";
function redisBus(env=process.env){
 const url=env.REDIS_URL||env.KV_URL;
 if(!url)throw Error('Game Redis connection unavailable.');
 const Redis=require('ioredis'),opts={lazyConnect:true,maxRetriesPerRequest:1,enableOfflineQueue:false,connectTimeout:5000,commandTimeout:2500,retryStrategy:n=>Math.min(2000,n*100)};
 const pub=new Redis(url,opts),sub=new Redis(url,opts);
 // Never log connection strings or credentials.
 pub.on('error',()=>{});sub.on('error',()=>{});
 const scope=(env.GAME_ROOM_NAMESPACE||'mytank')+':47:'+ (env.VERCEL_ENV||'development');
 const keys=code=>[scope+':owner:'+code,scope+':room:'+code];
 const chan=node=>scope+':node:'+node;
 let ready;
 return {
  async start(node,receive){if(!ready)ready=(async()=>{await Promise.all([pub.connect(),sub.connect()]);sub.on('message',(_,raw)=>{try{receive(JSON.parse(raw))}catch{}});await sub.subscribe(chan(node))})();try{await ready}catch(e){ready=null;throw e}},
  async create(code,node,room){return !!await pub.eval(CREATE,2,...keys(code),node,LEASE,await packAsync(room),TTL)},
  async owner(code){return pub.get(keys(code)[0])},
  async claim(code,node){const v=await pub.eval(CLAIM,2,...keys(code),node,LEASE);return v?unpack(v).room:null},
  async save(code,node,room){
   const ok=await pub.eval(SAVE,2,...keys(code),node,LEASE,await packAsync(room),TTL);
   return !!ok;
  },
  async archive(id,data){await pub.set(scope+':progress:'+id,JSON.stringify(data),'EX',90*86400)},
  async progress(token){return JSON.parse(await pub.get(scope+':progress:'+progress.key(token)))},
  async publishLobby(code,entry){
   const index=scope+':public64',key=scope+':public64:'+code;
   if(entry){await pub.multi().set(key,JSON.stringify(entry),'EX',8).zadd(index,Date.now()+8000,code).exec();}
   else await pub.multi().del(key).zrem(index,code).exec();
  },
  async listLobbies(){
   const index=scope+':public64',now=Date.now();await pub.zremrangebyscore(index,'-inf',now);
   const codes=await pub.zrevrangebyscore(index,'+inf',now,'LIMIT',0,60);
   if(!codes.length)return [];return (await pub.mget(...codes.map(c=>scope+':public64:'+c))).filter(Boolean).map(v=>JSON.parse(v));
  },
  async release(code,node){await pub.eval(RELEASE,1,keys(code)[0],node)},
  async limit(ip){return Number(await pub.eval(LIMIT,1,scope+':limit:'+ip))<=30},
  async send(node,message){return pub.publish(chan(node),JSON.stringify(message))},
  close(){pub.disconnect();sub.disconnect()}
 };
}
// Shared memory adapter only for local development and deterministic multi-instance tests.
function memoryBus(clock=Date.now){
 const data=new Map(),nodes=new Map(),saves=new Map(),directory=new Map();
 return {async start(node,fn){nodes.set(node,fn)},async create(code,node,room){if(data.has(code))return false;data.set(code,{node,until:clock()+LEASE,room:structuredClone(room)});return true},
 async owner(code){const d=data.get(code);return d&&d.until>clock()?d.node:null},
 async claim(code,node){const d=data.get(code);if(!d||d.until>clock())return null;d.node=node;d.until=clock()+LEASE;return structuredClone(d.room)},
 async save(code,node,room){const d=data.get(code);if(!d||d.node!==node||d.until<=clock())return false;d.until=clock()+LEASE;d.room=structuredClone(room);return true},
 async archive(id,snapshot){saves.set(id,structuredClone(snapshot))},
 async progress(token){return structuredClone(saves.get(progress.key(token)))},
 async publishLobby(code,entry){if(entry)directory.set(code,{entry:structuredClone(entry),until:clock()+8000});else directory.delete(code)},async listLobbies(){return [...directory.values()].filter(q=>q.until>clock()).map(q=>structuredClone(q.entry)).slice(0,60)},
 async release(code,node){directory.delete(code);const d=data.get(code);if(d?.node===node)d.until=0},async limit(){return true},
 async send(node,message){const cb=nodes.get(node);if(cb)queueMicrotask(()=>cb(structuredClone(message)));return cb?1:0},close(){}};
}
module.exports={redisBus,memoryBus,LEASE};
