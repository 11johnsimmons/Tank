'use strict';
const {gzipSync,gunzipSync,gzip}=require('node:zlib');
const gzipAsync=require('node:util').promisify(gzip);
// Capture the current tick synchronously, then compress it on the worker pool.
// Keep the existing revision prefix and compression format for room recovery.
async function packAsync(room){
 const snapshot=JSON.stringify(room);
 const data=await gzipAsync(snapshot,{level:1});
 return randomUUID()+':'+data.toString('base64');
}
const {randomUUID}=require('node:crypto');
const TTL=1800; // 30 minutes after the last successful interaction
const CAS="local old=redis.call('GET',KEYS[1]); if not old or string.sub(old,1,36)~=ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]); return 1";
const LIMIT="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n";
const pack=r=>randomUUID()+':'+gzipSync(JSON.stringify(r),{level:1}).toString('base64');
const unpack=raw=>({rev:raw.slice(0,36),room:JSON.parse(gunzipSync(Buffer.from(raw.slice(37),'base64')).toString())});
function createRedisStore(env=process.env,fetchImpl=fetch){
 const url=env.UPSTASH_REDIS_REST_URL||env.KV_REST_API_URL;
 const token=env.UPSTASH_REDIS_REST_TOKEN||env.KV_REST_API_TOKEN;
 if(!url||!token)throw Object.assign(Error('Multiplayer setup required: connect Upstash for Redis to this Vercel project, then redeploy.'),{status:503});
 async function command(args){
   const response=await fetchImpl(url.replace(/\/$/,''),{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(5000)});
   if(!response.ok)throw Object.assign(Error('Multiplayer database is unavailable. Check the Vercel storage integration.'),{status:503});
   const data=await response.json();if(data.error)throw Object.assign(Error('Multiplayer database request failed. Check the storage quota and integration.'),{status:503});
   return data.result;
 }
 const namespace=env.GAME_ROOM_NAMESPACE||'mytank:45v1';
 if(!/^[a-zA-Z0-9:_-]{1,80}$/.test(namespace))throw Object.assign(Error('Invalid game storage namespace.'),{status:503});
 // Preview and production must never share a room, even on the same Redis instance.
 const scope=env.VERCEL_ENV==='preview' ? namespace+':preview' : env.VERCEL_ENV==='development' ? namespace+':dev' : namespace;
 const key=code=>scope+':room:'+code;
 return {
  async create(room){return await command(['SET',key(room.code),pack(room),'NX','EX',TTL])==='OK'},
  async get(code){const raw=await command(['GET',key(code)]);return raw?unpack(raw):null},
  async save(code,rev,room){return Number(await command(['EVAL',CAS,1,key(code),rev,pack(room),TTL]))===1},
  async limit(key){return Number(await command(['EVAL',LIMIT,1,scope+':limit:'+key]))<=20},
  async health(){return await command(['PING'])==='PONG'}
 };
}
// For automated tests only: production never falls back to non-shared memory.
function createMemoryStore(){
 const entries=new Map();return {
  async create(room){if(entries.has(room.code))return false;entries.set(room.code,pack(room));return true},
  async get(code){let raw=entries.get(code);return raw?unpack(raw):null},
  async save(code,rev,room){if(entries.get(code)?.slice(0,36)!==rev)return false;entries.set(code,pack(room));return true},
  async limit(){return true},async health(){return true}
 };
}
module.exports={createRedisStore,createMemoryStore,pack,packAsync,unpack};
