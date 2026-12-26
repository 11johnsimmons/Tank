'use strict';
const I=require('../lib/intermission');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const E=require('../lib/engine'),S=require('../lib/session'),campaign=require('../lib/campaign.json'),classic=require('../lib/classic.json');
// Session's original classic map selector accepts window.CLASSIC40. Node supplies it once.
global.window={CLASSIC40:classic};
const {random,str,clamp,cleanProfile,cleanConfig,cleanInput}=require('../lib/validate');
const P=require('../lib/online-pause');
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function createService(options={}){
  const rooms=new Map(), connections=new Map(), clock=options.now||Date.now;
  const heartbeatMs=10000, idleMs=30*60*1000;
  const emit=(c,m)=>{if(!c?.response||c.response.destroyed||c.response.writableEnded)return;if(c.response.writableLength>512*1024){c.response.end();return}c.response.write('data: '+JSON.stringify(m)+'\n\n')};
  const members=r=>[...r.members.values()];
  const memberPlayers=r=>members(r).map(m=>({...m.profile,id:m.id,connected:!!m.connection?.response&&!m.connection.response.destroyed}));
  const sendAll=(r,m)=>members(r).forEach(p=>emit(p.connection,m));
  const lobbyPacket=r=>({type:'lobby',...P.metadata(r,members(r)),cfg:r.cfg,ready:r.run?.ready||r.ready,players:E.rosterFor(memberPlayers(r),r.cfg)});
  function broadcastLobby(r){sendAll(r,lobbyPacket(r))}
  function stateFor(r,p){const v={...S.state(r.run,p.id),...I.details(r,p,members(r)),...P.metadata(r,members(r))};v.players=v.players.map(q=>({...q,connected:q.ai?true:!!r.members.get(q.id)?.connection?.response}));return v}
  function sendState(r){if(!r.run)return;for(const p of members(r))emit(p.connection,{type:'state',state:stateFor(r,p)})}
  function allReady(r){const ready=r.run?.ready||r.ready;return members(r).every(p=>!ready[p.id]&&p.connection?.response&&!p.connection.response.destroyed)}
  function newCode(){let result;do{result=Array.from(crypto.randomBytes(6),n=>ALPHABET[n%ALPHABET.length]).join('')}while(rooms.has(result));return result}
  function closeConnection(c,notify=true){if(!c)return;connections.delete(c.id);if(c.response){c.response.end();c.response=null}if(c.player.connection===c){c.player.connection=null;c.player.input={};c.player.inputAt=0;if(c.room.run?.phase==='intermission')c.room.run.ready[c.player.id]=true;else if(!c.room.run)c.room.ready[c.player.id]=true;if(notify)broadcastLobby(c.room)}}
  function connect(body){
    let r,p;
    if(body.type==='create'){
      if(rooms.size>=100)throw Error('Server is busy. Try again in a moment.');
      const cfg=cleanConfig(body.cfg),code=newCode();
      const T=require('../lib/campaign-transfer'),saved=cfg.mode==='campaign'?T.clean(body.progress,cfg.startRound,campaign.length):null;
      if(cfg.mode==='campaign'&&!T.canStart66(cfg.startRound,body.campaignHighest66,saved,campaign.length))throw Error('Mission locked. Complete the preceding campaign missions first.');
      r={code,cfg,saved,host:null,members:new Map(),ready:{},chat:[],lastActive:clock(),run:null,sendAt:0};
      rooms.set(code,r);
    }else if(body.type==='join'){
      r=rooms.get(str(body.code,12).toUpperCase());if(!r)throw Error('Lobby code not found or expired.');
      p=members(r).find(q=>q.token===body.token);
      if(!p&&body.resumeOnly)throw Error('Saved seat unavailable. Check the lobby code.');
      if(!p&&((r.run&&(r.run.phase!=='intermission'||r.run.complete))||r.members.size>=r.cfg.maxPlayers))throw Error(r.run&&(r.run.phase!=='intermission'||r.run.complete)?'Match already started. Join during intermission. Existing players can reconnect.':'Lobby is full.');
    }else throw Error('Invalid connection request.');
    if(!p){p={id:'p-'+random(9),token:random(),profile:cleanProfile(body.profile),input:{},inputAt:0};r.members.set(p.id,p);r.ready[p.id]=true;P.admit(r,p);if(!r.host)r.creatorId=r.host=p.id;}
    closeConnection(p.connection,false);
    const c={id:random(),room:r,player:p,response:null,created:clock(),lastMessage:clock(),budget:100,budgetTime:clock()};p.connection=c;connections.set(c.id,c);r.lastActive=clock();return {connection:c.id};
  }
  function attach(c,res){
    if(c.response)c.response.end();
    c.response=res;c.room.lastActive=clock();
    res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
    res.write('retry: 1000\n\n');
    emit(c,{type:'welcome',id:c.player.id,code:c.room.code,token:c.player.token});broadcastLobby(c.room);
    for(const m of c.room.chat)emit(c,m);if(c.room.run)emit(c,{type:'state',state:stateFor(c.room,c.player)});
    res.on('close',()=>{if(c.response!==res)return;c.response=null;c.player.input={};c.player.inputAt=0;if(c.room.run?.phase==='intermission'){c.room.run.ready[c.player.id]=true;c.room.run.countdown=5}else if(!c.room.run)c.room.ready[c.player.id]=true;broadcastLobby(c.room)});
  }
  function handle(c,m){
    const r=c.room,p=c.player,run=r.run,host=p.id===r.host,now=clock();
    r.lastActive=now;c.lastMessage=now;
    if(!m||typeof m.type!=='string')throw Error('Invalid message');
    // Limit all clients independently. Inputs normally arrive 30 times per second.
    c.budget=Math.min(100,c.budget+(now-c.budgetTime)*.06);c.budgetTime=now;if(c.budget<1)throw Error('Too many messages');c.budget--;
    const deny=()=>{throw Error('Only the host can perform that action.')};
    switch(m.type){
      case 'role': case 'prepare': case 'dismiss': I.handle(r,p,m,members(r),q=>!!q.connection?.response,deny);sendState(r);break;
 case 'coHost': P.assign(r,members(r),p,m);if(run)sendState(r);else broadcastLobby(r);break;
      case 'pause': if(!host&&!p.coHost)deny();if(P.pauseRoom(r,members(r),true,p))sendState(r);break;
      case 'resume': if(!host&&!p.coHost)deny();if(P.pauseRoom(r,members(r),false))sendState(r);break;
      case 'input': if(run?.phase==='playing'&&!r.paused){p.input=cleanInput(m.input);p.inputAt=now;}break;
      case 'ready': if(!run||run.phase==='intermission'){const ready=run?.ready||r.ready;ready[p.id]=m.value===true;if(run){run.countdown=5;sendState(r)}else broadcastLobby(r)}break;
      case 'start': if(!host)deny();if(run)break;if(!allReady(r))throw Error('Everyone must be ready before starting.');r.run=S.start(campaign,memberPlayers(r),r.cfg,null);require('../lib/progress').apply(r.run,r.saved);delete r.saved;r.run.onlineMatch=true;r.run.ready={};S.launch(r.run);sendState(r);break;
      case 'skip': if(!host)deny();if(!r.paused&&run?.phase==='intermission'&&allReady(r)){S.confirmIntermission(run);sendState(r)}break;
      case 'checkpoint': if(!host)deny();if(run?.phase==='intermission'&&S.setCheckpoint(run))sendState(r);break;
      case 'skipBonus': if(!host)deny();if(!r.paused&&run&&S.skipBonus(run)){run.ready=Object.fromEntries(members(r).map(q=>[q.id,true]));sendState(r)}break;
      case 'chat': {let text=str(m.text,240);if(!text)break;let chat={type:'chat',name:p.profile.name,text};r.chat.push(chat);if(r.chat.length>30)r.chat.shift();sendAll(r,chat);break;}
      case 'ping': if(!r.paused&&run?.phase==='playing'){const t=run.game.tanks.find(t=>t.id===p.id);if(t){const v=E.view(run.game,p.id),msg={type:'ping',name:p.profile.name,x:clamp(m.x,0,v.w,0),y:clamp(m.y,0,v.h,0)};for(const q of members(r)){let qt=run.game.tanks.find(t=>t.id===q.id);if(q.id!==p.id&&qt?.team===t.team&&Math.floor(qt.x/run.game.floorStride)===Math.floor(t.x/run.game.floorStride))emit(q.connection,msg)}}}break;
      default: throw Error('Unsupported command in this beta.');
    }
  }
  let tickCount=0;
  function step(){
    const now=clock();
    for(const r of rooms.values()){
      const changed=P.updateHost(r,members(r),p=>!!p.connection?.response&&!p.connection.response.destroyed);if(changed)broadcastLobby(r);
      if(!r.run)continue;
      const run=r.run;
      if(!members(r).some(p=>p.connection?.response))continue;
      if(run.phase==='intermission'){
        for(const p of members(r))if(!p.connection?.response)run.ready[p.id]=true;
      }
      const inputs=Object.fromEntries(members(r).map(p=>[p.id,now-p.inputAt<=300?p.input:{}]));
      if(!r.paused)S.tick(run,inputs);
      if(run.countdown<=0||run.phase!=='playing')r.resuming=false;
      // Set host and guests Not Ready for the bonus decision or after a battle. Normal rounds keep existing timed readiness.
      if(tickCount%(run.countdown>0||r.paused?12:3)===0)sendState(r);
    }
    tickCount++;
  }
  function sweep(){const now=clock();for(const c of connections.values()){if(!c.response&&now-c.lastMessage>idleMs)closeConnection(c);else if(c.response)c.response.write(': keepalive\n\n')}for(const r of rooms.values())if(!members(r).some(p=>p.connection?.response)&&now-r.lastActive>idleMs){for(const p of members(r))closeConnection(p.connection,false);rooms.delete(r.code)}}
  function json(res,status,body){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body))}
  async function read(req){let chunks=[],size=0;for await(const c of req){size+=c.length;if(size>32768)throw Error('Request too large.');chunks.push(c)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
  const fileRoot=path.resolve(__dirname,'../public');
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    try{
      if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{ok:true,version:require('../package.json').version});
      if(req.method==='GET'&&url.pathname==='/api/events'){const c=connections.get(url.searchParams.get('connection'));if(!c)return json(res,401,{error:'Connection expired. Rejoin your lobby.'});return attach(c,res)}
      if(req.method==='POST'&&url.pathname.startsWith('/api/')){
        if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return json(res,415,{error:'JSON required.'});
        const body=await read(req);if(url.pathname==='/api/connect')return json(res,200,connect(body));
        const c=connections.get(body.connection);if(!c)return json(res,401,{error:'Connection expired. Rejoin your lobby.'});
        if(url.pathname==='/api/disconnect'){const r=c.room,p=c.player;closeConnection(c);if(!r.run&&p.id!==r.host){r.members.delete(p.id);delete r.ready[p.id];broadcastLobby(r)}return json(res,200,{ok:true})}
        if(url.pathname==='/api/message'){handle(c,body.message);return json(res,200,{ok:true})}
        return json(res,404,{error:'Not found'});
      }
      if(req.method==='GET'){
        const name=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1));
        const file=name==='connection.js'?path.join(__dirname,'connection.js'):path.resolve(fileRoot,name);
        if((name==='connection.js'||file.startsWith(fileRoot+path.sep))&&fs.existsSync(file)&&fs.statSync(file).isFile()){
          const type=({'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.mp3':'audio/mpeg','.webmanifest':'application/manifest+json'})[path.extname(file)]||'application/octet-stream';
          res.writeHead(200,{'Content-Type':type,'Content-Length':fs.statSync(file).size,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});return fs.createReadStream(file).pipe(res);
        }
      }
      return json(res,404,{error:'Not found'});
    }catch(e){if(!res.headersSent)json(res,400,{error:e.message||'Request failed.'})}
  });
  let accumulator=0,prev=performance.now();
  const timer=options.manual?null:setInterval(()=>{const now=performance.now();accumulator+=Math.min(150,now-prev)/1000;prev=now;while(accumulator>=E.DT){step();accumulator-=E.DT}},8);
  const cleanup=setInterval(sweep,heartbeatMs);cleanup.unref();
  server.on('close',()=>{clearInterval(timer);clearInterval(cleanup)});
  return {server,rooms,connections,step,connect,handle,close(){for(const c of [...connections.values()])closeConnection(c,false);server.close();clearInterval(timer);clearInterval(cleanup)}};
}
if(require.main===module){const svc=createService();const port=Number(process.env.PORT)||3000;svc.server.listen(port,'0.0.0.0',()=>{console.log('My Tank Online beta is running.\nThis computer: http://localhost:'+port);for(const group of Object.values(require('node:os').networkInterfaces()))for(const device of group||[])if(device.family==='IPv4'&&!device.internal)console.log('Same Wi-Fi: http://'+device.address+':'+port);console.log('Keep this window open while playing.')});}
module.exports={createService,cleanConfig,cleanInput};
