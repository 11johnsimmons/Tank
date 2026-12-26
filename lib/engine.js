(function(root,factory){if(typeof module==='object')module.exports=factory();else root.TankEngine=factory()})(this,function(){
'use strict';

// === Rules and shared geometry ===
const MAX_PLAYER_ARMOR=4;
 const DT=1/60,R=.38,TAU=Math.PI*2, clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y), ang=(a,b)=>Math.atan2(b.y-a.y,b.x-a.x), diff=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b)), copy=x=>JSON.parse(JSON.stringify(x));
const TYPES={player:[3,7.5,.30,5,1,2,'#347fc5'],brown:[0,7.5,1.8,1,1,0,'#956341'],gray:[1.6,7.5,1.5,1,1,0,'#7b8188'],teal:[1.5,12,1.7,1,0,0,'#329ea7'],yellow:[2.7,7.5,1.8,1,1,6,'#e0b539'],pink:[2,7.5,.65,3,1,0,'#d7588e'],green:[0,12,1.25,2,2,0,'#68a23e'],purple:[2.9,7.5,.55,5,1,2,'#8855ae'],white:[2.3,7.5,.8,5,1,2,'#e8e6dd'],black:[3.7,12,.45,3,0,2,'#34363a'],homing:[4.5,0,1,0,0,5,'#c44932'],mortar:[1.3,0,1.45,1,0,0,'#c87932'],bastion:[1.35,10,.46,5,2,3,'#6d6955'],siege:[1.65,0,1.05,3,0,2,'#a86a32'],hunter:[4.15,12,.40,4,1,3,'#923f48'],commander:[3.5,10,.55,3,2,4,'#5b477b']};
const BOSSES={bastion:'Bastion',siege:'Siege Engine',hunter:'Hunter',commander:'Commander'},isMortar=t=>t==='mortar'||t==='siege';
function enemyArmor(type,round){if(BOSSES[type])return Math.min(14,6+Math.floor(round/10)*.8|0);if(type==='homing')return 2;let tier=Math.floor((round-1)/25);return Math.min(3,({brown:0,gray:1,teal:0,yellow:0,pink:0,green:0,purple:1,white:0,black:2,mortar:0,homing:1}[type]||0)+(round>=51&&['gray','green','purple','black'].includes(type)?1:0));}
const TOW_RANGE=4,TOW_SPEED=.65;
const MINE_RADIUS=2.0,BARREL_RADIUS=2.5,MINE_SIZE=.23,MORTAR_RANGE=9,MORTAR_MIN=1.5,MORTAR_FLIGHT=1.1,MORTAR_BLAST=1.2;
const defaults={mode:'campaign',visibility:'shared',fov:100,range:0,radar:true,radarDelay:15,radarInterval:10,friendly:true,revive:true,enemyRevive:true,chain:true,burn:15,repair:5,difficulty:'normal',rounds:5,aiTeammates:0,maxPlayers:8};
const solid=o=>!o.dead&&!(o.type==='gate'&&o.open)&&!['pit','smoke','pressure_plate','armor_station'].includes(o.type), blocksMove=o=>solid(o)||(!o.dead&&o.type==='pit'), opaque=o=>!o.dead&&(o.type==='smoke'||(solid(o)&&o.type!=='glass_wall'));
function rectHit(x,y,dx,dy,o,pad=0){let lo=0,hi=1,nx=0,ny=0;for(const [v,d,min,max,axis] of [[x,dx,o.x-pad,o.x+o.width+pad,0],[y,dy,o.y-pad,o.y+o.height+pad,1]]){if(Math.abs(d)<1e-10){if(v<min||v>max)return null;continue}let a=(min-v)/d,b=(max-v)/d,n=-Math.sign(d);if(a>b)[a,b]=[b,a];if(a>lo){lo=a;nx=axis?0:n;ny=axis?n:0}else if(Math.abs(a-lo)<1e-8&&a>=0){if(axis)ny=n;else nx=n}hi=Math.min(hi,b);if(lo>hi)return null}return hi>=0&&lo<=1?{t:Math.max(0,lo),nx,ny}:null}
function circleHit(x,y,dx,dy,c,r){let fx=x-c.x,fy=y-c.y,a=dx*dx+dy*dy,b=2*(fx*dx+fy*dy),cc=fx*fx+fy*fy-r*r;if(cc<=0)return 0;if(a<1e-12)return null;let det=b*b-4*a*cc;if(det<0)return null;let t=(-b-Math.sqrt(det))/(2*a);return t>=0&&t<=1?t:null}
function lineClear(s,a,b,filter=solid,ignore){
 const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y);
 return !s.obs.some(o=>o!==ignore&&o.x<=right&&o.y<=bottom&&o.x+o.width>=left&&o.y+o.height>=top&&filter(o)&&rectHit(a.x,a.y,b.x-a.x,b.y-a.y,o));
}
 // A square is one world unit. Nearby awareness never sees through opaque hard cover.
 const SHOT_REVEAL=.75, NEAR_VISION=1, hardOpaque=o=>opaque(o)&&o.type!=='smoke';
 function inSmoke(s,a){return s.obs.some(o=>!o.dead&&o.type==='smoke'&&a.x>=o.x&&a.x<o.x+o.width&&a.y>=o.y&&a.y<o.y+o.height)}
 function inCone(s,a,b){if(!sameFloor(s,a,b)||a.state!=='active'||inSmoke(s,a)||inSmoke(s,b))return false;let d=dist(a,b),smoke=false,within=Math.abs(diff(ang(a,b),a.aim))<=s.cfg.fov*Math.PI/360;
  if(d<=NEAR_VISION+1e-8)return lineClear(s,a,b,opaque);
  return !smoke&&within&&(s.cfg.night?d<=Math.min(s.cfg.range||9,9):(!s.cfg.range||d<=s.cfg.range))&&lineClear(s,a,b,opaque)}
 // Light rays need only the entry distance. Avoid constructing pairs and
 // collision normals for every wall of every teammate's cone on each frame.
 function clipLight(x,y,dx,dy,o,limit){
  let lo=0,hi=limit;
  if(Math.abs(dx)<1e-10){if(x<o.x||x>o.x+o.width)return limit}
  else{
   const a=(o.x-x)/dx,b=(o.x+o.width-x)/dx;
   lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
   if(lo>hi)return limit;
  }
  if(Math.abs(dy)<1e-10){if(y<o.y||y>o.y+o.height)return limit}
  else{
   const a=(o.y-y)/dy,b=(o.y+o.height-y)/dy;
   lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));
  }
  return lo<=hi?lo:limit;
 }
 function mineVisible63(s,a,m){return !!a&&a.state==='active'&&sameFloor(s,a,m)&&!inSmoke(s,a)&&!inSmoke(s,m)&&(dist(a,m)<1e-6||Math.abs(diff(ang(a,m),a.aim))<=s.cfg.fov*Math.PI/360)&&(!s.cfg.range||dist(a,m)<=s.cfg.range)&&(!s.cfg.night||dist(a,m)<=9)&&lineClear(s,a,m,opaque);}
 function sightPolygon(s,a,half,limit,filter){let steps=s.cfg.night?40:80,offsets=Array.from({length:steps+1},(_,i)=>-half+2*half*i/steps),walls=s.obs.filter(o=>filter(o)&&Math.hypot(Math.max(o.x-a.x,0,a.x-o.x-o.width),Math.max(o.y-a.y,0,a.y-o.y-o.height))<=limit);for(let o of walls)for(let x of [o.x,o.x+o.width])for(let y of [o.y,o.y+o.height]){let d=diff(Math.atan2(y-a.y,x-a.x),a.aim);for(let eps of [-.0001,0,.0001])if(Math.abs(d+eps)<=half)offsets.push(d+eps)}return offsets.sort((x,y)=>x-y).map(z=>{let angle=a.aim+z,dx=Math.cos(angle)*limit,dy=Math.sin(angle)*limit,t=Math.min(1,dx>0?(s.w-a.x)/dx:dx<0?-a.x/dx:Infinity,dy>0?(s.h-a.y)/dy:dy<0?-a.y/dy:Infinity);for(let o of walls){
 const ex=a.x+dx*t,ey=a.y+dy*t;
 if(o.x>Math.max(a.x,ex)||o.x+o.width<Math.min(a.x,ex)||
    o.y>Math.max(a.y,ey)||o.y+o.height<Math.min(a.y,ey))continue;
 t=clipLight(a.x,a.y,dx,dy,o,t);
}return [a.x+dx*t,a.y+dy*t]})}
 function visionPolygon(s,a){if(!a||a.state!=='active'||inSmoke(s,a))return [];let smoke=false;return sightPolygon(s,a,s.cfg.fov*Math.PI/360,smoke?NEAR_VISION:s.cfg.night?Math.min(s.cfg.range||9,9):s.cfg.range||Math.hypot(s.w,s.h),smoke?hardOpaque:opaque)}
 function proximityPolygon(s,a){return !a||a.state!=='active'||inSmoke(s,a)?[]:sightPolygon(s,a,Math.PI,NEAR_VISION,opaque)}

// === Roster and team perception ===
function playerLimit(mode){return mode==='team'||mode==='ffa'?16:8}
const BOT_DIFFICULTIES67=['easy','normal','hard','expert'];
function botOverride67(cfg,id){const value=cfg.botDifficulties67?.[id];return BOT_DIFFICULTIES67.includes(value)?value:null;}
function botDifficulty67(s,t){return (t?.companion?botOverride67(s.cfg,t.id):null)||(BOT_DIFFICULTIES67.includes(s.cfg.difficulty)?s.cfg.difficulty:'normal');}
function setBotDifficulty67(cfg,id,value){if(value!=='match'&&!BOT_DIFFICULTIES67.includes(value))return false;const next={...cfg.botDifficulties67};if(value==='match')delete next[id];else next[id]=value;cfg.botDifficulties67=next;return true;}
function rosterFor(players,cfg,slots=playerLimit(cfg.mode)){let mode=cfg.mode==='custom'?cfg.customRule:cfg.mode,cap=Math.min(playerLimit(cfg.mode),cfg.maxPlayers||8,slots),r=players.slice(0,cap).map((p,i)=>({...p,team:mode==='team'?(p.team||['blue','red'][i%2]):p.team})),n=Math.min(7,Math.max(0,Math.floor(Number(cfg.aiTeammates)||0)));if(mode==='ffa'||cfg.manualBots63)n=0;let team=r[0]?.team||'blue';if(mode==='team'){let other=team==='blue'?'red':'blue';let available=Math.max(0,cap-r.length);let missing=r.some(p=>p.team===other)?0:1;n=Math.min(n,Math.max(0,available-missing),Math.max(0,8-r.filter(p=>p.team===team).length));for(let i=0;i<n;i++)r.push(allyBot(i,team,r[0]));while(!cfg.manualBots63&&r.length<cap&&r.filter(p=>p.team===other).length<r.filter(p=>p.team===team).length){r.push({id:'opponent-bot-'+r.length,name:'Rival AI '+(r.filter(p=>p.ai&&p.team===other).length+1),color:'#b94d48',ai:true,team:other})}}else{for(let i=0,count=Math.min(n,Math.max(0,cap-r.length));i<count;i++)r.push(allyBot(i,'players',r[0]));if(mode==='ffa'&&!cfg.manualBots63&&r.length<2&&cap>=2)r.push({id:'practice-bot',name:'Practice bot',color:'#b94d48',ai:true})}if(mode==='team')for(const side of ['blue','red']){
 const members=r.filter(p=>p.team===side),captain=members.filter(p=>!p.ai&&p.connected!==false).sort((a,b)=>(a.teamSince||0)-(b.teamSince||0))[0]||members[0];
 if(captain)for(const p of members){
  p.captain=p.id===captain.id;p.teamName='Team '+(captain.ai?(side==='blue'?'Blue AI':'Red AI'):captain.name);
  p.color=captain.color||(side==='blue'?'#347fc5':'#b94d48');p.secondary=captain.secondary||'#242824';
  if(p.emblemColorMode==='pattern')p.emblemColor=p.secondary;
 }
}
// Cooperative campaign bots mirror the host's current design, including explicitly added bots.
const leader=mode==='campaign'?r.find(p=>!p.ai):null;
const usedEmblems=new Set(mode==='campaign'?r.filter(p=>!p.ai).map(p=>p.emblem):[]);
let counters={};for(let p of r){let k=mode==='team'?p.team:'players',i=counters[k]||0;counters[k]=i+1;p.callsign=['Alpha','Bravo','Charlie','Delta','Echo','Foxtrot','Golf','Hotel','India','Juliett','Kilo','Lima','Mike','November','Oscar','Papa'][i]||'AI';if(p.ai){p.name=p.nick=p.callsign;p.botDifficultyOverride67=botOverride67(cfg,p.id);p.botDifficulty67=p.botDifficultyOverride67||cfg.difficulty||'normal';
 if(leader){
  p.color=leader.secondary||'#ffffff';p.secondary=leader.color||TYPES.player[6];p.pattern=leader.pattern||'solid';
  p.emblemColorMode='pattern';p.emblemColor=p.secondary;
  let index=AI_EMBLEMS36.indexOf(aiEmblem36(p.callsign,0));
  for(let n=0;n<AI_EMBLEMS36.length&&usedEmblems.has(AI_EMBLEMS36[index]);n++)index=(index+1)%AI_EMBLEMS36.length;
  p.emblem=AI_EMBLEMS36[index];usedEmblems.add(p.emblem);
 }else if(mode!=='campaign'||p.id.startsWith('ally-bot-')){p.emblem=aiEmblem36(p.id,cfg.emblemSeed36);if(!p.id.startsWith('ally-bot-')){p.emblemColorMode='pattern';p.emblemColor=p.secondary||'#fff'}}
}}return r}
const AI_EMBLEMS36=["skull", "crossbones", "bolt", "flame", "bull", "wolf", "eagle", "shark", "dragon", "star", "shield", "crown", "target", "number", "skullbones", "swords", "radiation", "biohazard", "spider", "scorpion", "bear", "lion", "snake", "trident", "spade", "diamond", "wings", "mountain", "brokenheart", "moonNew", "crescent", "moonFirst", "moonWaxGibbous", "moonFull", "moonWanGibbous", "moonLast", "moonWanCrescent", "chessKing", "chessQueen", "chessRook", "chessBishop", "chessKnight", "chessPawn"];function aiEmblem36(id,seed=0){let h=(Number(seed)||0)>>>0;for(let ch of String(id))h=Math.imul(h^ch.charCodeAt(0),16777619)>>>0;return AI_EMBLEMS36[h%AI_EMBLEMS36.length]}
function allyBot(i,team,leader={}){return {id:'ally-bot-'+i,name:'AI Teammate '+(i+1),nick:'AI '+(i+1),color:leader.secondary||'#ffffff',pattern:leader.pattern||'solid',secondary:leader.color||TYPES.player[6],emblemColorMode:leader.emblemColorMode||'pattern',emblemColor:leader.emblemColorMode==='custom'?(leader.emblemColor===leader.color?leader.secondary:leader.emblemColor===leader.secondary?leader.color:leader.emblemColor):leader.color||TYPES.player[6],ai:true,team}}
function detected(s,a,b){if(b.state&&(inSmoke(s,a)||inSmoke(s,b)))return false;return b.state!=='destroyed'&&inCone(s,a,b)&&!(b.type==='white'&&b.state==='active'&&s.t>b.reveal&&dist(a,b)>=2.5)}
function teamSees(s,team,b){return s.tanks.some(a=>a.team===team&&sameFloor(s,a,b)&&detected(s,a,b))}
function seen(s,a,b){if(b.state==='destroyed')return false;if(a.id===b.id)return true;if(a.team===b.team)return true;if(inSmoke(s,b)||inSmoke(s,a))return false;if(!sameFloor(s,a,b))return false;if(b.state==='burning')return true;if(s.cfg.visibility==='full')return !(b.type==='white'&&s.t>b.reveal&&!(dist(a,b)<2.5&&lineClear(s,a,b,opaque)));return s.cfg.visibility==='individual'?detected(s,a,b):teamSees(s,a.team,b)}
// AI uses actual cone sightings for targeting; radar supplies only frozen, temporary search contacts.
// Snapshot positions and observed motion; no references to live opponent objects are retained.
function flashlightHints(s){if(!s.cfg.night||s.t<(s.nextLightHints||0))return;s.nextLightHints=s.t+.25;for(let b of s.tanks){if(b.state!=='active'||b.type==='homing'||inSmoke(s,b))continue;let half=s.cfg.fov*Math.PI/360,limit=inSmoke(s,b)?1:Math.min(s.cfg.range||9,9);for(let a of s.tanks){if(!a.ai||a.state!=='active'||inSmoke(s,a)||a.team===b.team||!sameFloor(s,a,b)||dist(a,b)>limit*2||detected(s,a,b))continue;let point=null;outer:for(let i=0;i<=8;i++){let angle=b.aim-half+i*half/4;for(let d=.75;d<=limit;d+=.75){let p={x:b.x+Math.cos(angle)*d,y:b.y+Math.sin(angle)*d};if(p.x<0||p.x>=s.w||p.y<0||p.y>=s.h||!sameFloor(s,b,p)||!lineClear(s,b,p,inSmoke(s,b)?hardOpaque:opaque))break;if(inCone(s,a,p)){point=p;break outer}}}if(point){let memory=s.contacts[a.team]??=Object.create(null);memory['light-'+b.id]={id:'light-'+b.id,x:point.x,y:point.y,state:'active',at:s.t,vx:0,vy:0,source:'flashlight'};}}}}
const MEMORY={easy:[1,1,10],normal:[3,2,20],hard:[5,4,40],expert:[Infinity,Infinity,60]};
function memoryRules(s,t){return MEMORY[botDifficulty67(s,t)]||MEMORY.normal}
function botContacts(s,t){let [cap]=memoryRules(s,t);let records=(inSmoke(s,t)?[]:(s.visibleContacts?.[t.team]||[])).slice().sort((a,b)=>Number(b.state==='active')-Number(a.state==='active')||rampTravel(s,t,a)-rampTravel(s,t,b));let tracked=records.slice(0,cap);t.trackedContacts=tracked.map(a=>({...a}));return tracked}
function memoryRecords(s,t){let [cap,radarCap,ttl]=memoryRules(s,t);let all=Object.values(s.contacts?.[t.team]||{}).filter(m=>!(t.contactRetry35?.[m.id]>s.t)&&m.state==='active'&&(s.t-m.at<=ttl||['brown','green'].includes(m.type))&&!(t.searchedContacts?.[m.id]>=m.at));let sort=(a,b)=>{let claim=m=>s.tanks.filter(q=>q!==t&&q.team===t.team&&q.state==='active'&&q.searchContact===m.id).length;return (rampTravel(s,t,a)+claim(a)*3+(s.t-a.at)*.12)-(rampTravel(s,t,b)+claim(b)*3+(s.t-b.at)*.12)};let direct=all.filter(m=>m.source!=='radar').sort(sort).slice(0,cap),radar=all.filter(m=>m.source==='radar').sort(sort).slice(0,radarCap);t.rememberedRadar=radar.map(a=>({...a}));return direct.concat(radar).sort(sort)}

// === AI contact memory ===
function perceive(s){
 let teams=[...new Set(s.tanks.map(t=>t.team))];s.contacts??=Object.create(null);s.visibleContacts=Object.create(null);flashlightHints(s);
 for(let team of teams){let memory=s.contacts[team]??=Object.create(null),visible=s.visibleContacts[team]=[];
  // A radar ping is a single sampled position, not a live sighting. All teams receive the same sweep.
  for(let p of s.blips){if(p.team===team||p.until<=s.t||!p.id)continue;let old=memory[p.id];if(!old||old.at<p.at)memory[p.id]={id:p.id,x:p.x,y:p.y,state:p.state,type:p.type,at:p.at,vx:0,vy:0,source:'radar'};}
   for(let p of Object.values(s.gunContacts||{})){if(p.team===team||p.until<=s.t)continue;let old=memory[p.id];if(!old||old.at<p.at)memory[p.id]={id:p.id,x:p.x,y:p.y,state:'active',at:p.at,vx:0,vy:0,source:'gunfire'};}
  for(let b of s.tanks){if(b.team===team||inSmoke(s,b)||!(teamSees(s,team,b)||team==='players'&&s.cfg.visibility==='full'&&b.state!=='destroyed'||team==='players'&&b.state==='burning'&&s.tanks.some(a=>a.team===team&&a.state!=='destroyed'&&sameFloor(s,a,b))))continue;if(team==='players'&&b.team==='enemy'){s.discovered??={};let k=b.boss?s.name+'|'+b.type:b.type;s.discovered[k]={type:b.type,name:b.boss?s.name.replace(/^BOSS: /,''):b.type};}let old=memory[b.id],dt=old?s.t-old.at:0,dx=old?b.x-old.x:0,dy=old?b.y-old.y:0,continuous=!old?.source&&dt>0&&dt<.35,moving=continuous&&Math.hypot(dx,dy)>.015;
   let rec={id:b.id,x:b.x,y:b.y,state:b.state,type:b.type,at:s.t,vx:moving?clamp(dx/dt,-4,4):0,vy:moving?clamp(dy/dt,-4,4):0};memory[b.id]=rec;delete memory['light-'+b.id];visible.push(rec);
  }
  const ttl=Math.max(memoryRules(s)[2],...s.tanks.filter(t=>t.team===team&&t.ai).map(t=>memoryRules(s,t)[2]));
  for(let id of Object.keys(memory))if(s.t-memory[id].at>ttl&&!['brown','green'].includes(memory[id].type))delete memory[id];
 }
}
 function rememberedGoal(s,t){let records=memoryRecords(s,t);if(!records.length){t.searchContact=null;return null}let m=records.find(a=>a.id===t.searchContact&&s.t<(t.searchCommitUntil||0))||records[0];if(t.searchContact!==m.id){t.searchContact=m.id;t.searchCommitUntil=s.t+4;t.searchArrivedAt=null;t.observe33=null}if(!sameFloor(s,t,m))return {x:m.x,y:m.y};
 // Inspection requires the actual vision cone, unobstructed sight and proximity, never distance alone.
 let clear=inCone(s,t,m)&&lineClear(s,t,m,opaque);if(clear&&!s.visibleContacts?.[t.team]?.some(a=>a.id===m.id)){t.searchArrivedAt??=s.t;if(s.t-t.searchArrivedAt>1.2){t.searchedContacts??={};t.searchedContacts[m.id]=m.at;t.searchContact=null;t.observe33=null;return null}}else t.searchArrivedAt=null;
 let p=observationGoal(s,t,m);if(p)return {...p,contact:{x:m.x,y:m.y}};t.task='Route blocked';t.contactRetry35??={};t.contactRetry35[m.id]=s.t+3;return null;}

function botSeed(t){return [...t.id].reduce((n,c)=>(n*31+c.charCodeAt(0))%997,0)*.37}
function approaching(b,p,r=.65){let speed2=b.dx*b.dx+b.dy*b.dy;if(b.mortar||!speed2)return false;let dt=((p.x-b.x)*b.dx+(p.y-b.y)*b.dy)/speed2;return dt>=0&&dt<.45&&Math.hypot(b.x+b.dx*dt-p.x,b.y+b.dy*dt-p.y)<r}
function rescueRisk(s,t,a,contacts){let risk=0;for(let e of contacts){if(e.state!=='active')continue;if(dist(e,a)<6&&lineClear(s,e,a))risk+=3;if(dist(e,t)<3.2&&lineClear(s,e,t))risk+=2}if(s.shots.some(b=>b.owner!==t.id&&(approaching(b,t)||approaching(b,a)||b.mortar&&Math.min(dist({x:b.tx,y:b.ty},t),dist({x:b.tx,y:b.ty},a))<MORTAR_BLAST+.3)))risk+=6;if(s.mines.some(m=>!m.dead&&sameFloor(s,t,m)&&dist(m,a)<MINE_RADIUS))risk+=6;return risk}
function planRescues(s){s.rescuePlan=Object.create(null);if(!s.cfg.revive)return;let assigned=new Set();let down=s.tanks.filter(a=>a.state==='burning').sort((a,b)=>Number((b.helpUntil||0)>s.t)-Number((a.helpUntil||0)>s.t)||a.burnEnd-b.burnEnd);for(let a of down){let called=(a.helpUntil||0)>s.t,choices=[];for(let t of s.tanks){if(t.team!==a.team||!t.ai||t.state!=='active'||assigned.has(t.id)||t.type==='homing'||!TYPES[t.type][0]||!(t.type==='player'||s.cfg.enemyRevive))continue;let d=rampTravel(s,t,a),remaining=s.cfg.repair-(t.repairing===a.id?t.repair:0),travel=Math.max(0,d-.85)/TYPES[t.type][0];if(!lineClear(s,t,a,blocksMove))travel+=.75;if(a.burnEnd-s.t<remaining+travel+.12)continue;let risk=rescueRisk(s,t,a,s.visibleContacts[t.team]||[]);if(risk>=(called?6:3))continue;choices.push({t,score:travel+risk*.7-(t.repairing===a.id?1.5:0)})}choices.sort((a,b)=>a.score-b.score);if(choices.length){let t=choices[0].t;assigned.add(t.id);s.rescuePlan[t.id]=a.id}}}

// === Terrain, towing and movement ===
function free(s,x,y,skip=null,r=R){return x>=r&&y>=r&&x<=s.w-r&&y<=s.h-r&&!s.obs.some(o=>o.x<=x+r&&o.y<=y+r&&o.x+o.width>=x-r&&o.y+o.height>=y-r&&blocksMove(o)&&Math.hypot(x-clamp(x,o.x,o.x+o.width),y-clamp(y,o.y,o.y+o.height))<r)&&!s.tanks.some(t=>t!==skip&&t.state!=='destroyed'&&Math.hypot(t.x-x,t.y-y)<r+R-.001)}
function towTarget(s,t){return t.towing?s.tanks.find(a=>a.id===t.towing&&a.state==='burning'&&a.towedBy===t.id):null}
function releaseTow(s,t){let a=s.tanks.find(a=>a.id===t.towing);if(a?.towedBy===t.id)a.towedBy=null;t.towing=null;t.towLength=0;t.hookAt=0;t.hookUntil=0;t.towPath38=[]}
function clearTow(s,t){releaseTow(s,t);if(t.towedBy){let a=s.tanks.find(a=>a.id===t.towedBy);if(a)releaseTow(s,a);t.towedBy=null}}
function rescueAction41(s,id,visible=null){let t=s.tanks.find(a=>a.id===id);if(!t||!s.cfg.revive)return {label:'TOW',enabled:false};if(t.state==='burning')return {label:'HELP',enabled:true};if(t.state!=='active')return {label:'TOW',enabled:false};if(t.repairing)return {label:'CANCEL REVIVE',enabled:true};let candidates=s.tanks.filter(a=>a!==t&&a.state==='burning'&&sameFloor(s,t,a)&&(!visible||visible.has(a.id))),near=a=>dist(t,a)<=1.06&&lineClear(s,t,a,solid)||t.towing===a.id&&dist(t,a)<=1.5;if(candidates.some(a=>a.team===t.team&&near(a)))return {label:'REVIVE',enabled:true};if(t.armor>0&&s.tanks.some(a=>a!==t&&a.team===t.team&&a.state==='active'&&a.armor<MAX_PLAYER_ARMOR&&sameFloor(s,t,a)&&near(a)))return {label:'DONATE',enabled:true};return {label:'TOW',enabled:false};}
function towToggle(s,t){if(t.type==='homing')return;if(t.towing){releaseTow(s,t);return}if(t.state!=='active'||!s.cfg.revive)return;let a=s.tanks.filter(a=>a.state==='burning'&&!a.towedBy&&dist(t,a)<=TOW_RANGE&&lineClear(s,t,a,blocksMove)).sort((a,b)=>Number(b.id===t.repairing)-Number(a.id===t.repairing)||dist(t,a)-dist(t,b))[0];if(a){t.towing=a.id;t.towLength=Math.max(.9,dist(t,a));t.hookAt=s.t;t.hookUntil=s.t+dist(t,a)/20;a.towedBy=t.id;a.lastTowBy=t.id;t.towPath38=[]}}
function towPath38(s,t,a){let pts=t.towPath38??=[];let clear=(u,v)=>lineClear(s,u,v,solid)&&!s.obs.some(o=>solid(o)&&rectHit(u.x,u.y,v.x-u.x,v.y-u.y,o,R-.025));if(!pts.length)pts.push({x:t.x,y:t.y});let last=pts.at(-1);if(dist(last,t)>.12)pts.push({x:t.x,y:t.y});if(pts.length>160)pts.splice(1,pts.length-160);while(pts.length>1&&clear(a,pts[1]))pts.shift();if(clear(a,t)){pts.length=0;pts.push({x:t.x,y:t.y})}return pts;}
function towMove(s,t,a,dx,dy){let saved=s.tanks.map(q=>[q,q.x,q.y,q.body]),old=(t.towPath38||[]).map(p=>({...p}));if(!pushStep34(s,t,dx,dy))return;let pts=towPath38(s,t,a),length=0,prev=a;for(let p of [...pts,t]){length+=dist(prev,p);prev=p;}if(length>Math.max(1.08,t.towLength)+.12){pullTow38(s,t,a,Math.hypot(dx,dy)+.07);let now=0;prev=a;for(let p of [...towPath38(s,t,a),t]){now+=dist(prev,p);prev=p;}if(now>Math.max(1.08,t.towLength)+.42&&now>=length-.02){for(let [q,x,y,body] of saved){q.x=x;q.y=y;q.body=body}t.towPath38=old;}}}
function pullTow38(s,t,a,amount){let pts=towPath38(s,t,a),p=pts[0]||t,d=dist(a,p);if(d<.12&&pts.length>1){pts.shift();p=pts[0];d=dist(a,p)}if(d<.01)return;let angle=ang(a,p),k=Math.min(amount,d,Math.max(0,d-(pts.length===1?.9:0)));if(k<=0)return;let opts=[angle,angle+.38,angle-.38,angle+.78,angle-.78,angle+Math.PI/2,angle-Math.PI/2];for(let z of opts){let x=a.x+Math.cos(z)*k,y=a.y+Math.sin(z)*k;if(Math.hypot(x-p.x,y-p.y)>d+.005)continue;if(!terrainFree34(s,x,y)||!lineClear(s,a,{x,y},solid)||s.tanks.some(b=>b!==a&&b.state!=='destroyed'&&dist(b,{x,y})<2*R-.001))continue;a.body=ang(a,{x,y});a.x=x;a.y=y;return;}}
function retractTow(s,t){let a=towTarget(s,t);if(!a||s.t<(t.hookUntil||0))return;pullTow38(s,t,a,7*DT);let pts=towPath38(s,t,a),d=0,p=a;for(let q of [...pts,t]){d+=dist(p,q);p=q;}t.towLength=Math.max(.9,Math.min(t.towLength||d,d));}
// A short visual lead for the shooter's own missile. Stop at the first
// visible obstacle. Only the fixed-step simulation decides impacts and banks.
function previewShot(s,b,seconds){
 const dx=b.dx*seconds,dy=b.dy*seconds;
 let f=1;
 const wall=aimEnd(s,b,Math.atan2(dy,dx),Math.hypot(dx,dy));
 if(wall.d<=0||seconds<=0)return b;
 f=Math.min(f,wall.d/Math.hypot(dx,dy));
 for(const a of s.tanks)if(a.state!=='destroyed'&&(a.id!==s.own||b.cleared))
  f=Math.min(f,circleHit(b.x,b.y,dx,dy,a,R+.065)??1);
 for(const a of s.mines)f=Math.min(f,circleHit(b.x,b.y,dx,dy,a,MINE_SIZE+.065)??1);
 for(const a of s.shots)if(a.id!==b.id&&!a.mortar)
  f=Math.min(f,circleHit(b.x,b.y,dx,dy,a,.14)??1);
 return {...b,x:b.x+dx*f,y:b.y+dy*f,age:b.age+seconds*f};
}
function aimEnd(s,t,angle,limit=Infinity){let dx=Math.cos(angle),dy=Math.sin(angle),r=.065,d=Math.max(0,Math.min(limit,dx>0?(s.w-r-t.x)/dx:dx<0?(r-t.x)/dx:Infinity,dy>0?(s.h-r-t.y)/dy:dy<0?(r-t.y)/dy:Infinity));for(let o of s.obs)if(solid(o)){let h=rectHit(t.x,t.y,dx*d,dy*d,o,r);if(h)d*=h.t}return {x:t.x+dx*d,y:t.y+dy*d,d}}
// v0.34 movement: swept small axis steps, transactional pushes and no artificial wall drift.
function terrainFree34(s,x,y){return x>=R&&y>=R&&x<=s.w-R&&y<=s.h-R&&!s.obs.some(o=>blocksMove(o)&&Math.hypot(x-clamp(x,o.x,o.x+o.width),y-clamp(y,o.y,o.y+o.height))<R-1e-8)}
function opposing34(s,a,b,dx,dy){let u=s.intents34?.[a.id]||{},v=s.intents34?.[b.id]||{},un=Math.hypot(u.x||0,u.y||0),vn=Math.hypot(v.x||0,v.y||0);if(un<.04||vn<.04)return false;let dot=((u.x||0)*(v.x||0)+(u.y||0)*(v.y||0))/(un*vn),d=Math.hypot(dx,dy);return dot<-.995&&d>0&&((v.x||0)*dx+(v.y||0)*dy)/(vn*d)<-.1;}
function pushAxis41(s,t,dx,dy){if(Math.hypot(dx,dy)<1e-9)return false;let saved=new Map(),axis=dx?'x':'y',other=dx?'y':'x',sign=Math.sign(dx||dy),visiting=new Set(),clearance=2*R-.001;
 function shift(a,amount){if(visiting.has(a)||a.state==='destroyed'||a.towedBy)return false;visiting.add(a);if(!saved.has(a))saved.set(a,{x:a.x,y:a.y});let nx=a.x+(axis==='x'?amount:0),ny=a.y+(axis==='y'?amount:0);if(!terrainFree34(s,nx,ny)){visiting.delete(a);return false;}if(a.type==='homing'&&a.state==='active'){let enemy=s.tanks.find(b=>b!==a&&b.team!==a.team&&b.state!=='destroyed'&&sameFloor(s,a,b)&&Math.hypot(nx-b.x,ny-b.y)<=2*R+.005);if(enemy){destroy(s,a,{owner:a.id,team:a.team,kind:'self',contactTarget42:enemy.id,contactDamage42:a.armor+1});visiting.delete(a);return false;}}else{let h=s.tanks.find(b=>b.type==='homing'&&b.state==='active'&&b.team!==a.team&&sameFloor(s,a,b)&&Math.hypot(nx-b.x,ny-b.y)<=2*R+.005);if(h){destroy(s,h,{owner:h.id,team:h.team,kind:'self',contactTarget42:a.id,contactDamage42:h.armor+1});}}a.x=nx;a.y=ny;
 for(let b of s.tanks){if(b===a||b.state==='destroyed'||!sameFloor(s,a,b)||dist(a,b)>=clearance-1e-8)continue;if(visiting.has(b)){visiting.delete(a);return false;}let lateral=b[other]-a[other],ahead=(b[axis]-a[axis])*sign,needed=Math.sqrt(Math.max(0,clearance*clearance-lateral*lateral))-ahead;if(ahead<-.001||opposing34(s,a,b,dx,dy)||b.towing||a.ai&&a.team===b.team&&s.pickups?.some(p=>p.user===b.id||!b.ai&&dist(b,p)<.72&&!b.stationMoving&&b.armor<stationLimit(b))||needed>0&&!shift(b,sign*(needed+1e-6))){visiting.delete(a);return false;}}
 visiting.delete(a);return true;}
 if(!shift(t,dx||dy)){for(let [a,p] of saved){a.x=p.x;a.y=p.y}return false;}return true;}
function pushStep34(s,t,dx,dy){
 if(pushAxis41(s,t,dx,dy))return true;
 return slideCorner(s,t,dx,dy);
}
function slideCorner(s,t,dx,dy){
 if(t.state!=='active'||!Math.hypot(dx,dy))return false;
 let axis=dx?'x':'y',other=dx?'y':'x',nx=t.x+dx,ny=t.y+dy;
 let walls=s.obs.filter(o=>blocksMove(o)&&o.type!=='barrel'&&Math.hypot(nx-clamp(nx,o.x,o.x+o.width),ny-clamp(ny,o.y,o.y+o.height))<R-1e-8);
 if(!walls.length)return false;
 let size=other==='x'?'width':'height',side=t[other],dirs=[];
 for(let o of walls){let lo=o[other],hi=lo+o[size];if(side-R<lo&&side>=lo-R)dirs.push(-1);if(side+R>hi&&side<=hi+R)dirs.push(1);}
 let k=Math.hypot(dx,dy);
 for(let d of [...new Set(dirs)]){if(!walls.every(o=>d<0?side-R<o[other]:side+R>o[other]+o[size]))continue;let x=t.x+(axis==='y'?d*k:0),y=t.y+(axis==='x'?d*k:0);if(!terrainFree34(s,x,y)||s.obs.some(o=>!o.dead&&(o.type==='pit'||o.type==='gate'&&o.openUntil-s.t<1)&&Math.hypot(x-clamp(x,o.x,o.x+o.width),y-clamp(y,o.y,o.y+o.height))<R)||s.tanks.some(a=>a!==t&&a.state!=='destroyed'&&sameFloor(s,t,a)&&dist(a,{x,y})<2*R-.001))continue;t.x=x;t.y=y;return true;}
 return false;
}
function barrelContact34(s,t,dx,dy){if(Math.hypot(dx,dy)<1e-7){t.barrelPress34=null;return;}let barrels=s.obs.filter(o=>!o.dead&&o.type==='barrel'&&sameFloor(s,t,o)&&Math.hypot(t.x-clamp(t.x,o.x,o.x+o.width),t.y-clamp(t.y,o.y,o.y+o.height))<=R+.075&&Math.hypot(t.x+dx-clamp(t.x+dx,o.x,o.x+o.width),t.y+dy-clamp(t.y+dy,o.y,o.y+o.height))<R-1e-8);let b=barrels[0];if(!b){t.barrelPress34=null;return}let p=t.barrelPress34;if(!p||p.id!==b.id||s.t-p.last>DT*1.5)p={id:b.id,time:0,last:s.t};p.time+=DT;p.last=s.t;t.barrelPress34=p;b.pressUntil34=s.t+.035;b.pressProgress34=p.time/.5;if(p.time+1e-8>=.5){t.barrelPress34=null;boomBarrel(s,b,{owner:t.id,team:t.team,kind:'barrel',contact34:true});}}
function move(s,t,x,y){if(t.station){let p=s.pickups.find(p=>p.id===t.station&&p.user===t.id);if(p&&stationEligible(s,t,p)){t.barrelPress34=null;return}clearStation35(s,t);}let n=Math.hypot(x,y);if(n>1){x/=n;y/=n;n=1}let a=towTarget(s,t);if(t.towing&&!a)releaseTow(s,t);let speed=TYPES[t.type][0]*(t.type==='hunter'&&((s.t+botSeed(t))%4)>2.6?.67:1)*(a?TOW_SPEED:1);if(n>.04)t.body+=clamp(diff(Math.atan2(y,x),t.body),-DT*(t.ai?6:12.56),DT*(t.ai?6:12.56));let dx=x*speed*DT,dy=y*speed*DT;if(t.ai&&s.obs.some(o=>!o.dead&&o.type==='pit'&&Math.hypot(t.x+dx-clamp(t.x+dx,o.x,o.x+o.width),t.y+dy-clamp(t.y+dy,o.y,o.y+o.height))<Math.min(R+.05,Math.hypot(t.x-clamp(t.x,o.x,o.x+o.width),t.y-clamp(t.y,o.y,o.y+o.height))-.000001))){dx=0;dy=0;}if(t.ai&&s.obs.some(o=>o.type==='gate'&&o.open&&o.openUntil-s.t<Math.max(1,(Math.min(o.width,o.height)+2*R)/Math.max(.1,speed)+.35)&&Math.hypot(t.x-clamp(t.x,o.x,o.x+o.width),t.y-clamp(t.y,o.y,o.y+o.height))>=R&&Math.hypot(t.x+dx-clamp(t.x+dx,o.x,o.x+o.width),t.y+dy-clamp(t.y+dy,o.y,o.y+o.height))<R)){dx=0;dy=0;t.think=0;resetNav(t);}if(t.ai&&s.pickups.some(p=>stationFriendly42(s,t,p)&&dist({x:t.x+dx,y:t.y+dy},p)<Math.min(1.25,dist(t,p)-.0001))){dx=0;dy=0;}barrelContact34(s,t,dx,dy);if(t.state!=='active')return;let go=(dx,dy)=>{if(!dx&&!dy)return;if(a)towMove(s,t,a,dx,dy);else pushStep34(s,t,dx,dy)};go(dx,0);if(t.state==='active')go(0,dy);}


// === Map construction and tank initialization ===
const scales=[[24,14],[26,16],[28,17],[30,18],[32,20],[34,22],[38,22],[40,24]];
function scaleMap(map,n,extra){let m=copy(map),[w,h]=scales[clamp(n,1,8)-1],dx=Math.floor((w-m.width)/2),dy=Math.floor((h-m.height)/2);if(dx<0||dy<0){w=m.width;h=m.height;dx=dy=0}m.width=w;m.height=h;for(let o of [...m.obstacles,...m.enemies,...m.playerSpawnSlots]){o.x+=dx;o.y+=dy}let occupied=(x,y)=>m.obstacles.some(o=>x>=o.x&&x<o.x+o.width&&y>=o.y&&y<o.y+o.height)||[...m.enemies,...m.playerSpawnSlots].some(o=>Math.hypot(o.x-x,o.y-y)<1.6);let wanted=extra??Math.min(14,Math.round(m.enemies.length*(1+(n-1)*.30))),types=m.enemies.map(e=>e.type).filter(t=>!BOSSES[t]);for(let j=0;j<1000&&m.enemies.length<wanted;j++){let x=Math.floor(w*.55)+(j*7+3)%(w-Math.floor(w*.55)-1),y=1+(j*11+Math.floor(j/13))%(h-2);if(!occupied(x,y))m.enemies.push({id:'extra'+j,type:types[m.enemies.length%types.length]||'brown',x,y,headingDegrees:180})}if(n>=2){for(let x of [1,w-2])for(let y of [2,Math.floor(h/2)+2]){let len=Math.min(3,h-y-1);if(len>1&&Array.from({length:len},(_,i)=>!occupied(x,y+i)).every(Boolean))m.obstacles.push({id:'extension'+x+'-'+y,type:'solid_wall',x,y,width:1,height:len})}}return m}
// Keep the original tabletop for small matches. Each pair on the large
// board is related by a half turn. Even/odd slots are blue/red in Team Battle.
function shuffle57(items){
 const a=items.slice();
 for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}
 return a;
}
// Mirror the approach to each ramp and leave a protected lane around each base.
function gallery57(n,mode){
 const ffa=mode==='ffa',wide=n>8,w=wide?36:28,h=wide?22:18,X=w/2,Y=h/2;
 const obstacles=[],ramps=[],playerSpawnSlots=[];
 function pair(f,x,y,width,height,type='solid_wall'){
  for(const [a,b] of [[x,y],[w-x-width,h-y-height]])
   obstacles.push({id:'gallery-'+obstacles.length,type,x:a,y:b,width,height,floor:f});
 }
 for(const x of [4,w-5])for(const y of [3,h-4])ramps.push({x,y,floor:0,to:1});
 for(const [x,y] of [[X-3,Y-2],[X+2,Y+1]])ramps.push({x,y,floor:0,to:1});
 const starts=ffa?[[1,1],[1,h-2],[X-3,1],[X-3,h-2],[1,Y-1],[6,Y+1],[X-3,Y-4],[X-3,Y+3]]:
 [[1,2],[1,h-3],[2,Y-2],[2,Y+1],[5,1],[5,h-2],[5,Y-3],[5,Y+2]];
 for(const [x,y] of starts.slice(0,wide?8:4))for(const [a,b] of [[x,y],[w-1-x,h-1-y]])
  playerSpawnSlots.push({x:a,y:b,headingDegrees:Math.atan2(Y-.5-b,X-.5-a)*180/Math.PI});
 pair(0,3,1,1,3);pair(0,3,h-4,1,3);pair(0,4,Y-2,1,4);
 pair(0,7,2,1,4);pair(0,7,h-6,1,4);pair(0,X-2,2,1,2,'breakable_wall');
 pair(0,X-1,Y-2,1,3,'glass_wall');pair(0,X-5,Y,2,1,'breakable_wall');
 pair(0,6,Y-2,1,1,'barrel');
 if(!ffa){pair(0,9,1,1,2);pair(0,2,Y+2,2,1);pair(1,4,6,2,1,'breakable_wall');pair(1,X-3,1,1,2);}if(ffa){pair(0,X,0,1,3);pair(0,1,Y-3,2,1);pair(0,X-4,h-3,2,1)}
 // Gate shortcuts between existing cover and new screen walls, with a plate on either side.
 function gatePair(f,x,y,width,height,plates){
  for(const turn of [false,true]){
   const rot=(a,b,u,v)=>turn?[w-a-u,h-b-v]:[a,b];
   const linkId='gallery-gate-'+obstacles.length;let [a,b]=rot(x,y,width,height);
   obstacles.push({id:linkId,type:'gate',x:a,y:b,width,height,floor:f,linkId,openSeconds:8});
   for(const [px,py] of plates){let [u,v]=rot(px,py,1,1);obstacles.push({id:linkId+'-plate-'+u+'-'+v,type:'pressure_plate',x:u,y:v,width:1,height:1,floor:f,linkId});}
  }
 }
 if(ffa){
  // Split the foundry's lower cross-screen; fight through the gate or take a ramp.
  pair(0,X-4,Y-5,1,2);pair(0,X-4,Y-1,1,1);
  gatePair(0,X-4,Y-3,1,2,[[X-5,Y-2],[X-2,Y-2]]);
 }else{
  // Viaduct access through the central bunker wall, plus a separate upper-deck route.
  pair(0,X-5,Y-4,2,1);pair(0,X-1,Y-4,1,1);
  gatePair(0,X-3,Y-4,2,1,[[X-2,Y-5],[X-2,Y-3]]);
 }
 // The two rail-lined crossings and a transverse catwalk span four open shafts.
 for(const x of [6,X+1])for(const y of [4,Y+2])
  obstacles.push({id:'shaft-'+obstacles.length,type:'pit',x,y,width:X-7,height:Y-6,floor:1});
 pair(1,2,Y-1,3,1);pair(1,7,2,2,1,'glass_wall');pair(1,X-1,2,2,1);
 pair(1,6,Y-1,1,1,'breakable_wall');pair(1,X-2,Y+1,1,1,'glass_wall');
 return {name:ffa?'Switchback Foundry':'Twin Viaducts',width:w,height:h,floorCount:2,ramps,obstacles,playerSpawnSlots,enemies:[]};
}
function largeArena(mode){
 const width=32,height=18;
 const starts=mode==='team'
  ? [[2,5],[2,12],[5,2],[5,15],[5,7],[5,10],[8,4],[8,13]]
  : [[2,2],[2,15],[2,8],[15,2],[8,2],[8,15],[12,8],[6,9]];
 const playerSpawnSlots=starts.flatMap(([x,y])=>[[x,y],[width-1-x,height-1-y]])
  .map(([x,y])=>({x,y,headingDegrees:Math.atan2((height-1)/2-y,(width-1)/2-x)*180/Math.PI}));
 const obstacles=[];
 function pair(x,y,w,h,type='solid_wall'){
  for(const [u,v] of [[x,y],[width-x-w,height-y-h]])
   obstacles.push({id:'cover-'+obstacles.length,type,x:u,y:v,width:w,height:h});
 }
 pair(6,4,1,3);pair(6,11,1,3);pair(9,8,2,2,'breakable_wall');
 pair(11,3,2,3);pair(11,12,2,3);pair(15,6,1,3,'glass_wall');
 pair(14,10,1,1,'barrel');pair(4,9,1,1,'barrel');
 return {name:'Tabletop Showdown XL',width,height,obstacles,playerSpawnSlots,enemies:[]};
}
function arena(size=8,mode='team'){if(size>8)return largeArena(mode);return {name:'Tabletop Showdown',width:24,height:14,obstacles:[[9,3],[13,8],[9,8],[13,3]].map(([x,y],i)=>({id:'w'+i,type:'solid_wall',x,y,width:2,height:3})).concat([{id:'glass',type:'glass_wall',x:11,y:6,width:2,height:2},{id:'b1',type:'barrel',x:7,y:7,width:1,height:1},{id:'b2',type:'barrel',x:16,y:6,width:1,height:1}]),playerSpawnSlots:[[2,4],[21,9],[2,9],[21,4],[4,2],[19,11],[4,11],[19,2]].map(([x,y],i)=>({x,y,headingDegrees:i%2?180:0})),enemies:[]}}
function diversifyMap(m,round){if(round<=4)return m;let mirrorX=round%4===0,mirrorY=round%6===0,extraX=round%5===0?2:0,extraY=round%7===0?2:0;for(let o of m.obstacles){if(mirrorX)o.x=m.width-o.x-o.width;if(mirrorY)o.y=m.height-o.y-o.height;o.x+=extraX/2;o.y+=extraY/2}for(let p of [...m.playerSpawnSlots,...m.enemies]){if(mirrorX)p.x=m.width-1-p.x;if(mirrorY)p.y=m.height-1-p.y;p.x+=extraX/2;p.y+=extraY/2}m.width+=extraX;m.height+=extraY;let w=m.width,h=m.height,hash=(x,y,k=0)=>((x*73856093^y*19349663^round*83492791^k*131071)>>>0)%100003;let blocked=(x,y,hard=false)=>m.obstacles.some(o=>(hard?['solid_wall','glass_wall','pit'].includes(o.type):blocksMove(o))&&x>=o.x&&x<o.x+o.width&&y>=o.y&&y<o.y+o.height);let cells=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(!blocked(x,y))cells.push({x,y});let region=(p)=>{let q=[p],seen=new Set([p.x+','+p.y]);for(let i=0;i<q.length;i++)for(let [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){let x=q[i].x+dx,y=q[i].y+dy,k=x+','+y;if(x<0||y<0||x>=w||y>=h||seen.has(k)||blocked(x,y,true))continue;seen.add(k);q.push({x,y})}return seen};let old=m.playerSpawnSlots[0],reach=region(old),usable=cells.filter(p=>reach.has(p.x+','+p.y));if(usable.length<30)return m;let style=round%7,targets=[[w-3,h/2],[w/2,2],[w/2,h-3],[w/2,h/2],[3,2],[3,h-3],[3,h/2]],chosen=[],near=(p,a)=>Math.hypot(p.x-a.x,p.y-a.y);let pick=(score,min)=>usable.filter(p=>chosen.every(q=>near(p,q)>=min)).sort((a,b)=>score(a)-score(b))[0];for(let i=0;i<m.playerSpawnSlots.length;i++){let [x,y]=targets[style],p=pick(p=>style===4&&i?-(Math.min(...chosen.map(q=>near(p,q))))+hash(p.x,p.y,i)/100003:Math.hypot(p.x-x,p.y-y)+hash(p.x,p.y,i)/100003*2,1.2);if(!p)return m;chosen.push(p)}let spawns=chosen.slice();let enemies=[];for(let i=0;i<m.enemies.length;i++){let e=m.enemies[i],p=pick(p=>{let d=Math.min(...spawns.slice(0,1).map(q=>near(p,q)));return style===5?Math.abs(d-5)+hash(p.x,p.y,i)/100003*5:hash(p.x,p.y,i)/100003*8-Math.min(d,12)*.25},2);if(!p)return m;chosen.push(p);let q=spawns[0];enemies.push({...e,...p,headingDegrees:ang(p,q)*180/Math.PI})}if(round>=18&&round%4===2){let e=enemies.find(e=>!BOSSES[e.type]&&e.type!=='brown');if(e)e.type='homing'}if(round%7===3){let candidates=enemies.filter(e=>['brown','green','gray'].includes(e.type)&&e.x>1&&e.x<w-2&&e.y>1&&e.y<h-2);let e=candidates.find(e=>[[1,0],[-1,0],[0,1],[0,-1]].every(([dx,dy])=>!blocked(e.x+dx,e.y+dy)&&chosen.every(q=>q===e||q.x!==e.x+dx||q.y!==e.y+dy)));if(e){for(let [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])m.obstacles.push({id:'sealed-'+round+'-'+dx+'-'+dy,type:'breakable_wall',x:e.x+dx,y:e.y+dy,width:1,height:1})}}m.enemies=enemies;m.playerSpawnSlots=spawns.map((p,i)=>({...p,headingDegrees:ang(p,enemies[0]||{x:w/2,y:h/2})*180/Math.PI}));m.playerSpawn=m.playerSpawnSlots[0];return m;}

function campaignMap(map,n,round){
 const m=copy(map),tier=clamp(Math.floor((Math.max(1,n)-1)/2),0,3);
 if(!tier)return m;
 const width=Math.round(m.width*(1+tier*.1)),height=Math.round(m.height*(1+tier*.1));
 const X=x=>Math.round(x*width/m.width),Y=y=>Math.round(y*height/m.height);
 for(const o of m.obstacles){
  if(['solid_wall','breakable_wall','glass_wall','gate','pit','smoke'].includes(o.type)){
   o.width=X(o.x+o.width)-X(o.x);o.height=Y(o.y+o.height)-Y(o.y);
  }
  o.x=X(o.x);o.y=Y(o.y);
 }
 for(const p of [...m.playerSpawnSlots,...m.enemies,...(m.ramps||[]),...(m.playerSpawn?[m.playerSpawn]:[])]){
  p.x=X(p.x);p.y=Y(p.y);
 }
 m.width=width;m.height=height;
 const wanted=Math.min(24,Math.round(m.enemies.length*(1+tier*.25))),types=m.enemies.filter(a=>!BOSSES[a.type]).map(a=>a.type);let cells=[];for(let y=1;y<m.height-1;y++)for(let x=1;x<m.width-1;x++)if(!(m.ramps||[]).some(r=>r.x===x&&r.y===y)&&!m.obstacles.some(o=>(o.floor||0)===0&&x>=o.x&&x<o.x+o.width&&y>=o.y&&y<o.y+o.height)&&m.playerSpawnSlots.every(p=>(p.floor||0)!==0||dist(p,{x,y})>=5))cells.push({x,y});while(m.enemies.length<wanted){let p=cells.filter(p=>m.enemies.every(a=>(a.floor||0)!==0||dist(a,p)>1.6)).sort((a,b)=>Math.min(...m.enemies.filter(q=>!q.floor).map(q=>dist(q,b)),12)-Math.min(...m.enemies.filter(q=>!q.floor).map(q=>dist(q,a)),12)||((a.x*17+a.y*31+round)%29)-((b.x*17+b.y*31+round)%29))[0];if(!p)break;m.enemies.push({...p,id:'reinforcement'+m.enemies.length,type:types[m.enemies.length%types.length]||'brown',headingDegrees:ang(p,m.playerSpawnSlots[0])*180/Math.PI})}return m}
function makeTank(s,p,spawn,type='player',team='players'){let id=p.id||'ai'+(++s.uid),a=(spawn.headingDegrees||0)*Math.PI/180;let armor=type==='player'?clamp(s.cfg.armorById?.[id]?.value??2,0,MAX_PLAYER_ARMOR):enemyArmor(type,s.round),armorMax=BOSSES[type]?14:MAX_PLAYER_ARMOR;return {id,type,team,teamName:p.teamName,captain:!!p.captain,armor,armorMax,boss:!!BOSSES[type],name:p.name||BOSSES[type]||type,nick:p.nick||p.name||BOSSES[type]||type,color:p.color||TYPES[type][6],pattern:p.pattern||(BOSSES[type]?['diamond','hazard','tiger','chevron','dragonScales','circuit','carbon','flames','quartered','lightning'][Math.floor(s.round/10-1)%10]||'solid':'solid'),callsign:p.callsign,emblem:p.emblem||(BOSSES[type]?['crown','skullbones','wolf','bolt','bull','dragon','shield','eagle','lion','radiation'][Math.max(0,Math.floor(s.round/10-1))%10]:type!=='player'?({brown:'shield',green:'target',gray:'chessRook',teal:'bolt',yellow:'radiation',pink:'flame',purple:'skull',white:'moonNew',black:'crown',mortar:'target',homing:'biohazard'}[type]||'none'):'none'),emblemColor:p.emblemColorMode==='custom'&&p.emblemColor?p.emblemColor:p.secondary||'#fff',emblemColorMode:p.emblemColorMode||'pattern',emblemNumber:p.emblemNumber||'01',secondary:p.secondary||'#fff',x:spawn.x+.5,y:spawn.y+.5,body:a,aim:a,state:'active',burnEnd:0,stunUntil:0,cd:0,mcd:0,reveal:0,repair:0,repairing:null,ai: type!=='player'||!!p.ai,companion:!!p.ai&&type==='player',input:{},last:null,think:0,way:null,stats:{shots:0,hits:0,resolved:0,kills:0,downs:0,finishes:0,executions:0,revives:0,revived:0,deaths:0,friendly:0,banks:0,mines:0,towRescues:0,donated:0}}}
function seedArmorPickups(s){if(!['campaign','classic','survival'].includes(s.cfg.mode))return [];if(s.round%2!==0)return [];let allies=s.tanks.filter(t=>t.type==='player'),count=allies.length>=5?2:1,spots=[];for(let x=2;x<s.w-2;x++)for(let y=1;y<s.h-1;y++){let p={x:x+.5,y:y+.5};if(s.ramps?.some(r=>dist(r,p)<1.3)||!free(s,p.x,p.y,null,.34)||allies.some(t=>dist(t,p)<4)||s.tanks.some(t=>dist(t,p)<1.6))continue;let score=Math.abs(x-s.w*.48)*.45+Math.abs(y-s.h*.5)*.10+((x*37+y*73+s.round*29)%97)/97;spots.push({...p,score})}spots.sort((a,b)=>a.score-b.score);let out=[];for(let p of spots){if(out.some(q=>dist(p,q)<4))continue;out.push({id:'armor-'+out.length,x:p.x,y:p.y,readyAt:0,progress:0,user:null});if(out.length>=count)break}return out}
 function armorSafe(s,t){return (t.stationBlockedUntil||0)<=s.t&&!s.visibleContacts?.[t.team]?.some(a=>a.state==='active'&&sameFloor(s,t,a)&&dist(t,a)<5)&&!s.shots.some(b=>!b.dead&&b.owner!==t.id&&sameFloor(s,t,b)&&(b.mortar?dist(t,{x:b.tx,y:b.ty})<MORTAR_BLAST+.5:approaching(b,t)))&&!s.mines.some(m=>!m.dead&&sameFloor(s,t,m)&&dist(t,m)<MINE_RADIUS+.5)}
 function stationLimit(t){return t.boss?14:MAX_PLAYER_ARMOR}
 function stationReserved38(s,t,p){if(p.user)return p.user!==t.id;return s.tanks.some(a=>a!==t&&a.team===t.team&&a.state==='active'&&!a.ai&&dist(a,p)<.85&&a.armor<stationLimit(a)&&!p.usedBy?.includes(a.id));}
 function stationFriendly42(s,t,p){return p.user?s.tanks.some(a=>a.id===p.user&&a.id!==t.id&&a.team===t.team):stationReserved38(s,t,p)}
 function stationEligible(s,t,p){return !stationReserved38(s,t,p)&&!p.usedBy?.includes(t.id)&&t.state==='active'&&t.armor<stationLimit(t)&&dist(t,p)<.72&&(t.stationBlockedUntil||0)<=s.t&&!t.towing&&(p.readyAt||0)<=s.t;}
 function stationToggle(s,t){let old=s.pickups.find(p=>p.user===t.id);if(old){old.user=null;old.progress=0;t.station=null;t.stationAutoCancel=old.id;t.stationWait=0;t.stationWaitId=null;return}let p=s.pickups.filter(p=>!p.user&&stationEligible(s,t,p)).sort((a,b)=>dist(t,a)-dist(t,b))[0];if(p){p.user=t.id;p.progress=0;t.station=p.id;t.stationAutoCancel=null;t.stationWait=0;t.stationWaitId=null;}}
 function collectArmor(s){s.pickups??=[];for(let t of s.tanks){t.station=null;if(t.ai)continue;let p=s.pickups.find(p=>dist(t,p)<.72);if(!p||p.id!==t.stationAutoCancel||t.stationMoving)t.stationAutoCancel=null;if(!p||t.stationMoving||t.stationAutoCancel===p.id||!stationEligible(s,t,p)||p.user||t.repairing){t.stationWait=0;t.stationWaitId=null;continue;}if(t.stationWaitId!==p.id){t.stationWait=0;t.stationWaitId=p.id;}t.stationWait=(t.stationWait||0)+DT;if(t.stationWait+1e-8>=1.5){p.user=t.id;p.progress=Math.max(0,t.stationWait-DT);t.stationWait=0;t.stationWaitId=null;}}for(let p of s.pickups){let t=s.tanks.find(t=>t.id===p.user);if(!t||!stationEligible(s,t,p)||t.ai&&((!t.companion&&!armorSafe(s,t))||t.input?.armorTarget35!==p.id)){if(t?.ai){t.stationBlockedUntil=Math.max(t.stationBlockedUntil||0,s.t+5);t.think=0;t.task='Repositioning';t.input={};t.stationRoute35=null;resetNav(t)}p.progress=0;p.user=null;t=null}if(!t){t=s.tanks.filter(t=>t.ai&&stationEligible(s,t,p)&&!t.repairing&&armorSafe(s,t)&&t.input?.armorTarget35===p.id).sort((a,b)=>dist(a,p)-dist(b,p))[0];p.user=t?.id||null}if(!t)continue;t.station=p.id;let d=dist(t,p),k=Math.min(1,DT*5/Math.max(d,.00001)),nx=t.x+(p.x-t.x)*k,ny=t.y+(p.y-t.y)*k;if(terrainFree34(s,nx,ny)&&!s.tanks.some(a=>a!==t&&a.state!=='destroyed'&&sameFloor(s,t,a)&&dist(a,{x:nx,y:ny})<2*R-.001)){t.x=nx;t.y=ny;}if(t.ai)t.task='Armoring';p.progress=(p.progress||0)+DT;if(p.progress+1e-8>=5){p.usedBy??=[];if(!p.usedBy.includes(t.id))p.usedBy.push(t.id);t.armor++;t.armorMax=stationLimit(t);t.station=null;p.user=null;p.progress=0;p.readyAt=s.t+5;if(t.ai){t.task='Scouting';t.think=0;t.input={};t.stationRoute35=null;t.watch35=null;}effect(s,p.x,p.y,.55,'repair')}}}


// === Multi-floor geometry and transitions ===
function floorOf(s,p){return s.floorCount>1&&s.floorStride?clamp(Math.floor(p.x/s.floorStride),0,s.floorCount-1):0}
function sameFloor(s,a,b){return floorOf(s,a)===floorOf(s,b)}
function rampTravel(s,a,b){if(sameFloor(s,a,b))return dist(a,b);let f=floorOf(s,a),goal=floorOf(s,b),dir=Math.sign(goal-f),opts=s.ramps.filter(r=>r.from===f&&Math.sign(r.to-f)===dir);return Math.min(...opts.map(r=>dist(a,r)+rampTravel(s,{x:r.tx,y:r.ty},b)+.5),Infinity)}
function flattenFloors(m){let count=clamp(m.floorCount||1,1,3),w=m.width,stride=w+6;if(count===1)return m;for(let o of [...m.obstacles,...m.enemies,...m.playerSpawnSlots])o.x+=(o.floor||0)*stride;for(let f=0;f<count-1;f++)m.obstacles.push({id:'floor-divider-'+f,type:'solid_wall',x:f*stride+w,y:0,width:6,height:m.height,divider:true});m.rampPairs=(m.ramps||[]).flatMap((r,i)=>[{id:i+'a',x:r.x+.5+r.floor*stride,y:r.y+.5,from:r.floor,to:r.to,tx:r.x+.5+r.to*stride,ty:r.y+.5},{id:i+'b',x:r.x+.5+r.to*stride,y:r.y+.5,from:r.to,to:r.floor,tx:r.x+.5+r.floor*stride,ty:r.y+.5}]);m.floorWidth=w;m.floorStride=stride;m.width=w*count+6*(count-1);return m}
function rampTransitions(s){if(!(s.floorCount>1))return;for(let t of s.tanks){if(t.state!=='active'||t.station)continue;let r=s.ramps.find(r=>r.from===floorOf(s,t)&&dist(t,r)<.32);if(!r){t.rampLock=null;continue}if(t.rampLock)continue;if(!free(s,r.tx,r.ty,t))continue;clearTow(s,t);t.x=r.tx;t.y=r.ty;t.rampLock=true;t.think=0;t.enemyPost=null;t.patrol=null;t.scanUntil=0;resetNav(t);s.nextSense=0;}}
function addNightSeekers(m,round){let count=round<35?1:round<70?2:3,cells=[],reachable=new Set();for(let f=0;f<(m.floorCount||1);f++){let starts=[...m.playerSpawnSlots.filter(p=>(p.floor||0)===f),...(m.ramps||[]).filter(p=>(p.floor||0)===f||p.to===f)];let key=(x,y)=>f+':'+x+','+y;let queue=starts.map(p=>({x:p.x,y:p.y}));for(let p of queue)reachable.add(key(p.x,p.y));for(let i=0;i<queue.length;i++){let p=queue[i];for(let [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){let x=p.x+dx,y=p.y+dy,k=key(x,y);if(x<0||y<0||x>=m.width||y>=m.height||reachable.has(k)||m.obstacles.some(o=>(o.floor||0)===f&&['solid_wall','glass_wall','pit'].includes(o.type)&&x>=o.x&&x<o.x+o.width&&y>=o.y&&y<o.y+o.height))continue;reachable.add(k);queue.push({x,y})}}}for(let f=0;f<(m.floorCount||1);f++)for(let x=1;x<m.width-1;x++)for(let y=1;y<m.height-1;y++){let p={x,y,floor:f};if(!reachable.has(f+':'+x+','+y)||m.obstacles.some(o=>(o.floor||0)===f&&blocksMove(o)&&x>=o.x&&x<o.x+o.width&&y>=o.y&&y<o.y+o.height)||m.ramps?.some(o=>(o.floor||0)===f&&dist(o,p)<1.5)||m.playerSpawnSlots.some(o=>(o.floor||0)===f&&dist(o,p)<3)||m.enemies.some(o=>(o.floor||0)===f&&dist(o,p)<1.2))continue;cells.push(p)}for(let i=0;i<count;i++){let choices=cells.filter(p=>m.enemies.every(a=>(a.floor||0)!==p.floor||dist(a,p)>1.3));choices.sort((a,b)=>{let score=p=>Math.min(14,...m.playerSpawnSlots.filter(q=>(q.floor||0)===p.floor).map(q=>dist(p,q)))+Math.min(8,...m.enemies.filter(q=>(q.floor||0)===p.floor).map(q=>dist(p,q)))+((p.x*19+p.y*31+round*13)%17)/20;return score(b)-score(a)});if(!choices.length)break;m.enemies.push({...choices[0],id:'night-seeker-'+i,type:'homing',headingDegrees:0})}return m}

// Version 62: deliberately bounded, server-authoritative arena objectives.
const battleModes62=['tdm','frontlines','ctf','snd'];
const battlefieldData62=()=>typeof module==='object'?require('./battlefields.json'):window.BATTLEFIELDS62;
function battleMap62(key){let maps=battlefieldData62();return copy(maps[key]||maps.junction);}
function setupBattle62(s,m){
 const mode=s.cfg.teamMode;if(s.cfg.mode!=='team'||!battleModes62.includes(mode)||!m.bases)return;
 const flags=Object.fromEntries(['blue','red'].map(team=>[team,{...m.bases[team],home:copy(m.bases[team]),carrier:null,returnAt:0}]));
 s.battle62={mode,score:{blue:0,red:0},scoreEvents65:[],scoreSeq65:0,target:mode==='ctf'?3:20,end:mode==='snd'?150:mode==='ctf'?480:360,attack:s.round%2?'blue':'red',bases:copy(m.bases),sites:copy(m.sites),flags,planted:null,channel:null,spawns:m.playerSpawnSlots,distributed:m.distributed};
 s.cfg.revive=false;
 for(let t of s.tanks){t.spawn62={x:t.x,y:t.y,body:t.body};if(mode==='frontlines')t.protectedUntil62=3;}
}
const opponent62=t=>t==='blue'?'red':'blue';
// Keep scoring authoritative and retain recent deltas for clients that miss snapshots.
function scoreBattle65(b,team,delta){
 if(!b||!Object.prototype.hasOwnProperty.call(b.score,team)||!delta)return;
 b.score[team]+=delta;
 b.scoreSeq65=(b.scoreSeq65||0)+1;
 (b.scoreEvents65??=[]).push({id:b.scoreSeq65,team,delta});
 if(b.scoreEvents65.length>24)b.scoreEvents65.shift();
}
const respawning62=s=>s.battle62&&s.battle62.mode!=='snd';
function respawn62(s,t){
 let b=s.battle62,old=t.spawn62,base=b.mode!=='tdm',cells=base?b.spawns.filter((_,i)=>i%2===(t.team==='red'?1:0)):b.distributed;
 let enemies=s.tanks.filter(a=>a.team!==t.team&&a.state==='active'), friends=s.tanks.filter(a=>a.team===t.team&&a.state==='active');
 let near=(p,arr)=>Math.min(50,...arr.map(a=>dist(p,a)));
 let candidates=cells.map(p=>({x:p.x+.5,y:p.y+.5})).filter(p=>free(s,p.x,p.y,t));
 candidates.sort((a,c)=> (near(c,enemies)*2+Math.min(4,near(c,friends))) -(near(a,enemies)*2+Math.min(4,near(a,friends))));
 let p=candidates[0];if(!p)return;
 let identity={id:t.id,name:t.name,nick:t.nick,color:t.color,secondary:t.secondary,pattern:t.pattern,emblem:t.emblem,emblemColor:t.emblemColor,emblemColorMode:t.emblemColorMode,emblemNumber:t.emblemNumber,callsign:t.callsign,ai:t.ai,teamName:t.teamName,captain:t.captain};
 let stats=t.stats,team=t.team;let fresh=makeTank(s,identity,{x:p.x-.5,y:p.y-.5,headingDegrees:team==='blue'?0:180},'player',team);
 for(let k of Object.keys(t))delete t[k];Object.assign(t,fresh,{stats,spawn62:old,protectedUntil62:s.t+(b.mode==='frontlines'?3:1)});
 s.nextSense=0;
}
function dropFlag62(s,t){let b=s.battle62;if(b?.mode!=='ctf')return;for(let f of Object.values(b.flags))if(f.carrier===t.id){f.carrier=null;f.x=t.x;f.y=t.y;f.returnAt=s.t+20;}}
function returnFlag62(f){Object.assign(f,f.home,{carrier:null,returnAt:0});}
function battleResult62(s,winner){s.shots=[];s.mines=[];roundResult(s,winner);}
function battleTick62(s){
 let b=s.battle62,active=s.tanks.filter(t=>t.state==='active');
 if(respawning62(s)){
  for(let t of s.tanks)if(t.state==='destroyed'&&s.t>=t.respawnAt62)respawn62(s,t);
  if(b.mode==='ctf'){
   for(let team of ['blue','red']){
    let f=b.flags[team],carrier=active.find(t=>t.id===f.carrier);
    if(carrier){f.x=carrier.x;f.y=carrier.y;let own=b.flags[carrier.team];if(!own.carrier&&!own.returnAt&&dist(carrier,own.home)<.9){scoreBattle65(b,carrier.team,1);carrier.stats.captures69=(carrier.stats.captures69||0)+1;returnFlag62(f);}continue;}
    if(f.returnAt&&s.t>=f.returnAt)returnFlag62(f);
    let recoverer=f.returnAt&&active.find(t=>t.team===team&&dist(t,f)<.72);if(recoverer){recoverer.stats.returns69=(recoverer.stats.returns69||0)+1;returnFlag62(f);continue;}
    let thief=active.find(t=>t.team!==team&&dist(t,f)<.72);if(thief){f.carrier=thief.id;f.returnAt=0;}
   }
  }
  let winner=['blue','red'].find(team=>b.score[team]>=b.target);
  if(winner||s.t>=b.end)battleResult62(s,winner||(b.score.blue===b.score.red?null:b.score.blue>b.score.red?'blue':'red'));
  return;
 }
 const defenders=opponent62(b.attack);
 let site=b.planted?.site;
 let candidates=active.filter(t=>t.team===(b.planted?defenders:b.attack)).map(t=>({t,i:b.planted?site:b.sites.findIndex(p=>dist(t,p)<.8)})).filter(({t,i})=>i>=0&&dist(t,b.sites[i])<.8&&Math.hypot(s.intents34?.[t.id]?.x||0,s.intents34?.[t.id]?.y||0)<.15);
 let chosen=candidates.find(({t,i})=>b.channel?.id===t.id&&b.channel.site===i)||candidates[0];
 if(chosen){let {t,i}=chosen;if(b.channel?.id!==t.id||b.channel.site!==i)b.channel={id:t.id,site:i,progress:0};b.channel.progress+=DT;if(b.channel.progress+1e-8>=3){if(b.planted){t.stats.defuses69=(t.stats.defuses69||0)+1;scoreBattle65(b,defenders,1-b.score[defenders]);battleResult62(s,defenders);return;}t.stats.plants69=(t.stats.plants69||0)+1;b.planted={site:i,end:s.t+35};b.channel=null;}}
 else b.channel=null;
 let attackers=active.some(t=>t.team===b.attack),defending=active.some(t=>t.team===defenders);
 let winner=b.planted?(s.t>=b.planted.end||!defending?b.attack:null):(!attackers||s.t>=b.end?defenders:!defending?b.attack:null);
 if(winner){scoreBattle65(b,winner,1-b.score[winner]);battleResult62(s,winner);}
}
// Keep flag escorts outside the carrier's collision radius and pick a clear cover position.
function flagEscort68(s,t,carrier){
 const allies=s.tanks.filter(a=>a.ai&&a.team===t.team&&a.state==='active'&&a!==carrier);
 const i=Math.max(0,allies.indexOf(t)),bearing=ang(carrier,s.battle62.flags[t.team].home);
 const preferred=bearing+(i%2?1:-1)*(Math.PI/2+Math.floor(i/2)*.25),radius=1.8+Math.floor(i/2)*.6;
 for(let off of [0,.6,-.6,1.2,-1.2,Math.PI]){
  const a=preferred+off,p={x:clamp(carrier.x+Math.cos(a)*radius,.5,s.w-.5),y:clamp(carrier.y+Math.sin(a)*radius,.5,s.h-.5)};
  if(navClear(s,t,p.x,p.y,true)&&dist(p,carrier)>1.1)return p;
 }
 return null;
}
function botBattle62(s,t){
 const b=s.battle62;if(!b||!['ctf','snd'].includes(b.mode))return null;
 const threat=(s.visibleContacts?.[t.team]||[]).find(e=>e.state==='active'&&dist(t,e)<6&&lineClear(s,t,e));
 let goal=null,task='',stop=.4;
 if(b.mode==='ctf'){
  const own=b.flags[t.team],other=b.flags[opponent62(t.team)];
  if(other.carrier===t.id){
   goal=own.home;task=own.carrier||own.returnAt?'Waiting for own flag':'Returning flag';
  }else{
   if(threat)return null;
   if(own.carrier){
    // Recover our flag. A hidden carrier is pursued using shared sightings or remembered positions,
    // not its live hidden coordinates; otherwise search the opposing base.
    const known=(s.visibleContacts?.[t.team]||[]).find(m=>m.id===own.carrier)||memoryRecords(s,t).find(m=>m.id===own.carrier);
    goal=known||other.home;task='Recovering stolen flag';stop=known?1.15:.65;
   }else if(own.returnAt){goal=own;task='Returning own flag';}
   else if(other.carrier){
    const carrier=s.tanks.find(a=>a.id===other.carrier&&a.team===t.team&&a.state==='active');
    if(carrier){goal=flagEscort68(s,t,carrier);task='Escorting flag carrier';stop=.15;}
   }else{goal=other;task='Capturing flag';}
  }
 }else{
  if(threat)return null;
  if(b.planted){if(t.team!==b.attack){goal=b.sites[b.planted.site];task='Defusing bomb';}else return null;}
  else if(t.team===b.attack){goal=b.sites.slice().sort((a,c)=>dist(t,a)-dist(t,c))[0];task='Planting bomb';}
 }
 if(!goal)return null;
 t.task=task;
 if(dist(t,goal)<stop+.15){return {x:0,y:0,aim:threat?ang(t,threat):t.aim,fire:!!threat};}
 const movement=navigate(s,t,goal,stop);
 return {...movement,aim:threat?ang(t,threat):ang(t,goal),fire:!!threat};
}

function create(map,players,cfg={},round=1){cfg={...defaults,...cfg};cfg.night=!!map?.night&&cfg.mode!=='classic';if(cfg.night&&cfg.visibility==='full')cfg.visibility='shared';let competitive=['team','ffa'].includes(cfg.mode);
 const standardArena=competitive&&!cfg.exactMap;
 const slots=standardArena?playerLimit(cfg.mode):map?.playerSpawnSlots?.length||8;
 const roster=rosterFor(players,cfg,slots);
 let m;
 if(standardArena&&cfg.mode==='team'&&battleModes62.includes(cfg.teamMode)){if(cfg.battlefield==='random'){const keys=Object.keys(battlefieldData62());cfg.battlefield=keys[Math.floor(Math.random()*keys.length)];}m=battleMap62(cfg.battlefield);}
 else if(standardArena&&(!map||/^Tabletop Showdown/.test(map.name)))m=gallery57(cfg.mode==='team'?Math.max(roster.length,2*Math.max(...['blue','red'].map(side=>roster.filter(p=>p.team===side).length))):roster.length,cfg.mode);
 else if(competitive||cfg.mode==='survival'||cfg.exactMap)m=copy(map||arena());
 else if(cfg.mode==='campaign')m=campaignMap(map,players.filter(p=>!p.ai&&p.connected!==false).length,round);
 else m=scaleMap(map,roster.length);
 if(cfg.bonusNight)addNightSeekers(m,round);if(m.floorCount>1)m=flattenFloors(m);if(cfg.mode==='classic'){m.obstacles=m.obstacles.filter(o=>!['smoke','barrel','gate','pressure_plate'].includes(o.type)).map(o=>o.type==='glass_wall'?{...o,type:'solid_wall'}:o);cfg.revive=false;cfg.chain=false;cfg.radar=false;cfg.visibility='full'}let s={cfg,w:m.width,h:m.height,floorCount:m.floorCount||1,floorWidth:m.floorWidth||m.width,floorStride:m.floorStride||m.width,ramps:m.rampPairs||[],name:m.name,round,t:0,uid:0,obs:[],tanks:[],shots:[],mines:[],fx:[],scorch:[],blips:[],result:null,settle:0,recordEvents:[],discovered:{},nextRadar:cfg.mode==='team'?15:cfg.radarDelay,radarStart:-100,lastShotHit63:0};for(let o of m.obstacles){if(o.type==='breakable_wall'){for(let x=o.x;x<o.x+o.width;x++)for(let y=o.y;y<o.y+o.height;y++)s.obs.push({...o,id:o.width===1&&o.height===1?o.id:o.id+'-'+x+'-'+y,x,y,width:1,height:1})}else s.obs.push({...o})}const pool57=shuffle57(m.playerSpawnSlots);
 const pairs57=shuffle57(m.playerSpawnSlots.filter((_,j)=>j%2===0).map((_,j)=>j));
 const sides57=['blue','red'].map((team,i)=>{
  const count=roster.filter(p=>p.team===team).length;
  const slots=pairs57.map(j=>m.playerSpawnSlots[j*2+i]).filter(Boolean);
  return [...shuffle57(slots.slice(0,count)),...slots.slice(count)];
 });
 // Choose well-spaced FFA positions first, then draw lots for the actual seats.
 if(cfg.mode==='ffa'){
  const chosen=[];
  while(pool57.length&&chosen.length<roster.length){
   const gap=p=>Math.min(...chosen.map(q=>dist(p,q)));
   if(chosen.length)pool57.sort((a,b)=>gap(b)-gap(a));
   chosen.push(pool57.shift());
  }
  pool57.unshift(...shuffle57(chosen));
 }
 roster.forEach((p,i)=>{let team=cfg.mode==='ffa'?p.id:cfg.mode==='team'?p.team:'players',slots=pool57,preferred=cfg.mode==='team'?sides57[team==='red'?1:0]:slots;
 let choices=preferred.filter(z=>free(s,z.x+.5,z.y+.5));
 if(!choices.length&&cfg.exactMap)choices=slots.filter(z=>free(s,z.x+.5,z.y+.5));
 let sp=choices[0];if(sp)s.tanks.push(makeTank(s,p,sp,'player',team))});if(!competitive){m.enemies.forEach((e,i)=>{let type=TYPES[e.type]?e.type:'brown';s.tanks.push(makeTank(s,{id:'e'+i},e,cfg.mode==='classic'&&type==='mortar'?(e.originalType||'teal'):type,'enemy'))})}if(cfg.mode==='campaign'&&!cfg.exactMap&&roster.length>2)for(let t of s.tanks)if(t.boss){t.armor=Math.min(14,t.armor+Math.floor((roster.length-1)/2));t.armorMax=14;}s.name=levelTitle(s);s.pickups=m.obstacles.filter(o=>o.type==='armor_station').map((o,i)=>({id:'custom-armor-'+i,x:o.x+.5,y:o.y+.5,readyAt:0,progress:0,user:null}));s.obs=s.obs.filter(o=>o.type!=='armor_station');if(!s.pickups.length)s.pickups=seedArmorPickups(s);setupBattle62(s,m);return s}

// === Damage, combat accounting and projectiles ===
function credit39(s,t,who,key){if(!who||who.team===t.team)return;who.stats[key]=(who.stats[key]||0)+1;if(who.id===(s.controller33||'local')){s.recordEvents??=[];s.recordEvents.push({kind:key==='kills'?'kill':key==='downs'?'down':key==='finishes'?'finish':'execution',type:t.boss?s.name+'|'+t.type:t.type});}}
function down39(s,t,src){t.down39={owner:src.owner,team:src.team,kind:src.kind,banked:!!src.banked};credit39(s,t,s.tanks.find(a=>a.id===src.owner),'downs');}
function armorBreak39(s,t,tier){t.stunUntil=Math.max(t.stunUntil||0,s.t+.75);s.fx.push({id:++s.uid,x:t.x,y:t.y,r:.85,kind:'armorBreak'+tier,owner:t.id,until:s.t+.75});}
function resolveShot41(s,b,hit=false){if(b.resolved41)return;b.resolved41=true;let owner=s.tanks.find(t=>t.id===b.owner);if(!owner)return;owner.stats.resolved=(owner.stats.resolved||0)+1;if(hit)owner.stats.hits=(owner.stats.hits||0)+1;}
function hit(s,t,src){if(t.state==='destroyed'||t.protectedUntil62>s.t||(!s.cfg.friendly&&src.team===t.team&&!src.contact34))return;if(s.cfg.mode==='team'&&['shot','mortar'].includes(src.kind)){s.lastShotHit63=s.t;s.nextRadar=s.t+15;s.radarStart=-100;s.radarSeen=[];s.blips=[];for(const memory of Object.values(s.contacts||{}))for(const [id,m] of Object.entries(memory))if(m.source==='radar')delete memory[id];}let owner=s.tanks.find(a=>a.id===src.owner);if((t.id===(s.controller33||'local'))){s.recordEvents??=[];let k=owner?.team===t.team?(owner===t?'Own explosives':'Friendly fire'):owner?.boss?s.name+'|'+owner.type:owner?.type||'Unknown';s.recordEvents.push({kind:'damage',type:k,cause:src.kind||'unknown'})}if(t.state==='burning'&&!t.down39&&t.last)t.down39={...t.last};t.last=src;for(let p of s.pickups||[])if(p.user===t.id){p.user=null;p.progress=0}t.station=null;t.stationWait=0;t.stationWaitId=null;t.stationBlockedUntil=s.t+(t.ai?5:.75);if(t.ai){t.think=0;t.task='Repositioning';resetNav(t)};if(t.state==='active'&&t.armor>0){let old=t.armor+1;t.armor--;effect(s,t.x,t.y,.55,'armor');if(old===11||old===6)armorBreak39(s,t,old===11?'Gold':'Silver');return}if(t.state==='active'){down39(s,t,src);armorBreak39(s,t,'Bronze');}if(t.type==='homing'||t.state==='burning'||!s.cfg.revive||s.cfg.mode==='classic'){destroy(s,t,src);return}if(!s.tanks.some(a=>a!==t&&a.team===t.team&&a.state!=='destroyed')){destroy(s,t,src);return}clearTow(s,t);t.state='burning';t.helpUntil=0;t.burnEnd=s.t+s.cfg.burn;t.repairing=null;t.repair=0;effect(s,t.x,t.y,.45,'hit')}
function effect(s,x,y,r,kind){s.fx.push({id:++s.uid,x,y,r,kind,until:s.t+.45})}

function destroy(s,t,src){if(t.state==='destroyed')return;let explicit=!!src,wasBurning=t.state==='burning';src=src||t.last||{};let down=t.down39||(wasBurning?t.last:null),downer=s.tanks.find(a=>a.id===down?.owner),finisher=wasBurning?(explicit?s.tanks.find(a=>a.id===src.owner):s.autoEliminate40&&downer?.team!==t.team?downer:null):null;let o=s.tanks.find(a=>a.id===src.owner),killer=downer&&downer.team!==t.team?downer:wasBurning?(finisher&&finisher.team!==t.team?finisher:null):o&&o.team!==t.team?o:null;let killSrc=killer===downer?down:src;clearTow(s,t);t.state='destroyed';t.stats.deaths++;const selfElimination65=t.type==='player'&&src.owner===t.id&&!killer;if(selfElimination65)t.stats.selfEliminations65=(t.stats.selfEliminations65||0)+1;if(s.battle62){dropFlag62(s,t);if(respawning62(s))t.respawnAt62=s.t+4;if(['tdm','frontlines'].includes(s.battle62.mode)){if(killer)scoreBattle65(s.battle62,killer.team,1);else if(selfElimination65)scoreBattle65(s.battle62,t.team,-1);}}if(!s.battle62&&new Set(s.tanks.filter(a=>a.state!=='destroyed').map(a=>a.team)).size<=1){for(let b of s.shots)b.dead=true;if(!s.autoEliminate40)celebrateMines(s);}s.recordEvents??=[];if((t.id===(s.controller33||'local')))s.recordEvents.push({kind:'death',type:o?.team===t.team?(o===t?'Own explosives':'Friendly fire'):o?.boss?s.name+'|'+o.type:o?.type||'Unknown',cause:src.kind||'unknown'});if(killer){credit39(s,t,killer,'kills');if(killSrc?.banked)killer.stats.banks=(killer.stats.banks||0)+1;if(killSrc?.kind==='mine')killer.stats.mines=(killer.stats.mines||0)+1;}if(finisher&&finisher.team!==t.team){credit39(s,t,finisher,'finishes');if(finisher===downer&&downer.team!==t.team)credit39(s,t,finisher,'executions');}if(o&&o!==t&&o.team===t.team)o.stats.friendly++;t.down39=null;if(src.kind==='pit'){effect(s,t.x,t.y,.65,'pitFall');return;}s.scorch.push({x:t.x,y:t.y});if(!s.autoEliminate40&&(s.cfg.chain||src.kind==='self'||t.type==='homing')){let target=s.tanks.find(a=>a.id===src.contactTarget42);let explosion={owner:t.id,team:t.team,kind:'tankExplosion',wallShield:true,contact34:t.type==='homing'};if(target&&t.type==='homing'){for(let i=0;i<src.contactDamage42&&target.state!=='destroyed'&&target.state!=='burning';i++)hit(s,target,explosion);explosion.exclude42=target.id;}blast(s,t,1.5,explosion,'tankBlast');}else effect(s,t.x,t.y,1.5,'tankBlast')}
function boomMine(s,m){if(m.dead)return;m.dead=true;blast(s,m,MINE_RADIUS,{owner:m.owner,team:m.team,kind:'mine'},'bombBlast')}
function boomBarrel(s,o,src){if(o.dead)return;o.dead=true;blast(s,{x:o.x+.5,y:o.y+.5},BARREL_RADIUS,{...src,kind:'barrel'})}
function blast(s,p,r,src={},fxKind='blast'){effect(s,p.x,p.y,r,fxKind);let near=t=>dist(p,t)<=r,clear=t=>(src.kind==='mine'&&!src.wallShield)||lineClear(s,p,t,solid);let victims=s.tanks.filter(t=>t.state!=='destroyed'&&t.id!==src.exclude42&&near(t)&&clear(t));let mines=s.mines.filter(m=>!m.dead&&near(m)&&clear(m));let barrels=s.obs.filter(o=>!o.dead&&o.type==='barrel'&&near({x:o.x+.5,y:o.y+.5})&&((src.kind==='mine'&&!src.wallShield)||lineClear(s,p,{x:o.x+.5,y:o.y+.5},solid,o)));for(let o of s.obs)if(!o.dead&&o.type==='breakable_wall'&&(src.kind==='mine'&&!src.wallShield?near({x:clamp(p.x,o.x,o.x+o.width),y:clamp(p.y,o.y,o.y+o.height)}):near({x:o.x+.5,y:o.y+.5})))o.dead=true;for(let b of s.shots)if(src.kind!=='tankExplosion'&&!b.dead&&!b.mortar&&near(b)&&clear(b)){resolveShot41(s,b,false);b.dead=true;}for(let t of victims)hit(s,t,src);for(let m of mines)boomMine(s,m);for(let o of barrels)boomBarrel(s,o,src)}
function revealShot(s,t){s.gunContacts??={};s.gunContacts[t.id]={id:t.id,team:t.team,x:t.x,y:t.y,at:s.t,until:s.t+SHOT_REVEAL};s.nextSense=0;}
const CLOSE_WALL43=.5,MUZZLE43=.49;
function closeWall43(distance){return distance<=CLOSE_WALL43+MUZZLE43+1e-8;}
function blastRisk43(s,t,p,r=1.5){let queue=[{x:p.x,y:p.y,r}],seen=new Set();for(let i=0;i<queue.length;i++){let q=queue[i];if(s.tanks.some(a=>a!==p&&a.id!==p.id&&a.team===t.team&&a.state!=='destroyed'&&sameFloor(s,q,a)&&dist(q,a)<=q.r+.15&&lineClear(s,q,a,solid)))return true;for(let a of [...s.mines,...s.tanks.filter(a=>a.state==='burning'),...s.obs.filter(o=>o.type==='barrel').map(o=>({...o,x:o.x+.5,y:o.y+.5}))]){if(a.dead||a.id===p.id||seen.has(a.id)||!sameFloor(s,q,a)||dist(q,a)>q.r+.1)continue;seen.add(a.id);queue.push({x:a.x,y:a.y,r:a.state==='burning'?1.5:MINE_RADIUS});}}return false;}
function shotTarget43(s,t,speed,bounces){let x=t.x,y=t.y,ux=Math.cos(t.aim),uy=Math.sin(t.aim),left=speed*12;for(let j=0;j<=bounces;j++){let len=left,nx=0,ny=0,kind='end',obj=null;function test(d,a,b,k,o){if(d>=0&&d<len){len=d;nx=a;ny=b;kind=k;obj=o}}for(let o of s.obs)if(solid(o)){let h=rectHit(x,y,ux*left,uy*left,o,.075);if(h)test(h.t*left,h.nx,h.ny,o.type==='barrel'?'barrel':o.type==='breakable_wall'?'breakable':'wall',o)}if(ux>0)test((s.w-.075-x)/ux,-1,0,'wall');if(ux<0)test((.075-x)/ux,1,0,'wall');if(uy>0)test((s.h-.075-y)/uy,0,-1,'wall');if(uy<0)test((.075-y)/uy,0,1,'wall');for(let a of s.tanks)if(a.state!=='destroyed'&&sameFloor(s,t,a)&&(a!==t||j>0)&&!(j===0&&t.towing===a.id&&a.team===t.team)){let h=circleHit(x,y,ux*len,uy*len,a,R+.075);if(h!==null)test(h*len,0,0,'tank',a)}if(kind==='tank')return obj;if(kind!=='wall'||j===bounces||j===0&&closeWall43(len)||!nx&&!ny)return null;left-=len;x+=ux*len+nx*.003;y+=uy*len+ny*.003;if(nx)ux=-ux;if(ny)uy=-uy;}return null;}
function shotBudget43(s,t,target){if(!t.ai||!t.companion||!target)return true;if(target.team===t.team)return false;let active=target.state==='active',need=active?target.armor+1:1,phase=target.id+':'+target.state,live=s.shots.filter(b=>!b.dead&&b.owner===t.id&&b.target43===target.id);if((!active||target.type==='homing')&&blastRisk43(s,t,target))return false;if(live.length>=need)return false;let budget=t.volley43;if(!budget||budget.phase!==phase||(!live.length&&s.t-budget.last> .8))budget=t.volley43={phase,limit:need+2,fired:0,last:s.t};if(budget.fired>=budget.limit){if(live.length)return false;budget=t.volley43={phase,limit:need+2,fired:0,last:s.t};}return true;}
function safeFire36(s,t,target,speed,bounces){if(!t.ai||!s.cfg.friendly)return true;let allies=s.tanks.filter(a=>a.team===t.team&&a.state!=='destroyed'&&sameFloor(s,t,a));let predicted=(a,time)=>{let i=s.intents34?.[a.id]||a.input||{},n=Math.hypot(i.x||0,i.y||0)||1,k=Math.min(.65,time)*TYPES[a.type][0]/Math.max(1,n);return {x:a.x+(i.x||0)*k,y:a.y+(i.y||0)*k}};if(isMortar(t.type))return !!target&&!allies.some(a=>Math.min(dist(a,target),dist(predicted(a,MORTAR_FLIGHT),target))<MORTAR_BLAST+R);let x=t.x,y=t.y,ux=Math.cos(t.aim),uy=Math.sin(t.aim),remaining=speed*12,travel=0,r=.075;for(let j=0;j<=bounces&&remaining>0;j++){let len=remaining,nx=0,ny=0,kind='end';let test=(d,a,b,k)=>{if(d>=0&&d<len){len=d;nx=a;ny=b;kind=k}};for(let o of s.obs){if(!solid(o))continue;let hit=rectHit(x,y,ux*remaining,uy*remaining,o,r);if(hit)test(hit.t*remaining,hit.nx,hit.ny,o.type==='barrel'?'barrel':o.type==='breakable_wall'?'breakable':'wall')}if(ux>0)test((s.w-r-x)/ux,-1,0,'wall');if(ux<0)test((r-x)/ux,1,0,'wall');if(uy>0)test((s.h-r-y)/uy,0,-1,'wall');if(uy<0)test((r-y)/uy,0,1,'wall');for(let a of s.tanks){if(a===t||a.team===t.team||a.state==='destroyed'||!sameFloor(s,t,a))continue;let hit=circleHit(x,y,ux*len,uy*len,a,R+r);if(hit!==null&&!t.companion)test(hit*len,0,0,'enemy')}for(let a of allies){if(j===0&&(a===t||t.towing===a.id&&a.towedBy===t.id))continue;let projection=clamp((a.x-x)*ux+(a.y-y)*uy,0,len),p=predicted(a,(travel+projection)/speed);if(circleHit(x,y,ux*len,uy*len,a,R+r+.07)!==null||circleHit(x,y,ux*len,uy*len,p,R+r+.10)!==null)return false}if(kind==='barrel'){let p={x:x+ux*len,y:y+uy*len};return !allies.some(a=>dist(a,p)<MINE_RADIUS+.7)}if(kind!=='wall'||j===bounces||j===0&&closeWall43(len))return true;if(!nx&&!ny)return true;travel+=len;remaining-=len;x+=ux*len+nx*.003;y+=uy*len+ny*.003;if(nx)ux*=-1;if(ny)uy*=-1;}return true}
 function fire(s,t,target){let [_,speed,cd,cap,bounces]=TYPES[t.type];if((t.stunUntil||0)>s.t||t.type==='homing'||t.cd>0||s.shots.filter(b=>!b.dead&&b.owner===t.id).length>=cap||s.shots.length>=160)return;if(t.type==='green'&&t.ai){let m=s.tanks.find(a=>a.id===t.greenPlan38?.id&&a.state==='active'&&!inSmoke(s,a)&&!inSmoke(s,t));if(!m||s.t<(t.greenPlan38?.fireAt43||0))return;}let candidate43=t.ai&&t.companion&&!isMortar(t.type)?shotTarget43(s,t,speed,bounces):null;if(!shotBudget43(s,t,candidate43)){t.fireBlocked36=s.t+.25;return;}if(!safeFire36(s,t,target,speed,bounces)){t.fireBlocked36=s.t+.45;return;}if(t.boss&&t.burstRest36>s.t)return;if(isMortar(t.type)){if(!target||!Number.isFinite(target.x)||!Number.isFinite(target.y))return;let d=dist(t,target);if(d<MORTAR_MIN||d>MORTAR_RANGE)return;t.cd=cd;t.stats.shots++;if(t.boss&&(t.burst36=(t.burst36||0)+1)>=3){t.burst36=0;t.burstRest36=s.t+1.0;}t.reveal=s.t+.6;revealShot(s,t);s.shots.push({id:++s.uid,x:t.x,y:t.y,sx:t.x,sy:t.y,tx:target.x,ty:target.y,dx:(target.x-t.x)/MORTAR_FLIGHT,dy:(target.y-t.y)/MORTAR_FLIGHT,owner:t.id,team:t.team,age:0,flight:MORTAR_FLIGHT,mortar:true,kind:'mortar'});effect(s,t.x,t.y,.22,'shot');return}let dx=Math.cos(t.aim),dy=Math.sin(t.aim);if(candidate43&&t.volley43){t.volley43.fired++;t.volley43.last=s.t;}t.cd=cd/(t.ai?({easy:.75,normal:1,hard:1.1,expert:1.2}[botDifficulty67(s,t)]||1):1);t.stats.shots++;if(t.boss&&(t.burst36=(t.burst36||0)+1)>=3){t.burst36=0;t.burstRest36=s.t+(t.type==='commander'?1.35:.7);}t.reveal=s.t+.6;revealShot(s,t);s.shots.push({id:++s.uid,x:t.x,y:t.y,dx:dx*speed,dy:dy*speed,owner:t.id,team:t.team,bounces,target43:candidate43?.id,originX:t.x,originY:t.y,banked:false,kind:'shot',rocket:speed>10,age:0,cleared:false});effect(s,t.x+dx*.49,t.y+dy*.49,.17,'shot')}
function mine(s,t){if((t.stunUntil||0)>s.t)return;if(t.ai&&s.cfg.friendly&&s.tanks.some(a=>a!==t&&a.team===t.team&&a.state!=='destroyed'&&sameFloor(s,t,a)&&dist(t,a)<MINE_RADIUS+.35))return;if(t.type==='homing'&&(t.bombsLeft??5)<=0)return;if(t.mcd>0||s.mines.filter(m=>!m.dead&&m.owner===t.id).length>=TYPES[t.type][5]||s.mines.length>=128)return;if(t.ai&&['yellow','homing'].includes(t.type)){let g=grid35(s,t,true);if(!g.q.some(k=>dist(t,g.point(k))>MINE_RADIUS+.5)&&!s.obs.some(o=>!o.dead&&o.type==='breakable_wall'&&sameFloor(s,t,o)&&dist(t,{x:o.x+.5,y:o.y+.5})<MINE_RADIUS))return;}t.mcd=.6;t.lastBomb=s.t;if(t.type==='homing')t.bombsLeft=(t.bombsLeft??5)-1;t.reveal=s.t+.6;s.mines.push({id:++s.uid,x:t.x,y:t.y,owner:t.id,team:t.team,at:s.t,end:s.t+7.5,clear:false});s.fx.push({id:++s.uid,x:t.x,y:t.y,r:0,kind:'minePlaced',owner:t.id,until:s.t+.45})}
// Grid routing plus short-range steering; teammates are moving obstacles, not destinations to drive through.
// v0.35: use the same clearance as movement physics. A tank touching a wall must
// still be able to leave it. Try dynamic avoidance first, then routes through pushable allies.

// === AI navigation and pathfinding ===
// Nearby obstacles only. Keep live references, so opening a gate or destroying
// cover immediately changes every route. Never serialize the spatial index.
const navIndex=new WeakMap();
function nearbyTerrain(s,x,y){
 let index=navIndex.get(s.obs);
 if(!index||index.count!==s.obs.length||index.w!==s.w||index.h!==s.h){
  const cells=Array.from({length:s.w*s.h},()=>[]);
  for(const o of s.obs){
   const endX=Math.min(s.w,Math.ceil(o.x+o.width+R)),endY=Math.min(s.h,Math.ceil(o.y+o.height+R));
   for(let j=Math.max(0,Math.floor(o.y-R));j<endY;j++)
    for(let i=Math.max(0,Math.floor(o.x-R));i<endX;i++)cells[j*s.w+i].push(o);
  }
  index={cells,w:s.w,h:s.h,count:s.obs.length};navIndex.set(s.obs,index);
 }
 return index.cells[Math.floor(y)*s.w+Math.floor(x)];
}
function navClear(s,t,x,y,soft=false,local=null){
 const r=R-1e-7;
 if(!(x>=r&&y>=r&&x<=s.w-r&&y<=s.h-r))return false;
 for(const o of nearbyTerrain(s,x,y)){
  const dx=x-clamp(x,o.x,o.x+o.width),dy=y-clamp(y,o.y,o.y+o.height);
  if(dx*dx+dy*dy>=r*r)continue;
  if(blocksMove(o)||o.type==='gate'&&o.open&&o.openUntil-s.t<Math.max(1.1,dist(t,{x,y})/Math.max(.1,TYPES[t.type][0])+.65)&&Math.hypot(t.x-clamp(t.x,o.x,o.x+o.width),t.y-clamp(t.y,o.y,o.y+o.height))>=R)return false;
 }
 const nearby=local?.[Math.floor(y)*s.w+Math.floor(x)];
 if(local&&!nearby)return true;
 if((local?nearby.stations:s.pickups)?.some(p=>Math.abs(x-p.x)<1.05&&Math.abs(y-p.y)<1.05&&dist(p,{x,y})<1.05&&stationFriendly42(s,t,p)))return false;
 if(!soft)for(const a of local?nearby.allies:s.tanks){
  if(a===t||a.team!==t.team||a.state==='destroyed'||Math.abs(a.x-x)>=2*R||Math.abs(a.y-y)>=2*R)continue;
  if(sameFloor(s,t,a)&&Math.hypot(a.x-x,a.y-y)<2*R-.001)return false;
 }
 return true;
}
function navSegment(s,t,a,b,soft=false,local=null){let d=dist(a,b),n=Math.max(1,Math.ceil(d/.16));for(let i=1;i<=n;i++){let f=i/n;if(!navClear(s,t,a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f,soft,local))return false}return true}
// Share path searches only within one tank's decision, before any movement.
const decisionGrids=new WeakMap();
function grid35(s,t,soft=false){
 const grids=decisionGrids.get(t);
 if(!grids)return buildGrid(s,t,soft);
 return grids[Number(soft)]??=buildGrid(s,t,soft);
}
function buildGrid(s,t,soft=false){let f=floorOf(s,t),left=f*(s.floorStride||s.w),right=left+(s.floorWidth||s.w),key=(x,y)=>y*s.w+x,point=k=>({x:k%s.w+.5,y:Math.floor(k/s.w)+.5}),q=[],prev=new Map(),sx=Math.floor(t.x),sy=Math.floor(t.y);const checked=new Int8Array(s.w*s.h);
 // Positions stay fixed during this search. Most cells have no nearby allies or stations.
 const local=new Array(s.w*s.h);
 function mark(obj,r,kind){
  for(let y=Math.max(0,Math.floor(obj.y-r));y<=Math.min(s.h-1,Math.floor(obj.y+r));y++)
   for(let x=Math.max(0,Math.floor(obj.x-r));x<=Math.min(s.w-1,Math.floor(obj.x+r));x++)
    (local[key(x,y)]??={stations:[],allies:[]})[kind].push(obj);
 }
 for(const p of s.pickups||[])mark(p,1.05,'stations');
 if(!soft)for(const a of s.tanks)if(a!==t&&a.team===t.team&&a.state!=='destroyed')mark(a,2*R,'allies');
 function walk(p){
  const k=key(Math.floor(p.x),Math.floor(p.y));
  if(!checked[k])checked[k]=navClear(s,t,p.x,p.y,soft,local)?1:-1;
  return checked[k]>0;
 }
 // Virtual start connects to its own cell and nearby centers, not just adjacent cells.
 for(let x=sx-1;x<=sx+1;x++)for(let y=sy-1;y<=sy+1;y++){if(x<left||x>=right||y<0||y>=s.h)continue;let p={x:x+.5,y:y+.5},k=key(x,y);if(walk(p)&&navSegment(s,t,t,p,soft,local)){prev.set(k,-1);q.push(k)}}
 q.sort((a,b)=>dist(t,point(a))-dist(t,point(b)));for(let i=0;i<q.length;i++){let k=q[i],p=point(k),x=k%s.w,y=Math.floor(k/s.w);for(let [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]){let nx=x+dx,ny=y+dy,nk=key(nx,ny);if(nx<left||nx>=right||ny<0||ny>=s.h||prev.has(nk))continue;let np=point(nk);if(walk(np)&&navSegment(s,t,p,np,soft,local)){prev.set(nk,k);q.push(nk)}}}return {q,prev,point};}
function route(s,t,targets,soft=false){let original=targets;targets=targets.filter(p=>sameFloor(s,t,p)&&navClear(s,t,p.x,p.y,soft));if(!targets.length)return soft?null:route(s,t,arguments[2],true);
 let direct=targets.filter(p=>navSegment(s,t,t,p,soft)).sort((a,b)=>dist(t,a)-dist(t,b))[0];if(direct)return [direct];let {q,prev,point}=grid35(s,t,soft);for(let k of q){let p=point(k),end=targets.filter(g=>dist(p,g)<1.6&&navSegment(s,t,p,g,soft)).sort((a,b)=>dist(p,a)-dist(p,b))[0];if(end){let nodes=[end];while(k!==-1){nodes.unshift(point(k));k=prev.get(k)}return nodes;}}return soft?null:route(s,t,original,true);}

function routeTargets(s,t,goal,stop=0){if(!stop)return [goal];let base=ang(goal,t),out=[];for(let j=0;j<16;j++){let a=base+j*TAU/16;out.push({x:goal.x+Math.cos(a)*stop,y:goal.y+Math.sin(a)*stop})}return out;}
function path(s,t,goal,stop=0){return route(s,t,routeTargets(s,t,goal,stop))?.[0]||null}
function resetNav(t){t.way=null;t.pathGoal=null;t.pathAt=0;t.route33=null;t.navSample=null;t.blockedFor=0;}
function navigate(s,t,goal,stop=0){if(!goal)return {x:0,y:0};let destination=goal; if(!sameFloor(s,t,goal)){let f=floorOf(s,t),target=floorOf(s,goal),r=s.ramps.filter(r=>r.from===f&&Math.sign(r.to-f)===Math.sign(target-f)).sort((a,b)=>dist(t,a)-dist(t,b)).find(r=>path(s,t,r));if(!r){let p=s.obs.filter(p=>p.type==='pressure_plate'&&sameFloor(s,t,p)&&s.obs.some(g=>g.type==='gate'&&!g.open&&g.linkId===p.linkId)).map(p=>({x:p.x+.5,y:p.y+.5})).filter(p=>dist(t,p)>.3).sort((a,b)=>dist(t,a)-dist(t,b)).find(p=>path(s,t,p));if(p)return navigate(s,t,p);t.navGoal35={x:goal.x,y:goal.y,at:s.t};return {x:0,y:0}}goal=r;stop=0;}
 t.navGoal35={x:destination.x,y:destination.y,at:s.t};let changed=!t.pathGoal||dist(t.pathGoal,goal)>.65||t.pathStop!==stop;
 if(changed||(!t.route33?.length&&s.t>=(t.pathAt||0))||(t.way&&s.t>=(t.pathAt||0)&&!navSegment(s,t,t,t.way,true))){t.route33=route(s,t,routeTargets(s,t,goal,stop));t.pathGoal={x:goal.x,y:goal.y};t.pathStop=stop;t.pathAt=s.t+.65;t.way=t.route33?.[0]||null;}
 if(!t.route33?.length){let plates=s.obs.filter(p=>p.type==='pressure_plate'&&sameFloor(s,t,p)&&s.obs.some(g=>g.type==='gate'&&!g.open&&g.linkId===p.linkId));for(let p of plates.sort((a,b)=>dist(t,a)-dist(t,b))){let q={x:p.x+.5,y:p.y+.5};if(dist(t,q)<.3)continue;let rr=route(s,t,[q]);if(rr?.length){t.route33=rr;t.pathAt=s.t+.4;break;}}if(!t.route33?.length)return {x:0,y:0};}while(t.route33.length&&dist(t,t.route33[0])<.13)t.route33.shift();if(!t.route33.length){t.way=null;return {x:0,y:0}};
 for(let j=t.route33.length-1;j>0;j--)if(navSegment(s,t,t,t.route33[j],true)){t.route33.splice(0,j);break}t.way=t.route33[0];let a=ang(t,t.way),mag=Math.min(1,dist(t,t.way)/.25);for(let soft of [false,true])for(let off of [0,.30,-.30,.6,-.6]){let x=Math.cos(a+off),y=Math.sin(a+off);if(navClear(s,t,t.x+x*.15,t.y+y*.15,soft))return {x:x*mag,y:y*mag}}t.route33=null;t.way=null;t.pathAt=s.t+.3;return {x:0,y:0};}

function observationGoal(s,t,m){if(!sameFloor(s,t,m))return {x:m.x,y:m.y};let old=t.observe33;if(old&&old.id===m.id&&old.failed&&s.t<old.until&&dist(old.contact,m)<.7)return null;if(old&&!old.failed&&old.id===m.id&&dist(old.contact,m)<.7&&s.t<old.until&&navClear(s,t,old.goal.x,old.goal.y))return old.goal;
 let opts=[];for(let radius of [2,3.5,5])for(let j=0;j<16;j++){let a=j*TAU/16,p={x:m.x+Math.cos(a)*radius,y:m.y+Math.sin(a)*radius};if(sameFloor(s,t,p)&&navClear(s,t,p.x,p.y)&&lineClear(s,p,m,opaque)&&lineClear(s,p,m))opts.push(p)}if(navClear(s,t,m.x,m.y))opts.push({x:m.x,y:m.y});let preferred=opts.filter(p=>!(t.avoid33?.until>s.t&&dist(p,t.avoid33)<1.2)),r=route(s,t,preferred)||route(s,t,opts);if(r){let p=r.at(-1);t.observe33={id:m.id,contact:{x:m.x,y:m.y},goal:p,until:s.t+4};return p;}
 // If a destructible barrier seals the contact, approach a reachable blast position.
 let walls=s.obs.filter(o=>!o.dead&&['breakable_wall','barrel'].includes(o.type)&&sameFloor(s,t,o)).sort((a,b)=>dist(m,{x:a.x+a.width/2,y:a.y+a.height/2})-dist(m,{x:b.x+b.width/2,y:b.y+b.height/2}));if(TYPES[t.type][5]>0)for(let o of walls.slice(0,10)){let center={x:o.x+o.width/2,y:o.y+o.height/2};let spots=[];for(let j=0;j<16;j++){let a=j*TAU/16,p={x:center.x+Math.cos(a)*(Math.max(o.width,o.height)/2+.8),y:center.y+Math.sin(a)*(Math.max(o.width,o.height)/2+.8)};if(Math.hypot(p.x-clamp(p.x,o.x,o.x+o.width),p.y-clamp(p.y,o.y,o.y+o.height))<MINE_RADIUS-.3)spots.push(p)}let r=route(s,t,spots);if(r){let p={...r.at(-1),demolish:o.id};t.observe33={id:m.id,contact:{x:m.x,y:m.y},goal:p,until:s.t+3};return p;}}t.observe33={id:m.id,contact:{x:m.x,y:m.y},failed:true,until:s.t+1.5};return null;
}
function routeRecovery(s,t){let hist=t.motion33??=[];if(!hist.length||s.t-hist.at(-1).at>=.45)hist.push({x:t.x,y:t.y,at:s.t});while(hist.length&&s.t-hist[0].at>3.6)hist.shift();if(hist.length>=7&&TYPES[t.type][0]&&!t.station&&!t.repairing&&!t.orders33?.length&&!t.task?.includes("Defending")&&!t.task?.includes("explosives")&&!t.followOrder){let travel=0;for(let i=1;i<hist.length;i++)travel+=dist(hist[i],hist[i-1]);if(dist(hist[0],t)<.8&&travel>1.5||travel<.35){if(t.observe33?.goal)t.avoid33={x:t.observe33.goal.x,y:t.observe33.goal.y,until:s.t+5};t.observe33=null;resetNav(t);t.moveIntent=null;t.patrol=null;t.enemyPost=null;hist.length=0;t.recover33=s.t+2;t.searchContact=null;t.searchCommitUntil=0;t.contactRetry35??={};for(let m of memoryRecords(s,t))t.contactRetry35[m.id]=s.t+4;}}}
function retreatFrom(s,t,m){let a=dist(t,m)<.15?t.body:ang(m,t);for(let j of [0,.6,-.6,1.2,-1.2,1.8,-1.8,Math.PI]){let p={x:t.x+Math.cos(a+j)*1.3,y:t.y+Math.sin(a+j)*1.3};if(dist(p,m)>dist(t,m)+.2&&navSegment(s,t,t,p))return {x:Math.cos(a+j),y:Math.sin(a+j)}}let opts=[];for(let x=Math.floor(t.x)-4;x<=t.x+4;x++)for(let y=Math.floor(t.y)-4;y<=t.y+4;y++){let p={x:x+.5,y:y+.5};if(dist(p,m)>MINE_RADIUS+.4)opts.push(p)}let r=route(s,t,opts);return r?navigate(s,t,r.at(-1)):{x:0,y:0};}

// The defensive sight lines depend only on the terrain. Keep them out of
// room saves, and invalidate them as soon as a gate or destructible changes.
const coverMaps60=new WeakMap();
function coverMap60(s){
 let cache=coverMaps60.get(s);
 if(cache&&cache.tick===s.t&&cache.obs===s.obs)return cache;
 const walls=s.obs.filter(hardOpaque);
 const key=[s.w,s.h,...walls.map(o=>[o.x,o.y,o.width,o.height].join(','))].join('|');
 if(!cache||cache.key!==key){
  cache={key,walls,cells:new Array(s.w*s.h),next:0};
  coverMaps60.set(s,cache);
 }
 cache.obs=s.obs;cache.tick=s.t;
 return cache;
}
function coverCell60(s,map,k,p){
 if(map.cells[k])return map.cells[k];
 const walls=map.walls.filter(o=>o.x<=p.x+4&&o.y<=p.y+4&&o.x+o.width>=p.x-4&&o.y+o.height>=p.y-4);
 let cover=0,open=0,face=0,max=0;
 for(let j=0;j<8;j++){
  const a=j*TAU/8,len=searchRay(s,p,a,4,walls);
  if(len<1.6)cover++;if(len>3)open++;if(len>max){max=len;face=a}
 }
 return map.cells[k]={cover,open,face};
}
function prepareOpening60(s,start){
 if(s.t!==0)return;
 const bots=s.tanks.filter(t=>t.ai&&t.state==='active');
 if(!bots.length)return;
 if(start&&bots.length>1){
  // One decision cycle is eight ticks. Offset only the initial think time.
  const groups=Math.min(6,bots.length);
  bots.forEach((t,i)=>{if(!t.think&&!t.orders33?.length)t.think=(i%groups+.5)*DT});
 }
 if(!bots.some(defensiveRole))return;
 const map=coverMap60(s);
 const end=Math.min(map.next+Math.ceil(map.cells.length/240),map.cells.length);
 while(map.next<end){
  const k=map.next++,p={x:k%s.w+.5,y:Math.floor(k/s.w)+.5};
  coverCell60(s,map,k,p);
 }
}
function exploration35(s,t,defensive=false){let prop=t.companion?'patrol':'enemyPost',until=t.companion?'patrolUntil':'enemyPostUntil',old=t[prop];t.visited??={};let cell=p=>Math.floor(p.x/2)+','+Math.floor(p.y/2);t.visited[cell(t)]=s.t;if(old&&s.t<(t[until]||0)&&dist(t,old)>.35&&!(t.avoid35?.until>s.t&&dist(old,t.avoid35)<.8))return old;
 if(old&&defensive&&dist(t,old)<=.35&&s.t<(t[until]||0))return old;
 let g=grid35(s,t),opts=[],allies=s.tanks.filter(a=>a!==t&&a.team===t.team&&a.state==='active'),seed=botSeed(t);if(g.q.length<3)g=grid35(s,t,true);
 const coverMap=defensive?coverMap60(s):null;
 for(let k of g.q){let p=g.point(k),d=dist(t,p);if(d<.48||t.avoid35?.until>s.t&&dist(p,t.avoid35)<1.1)continue;let age=Math.min(35,s.t-(t.visited[cell(p)]??-35)),spread=Math.min(7,...allies.map(a=>dist(p,a))),cover=0,open=0,face=0,max=0;
 if(defensive)({cover,open,face}=coverCell60(s,coverMap,k,p));
 let claimed=allies.some(a=>a[prop]&&dist(a[prop],p)<2.1),score=age*.22+spread*.22+Math.min(9,d)*.42-(d>10?(d-10)*.20:0)+(defensive?(open>0&&cover>0?2:0)+open*.18:0)-(claimed?3:0)-(old&&dist(old,p)<1.5?3:0)+Math.sin(p.x*13+p.y*7+seed)*.32;opts.push({...p,face,score})}
 opts.sort((a,b)=>b.score-a.score);t[prop]=opts[0]||null;t[until]=s.t+(defensive?6:8);resetNav(t);return t[prop];}
function patrolGoal(s,t){return exploration35(s,t,false)}

const FOLLOW_RADIUS=Object.freeze([0,2,4,6]);
function followRadius(t,leader){return FOLLOW_RADIUS[clamp(Number(t.follow42??leader.followOrder)||0,0,3)]||0;}
function followGoal(s,t){let leader=s.tanks.find(a=>!a.ai&&a.team===t.team&&a.state==='active'&&(t.follow42??a.followOrder));if(!leader)return null;let radius=followRadius(t,leader),d=dist(leader,t);if(!radius)return null;if(sameFloor(s,t,leader)&&d<=radius-.35)return null;let bots=s.tanks.filter(a=>a.companion&&a.team===t.team&&a.state==='active'),i=Math.max(0,bots.indexOf(t)),a=leader.body+Math.PI+(i%2?1:-1)*(.5+Math.floor(i/2)*.4),back=Math.max(1.2,radius-.8),p={x:clamp(leader.x+Math.cos(a)*back,.5,s.w-.5),y:clamp(leader.y+Math.sin(a)*back,.5,s.h-.5)};if(!sameFloor(s,t,leader)||!navClear(s,t,p.x,p.y))return {goal:leader,stop:Math.max(1,radius-.6)};return {goal:p,stop:.35};}
 // Mobile opponents choose reachable patrol destinations or covered defensive posts.
 function defensiveRole(t){return ['gray','teal','mortar','bastion','siege'].includes(t.type)}
 function enemySearchGoal(s,t){return exploration35(s,t,defensiveRole(t))}
 // Search using map geometry only; hidden opponents are never consulted.
 function searchRay(s,p,a,limit,walls){let dx=Math.cos(a),dy=Math.sin(a),d=Math.min(limit,dx>0?(s.w-p.x)/dx:dx<0?-p.x/dx:Infinity,dy>0?(s.h-p.y)/dy:dy<0?-p.y/dy:Infinity);d=Math.max(0,d);for(let o of walls){let h=rectHit(p.x,p.y,dx*d,dy*d,o);if(h)d*=h.t;}return d;}
 function searchAim(s,t,x,y,goal,memory,post){
  let smoke=inSmoke(s,t),walls=s.obs.filter(smoke?hardOpaque:opaque),geometry=s.obs.map(o=>o.dead?'d':o.open?'o':'c').join(''),moving=Math.hypot(x,y)>.1,heading=moving?Math.atan2(y,x):post?.face??t.body,half=s.cfg.fov*Math.PI/360,range=smoke?1:Math.min(9,s.cfg.range||9);
  if(t.scanAngle!==undefined&&s.t<(t.scanUntil||0)&&geometry===t.scanGeometry&&(!moving||Math.abs(diff(heading,t.scanHeading))<.65))return t.scanAngle;
  t.scanCells??={};let cell=(x,y)=>Math.floor(x/2)+','+Math.floor(y/2),allies=s.tanks.filter(a=>a!==t&&a.team===t.team&&a.state==='active'&&dist(a,t)<5);
  // Mark previously visible ground, not unseen space behind cover.
  for(let f of [-.85,-.42,0,.42,.85]){let a=t.aim+half*f,d=searchRay(s,t,a,range,walls);for(let k=.75;k<d;k+=1.25)t.scanCells[cell(t.x+Math.cos(a)*k,t.y+Math.sin(a)*k)]=s.t;}
  let look=moving?{x:t.x+Math.cos(heading)*.65,y:t.y+Math.sin(heading)*.65}:null;if(look&&!navClear(s,t,look.x,look.y))look=null;
  let dirs=Array.from({length:16},(_,j)=>j*TAU/16);dirs.push(heading,t.aim);if(memory)dirs.push(ang(t,memory));if(goal&&dist(t,goal)>.2)dirs.push(ang(t,goal));if(t.way&&dist(t,t.way)>.2)dirs.push(ang(t,t.way));
  let best=t.aim,score=-Infinity;for(let a of dirs){let center=searchRay(s,t,a,range,walls),open=0,novel=0;for(let f of [-.7,0,.7]){let z=a+half*f,d=searchRay(s,t,z,range,walls);open+=d;for(let k=1;k<d;k+=1.5){let age=s.t-(t.scanCells[cell(t.x+Math.cos(z)*k,t.y+Math.sin(z)*k)]??-20);novel+=Math.min(8,age)/8;}}
   let corner=look?Math.max(0,searchRay(s,look,a,range,walls)-center):0,overlap=allies.reduce((v,b)=>v+(Math.abs(diff(a,b.aim))<half*.8?.8:0),0);
   let v=open*.24+center*.42+novel*.27+corner*.85+(moving?Math.cos(diff(a,heading))*.95:0)+(memory?Math.cos(diff(a,ang(t,memory)))*1.2:0)+(post&&Number.isFinite(post.face)?Math.cos(diff(a,post.face))*.85:0)-overlap-Math.abs(diff(a,t.aim))*.13+Math.sin(a*3+botSeed(t)+Math.floor(s.t*1.5))*.24;
   if(center<Math.min(.85,range*.55))v-=7;if(v>score){score=v;best=a;}}
  t.scanAngle=best;t.scanHeading=heading;t.scanGeometry=geometry;t.scanUntil=s.t+.32;return best;}
function traceGreen38(s,t,angle,target){let radius=.075,speed=TYPES.green[1],x=t.x,y=t.y,ux=Math.cos(angle),uy=Math.sin(angle),travel=0,limit=speed*12,wall=null;for(let bounce=0;bounce<=TYPES.green[4];bounce++){let len=limit-travel,nx=0,ny=0,kind='end',obj=null;let test=(d,a,b,k,o=null)=>{if(d>=-1e-8&&d<len){len=Math.max(0,d);nx=a;ny=b;kind=k;obj=o;}};for(let o of s.obs)if(solid(o)){
 // Reject walls outside the ray's strip before performing an exact collision test.
 const dx=o.x+o.width*.5-x,dy=o.y+o.height*.5-y,hx=o.width*.5+radius,hy=o.height*.5+radius;
 if(Math.abs(dx*uy-dy*ux)>hx*Math.abs(uy)+hy*Math.abs(ux)+1e-8)continue;
 let h=rectHit(x,y,ux*len,uy*len,o,radius);if(h)test(h.t*len,h.nx,h.ny,o.type==='barrel'?'barrel':'wall',o);}if(ux>0)test((s.w-radius-x)/ux,-1,0,'wall');if(ux<0)test((radius-x)/ux,1,0,'wall');if(uy>0)test((s.h-radius-y)/uy,0,-1,'wall');if(uy<0)test((radius-y)/uy,0,1,'wall');for(let a of s.tanks){if(a.state==='destroyed'||!sameFloor(s,t,a)||a===t&&!bounce)continue;if(a.team!==t.team&&a.id!==target.id)continue;let p=a.id===target.id?{x:target.x,y:target.y}:a;if(a.id===target.id){let dt=(travel+Math.max(0,(p.x-x)*ux+(p.y-y)*uy))/speed;p={x:p.x+(target.vx||0)*dt,y:p.y+(target.vy||0)*dt};}let hit=circleHit(x,y,ux*len,uy*len,p,R+radius+(a.team===t.team?.035:0));if(hit!==null)test(hit*len,0,0,a.team===t.team?'unsafe':'target',a);}if(kind==='target')return {score:100-travel*.2-len*.2-bounce*2,angle,bounce};if(kind==='unsafe'||kind==='barrel'||kind==='end'||bounce===TYPES.green[4]||!nx&&!ny)return null;if(bounce===0&&closeWall43(travel+len))return null;travel+=len;x+=ux*len+nx*.002;y+=uy*len+ny*.002;if(nx)ux=-ux;if(ny)uy=-uy;}return null;}

// === Stationary marksman targeting ===
function greenAim38(s,t,targets){if(t.greenRetry38>s.t)return null;if(t.greenPlan38&&s.t<t.greenPlan38.until&&targets.some(a=>a.id===t.greenPlan38.id&&a.state==='active'))return t.greenPlan38.angle;let delay=({easy:.30,normal:.25,hard:.20,expert:.15}[botDifficulty67(s,t)]||.25);let best=null;let planes=[['x',.075],['x',s.w-.075],['y',.075],['y',s.h-.075]];for(let o of s.obs.filter(o=>solid(o)&&o.type!=='barrel'&&sameFloor(s,t,o))){planes.push(['x',o.x-.075],['x',o.x+o.width+.075],['y',o.y-.075],['y',o.y+o.height+.075]);}planes=[...new Map(planes.map(p=>[p.join(','),p])).values()];for(let m of targets.slice(0,4)){if(m.state!=='active'||!sameFloor(s,t,m))continue;let lead=(p)=>{let dx=p.x-t.x,dy=p.y-t.y,vx=p.vx||0,vy=p.vy||0,sp=TYPES.green[1],a=vx*vx+vy*vy-sp*sp,b=2*(dx*vx+dy*vy),c=dx*dx+dy*dy,d=b*b-4*a*c,roots=d>=0&&Math.abs(a)>1e-8?[(-b+Math.sqrt(d))/(2*a),(-b-Math.sqrt(d))/(2*a)].filter(z=>z>=0):[],dt=roots.length?Math.min(...roots):Math.sqrt(c)/sp;return ang(t,{x:p.x+vx*dt,y:p.y+vy*dt});};let angles=[lead(m),ang(t,m)];let mirror=(p,q)=>({...p,[q[0]]:2*q[1]-p[q[0]],[q[0]==='x'?'vx':'vy']:-(p[q[0]==='x'?'vx':'vy']||0)});// Always try direct and single reflections. Rotate through double reflections
 // by diagonals so each batch samples different first and second walls.
 const count=planes.length,pairs=count*(count-1),batch=Math.min(64,pairs);
 for(const q of planes){const m1=mirror(m,q);angles.push(lead(m1),ang(t,m1))}
 for(let i=0;i<batch;i++){
  const k=((t.greenOffset60||0)+i)%pairs,j=k%count;
  const m2=mirror(mirror(m,planes[(j+1+Math.floor(k/count))%count]),planes[j]);
  angles.push(lead(m2),ang(t,m2));
 }
 for(let i=0;i<36;i++)angles.push((4*i+(t.greenSweep60||0))*TAU/144);let used=new Set();for(let a of angles){let key=Math.round(((a%TAU+TAU)%TAU)*1500);if(used.has(key))continue;used.add(key);let hit=traceGreen38(s,t,a,m);if(hit&&(!best||hit.score>best.score)){best={...hit,id:m.id,vx:m.vx||0,vy:m.vy||0};}}}
 t.greenOffset60=((t.greenOffset60||0)+64)%(planes.length*(planes.length-1));
 t.greenSweep60=((t.greenSweep60||0)+1)%4;
 if(best){best.angle+=(best.bounce===2?.014:0)*Math.sin(s.t*7+botSeed(t));t.greenPlan38={...best,fireAt43:s.t+(best.bounce===2?.3:0),until:s.t+(best.bounce===2?.42:delay)};}else t.greenRetry38=s.t+.35;return best?.angle??null;}
function bankAim(s,t,target){if(!sameFloor(s,t,target))return null;let left=floorOf(s,t)*(s.floorStride||s.w),right=left+(s.floorWidth||s.w);let candidates=[{x:2*left-target.x,y:target.y},{x:2*right-target.x,y:target.y},{x:target.x,y:-target.y},{x:target.x,y:2*s.h-target.y}];for(let p of candidates){let a=ang(t,p),dx=Math.cos(a),dy=Math.sin(a),k=Math.min(dx>0?(right-t.x)/dx:dx<0?(left-t.x)/dx:Infinity,dy>0?(s.h-t.y)/dy:dy<0?-t.y/dy:Infinity),b={x:t.x+dx*k,y:t.y+dy*k};if(!closeWall43(k-.075)&&lineClear(s,t,b)&&lineClear(s,b,target))return a}return null}
const ORDER_TYPES33=['move','attack','bomb','defend','scout','revive','tow','armor','regroup','resume','aim','suppress','wait'];
function radio33(s,t,text){s.radio33??=[];if(s.radio33.at(-1)?.id===t.id&&s.radio33.at(-1)?.text===text&&s.t-s.radio33.at(-1).at<3)return;s.radio33.push({id:t.id,name:t.name,text,at:s.t,team:t.team});if(s.radio33.length>16)s.radio33.shift()}
function formationTargets68(s,bots,p){
 const chosen=[],targets=new Map();
 for(const t of bots){
  const candidates=[{x:p.x,y:p.y}];
  for(const radius of [1.15,2.25,3.35])for(let i=0;i<12;i++){
   const a=i*TAU/12,c={x:p.x+Math.cos(a)*radius,y:p.y+Math.sin(a)*radius};candidates.push(c);
  }
  const destination=candidates.find(c=>chosen.every(q=>dist(q,c)>=1.05)&&navClear(s,t,c.x,c.y,true));
  if(destination){chosen.push(destination);targets.set(t.id,destination);}
 }
 return targets;
}
function issueOrder(s,owner,recipient,kind,p,append=false){let leader=s.tanks.find(t=>t.id===owner);if(!leader||!ORDER_TYPES33.includes(kind)||p&&(!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>=s.w||p.y<0||p.y>=s.h))return false;let bots=s.tanks.filter(t=>t.team===leader.team&&t.ai&&t.companion&&t.state==='active'&&(recipient==='all'||recipient===t.id));const formation=p&&bots.length>1&&['move','regroup','defend','scout'].includes(kind)?formationTargets68(s,bots,p):null;for(let t of bots){if(kind==='resume'){t.follow42=0;t.orders33=[];t.task='Scouting';clearStation35(s,t);t.watch35=null;t.navGoal35=null;t.think=0;resetNav(t);radio33(s,t,'Resuming independent AI.');continue}if(!p){if(!append){t.orders33=[];resetNav(t);clearStation35(s,t);t.watch35=null;t.navGoal35=null;}t.orders33??=[];if(t.orders33.length<12)t.orders33.splice(Math.max(0,t.orders33.length-1),0,{kind,auto38:true,x:t.x,y:t.y,started:null});t.think=0;radio33(s,t,'Automatic '+kind+' order.');continue;}let target=null;if(kind==='attack')target=[...(s.visibleContacts?.[t.team]||[]),...Object.values(s.contacts?.[t.team]||{}).filter(a=>a.state==='active'&&s.t-a.at<=memoryRules(s,t)[2])].filter(a=>dist(a,p)<.85&&sameFloor(s,a,p)).sort((a,b)=>dist(a,p)-dist(b,p))[0];if(kind==='revive'||kind==='tow')target=s.tanks.filter(a=>a.team===t.team&&a.state==='burning'&&sameFloor(s,a,p)&&dist(a,p)<1.4).sort((a,b)=>dist(a,p)-dist(b,p))[0];if(kind==='armor')target=s.pickups.filter(a=>sameFloor(s,a,p)&&dist(a,p)<1.4).sort((a,b)=>dist(a,p)-dist(b,p))[0];if(['revive','tow','armor'].includes(kind)&&!target){radio33(s,t,'No valid target at marker.');continue}let o={kind,x:target?.x??p.x,y:target?.y??p.y,target:target?.id||null,started:null,...(formation?.has(t.id)?{destination68:formation.get(t.id)}:{})};if(!append){t.orders33=[];resetNav(t);t.repairing=null;t.repair=0;clearStation35(s,t);t.navGoal35=null;t.watch35=null;t.moveIntent=null;t.observe33=null;}t.orders33??=[];if(t.orders33.length<12)t.orders33.push(o);t.think=0;radio33(s,t,(append?'Queued ':'Order: ')+kind+'.')}return bots.length>0}
function completeOrder(s,t,msg){t.orders33.shift();resetNav(t);t.observe33=null;t.think=0;radio33(s,t,msg);return {x:0,y:0,aim:t.aim}}
function autoTarget38(s,t,o){let contacts=[...(inSmoke(s,t)?[]:s.visibleContacts?.[t.team]||[]),...memoryRecords(s,t)].filter(a=>a.state==='active'&&!String(a.id).startsWith('light-')).sort((a,b)=>rampTravel(s,t,a)-rampTravel(s,t,b)),enemy=contacts[0],leader=s.tanks.find(a=>a.team===t.team&&!a.ai&&a.state==='active');let p=null;let byDist=(a,b)=>rampTravel(s,t,a)-rampTravel(s,t,b);if(o.kind==='armor'){p=selectStation35(s,t,s.pickups.filter(p=>!stationReserved38(s,t,p)&&!p.usedBy?.includes(t.id)&&t.armor<stationLimit(t)&&(p.readyAt||0)<=s.t).sort(byDist));if(!p)p=s.pickups.filter(a=>a.user&&contacts.some(e=>e.id===a.user)&&!a.usedBy?.includes(t.id)&&t.armor<stationLimit(t)).sort(byDist)[0];if(!p)return false;}else if(o.kind==='tow'||o.kind==='revive'){p=s.tanks.filter(a=>a.team===t.team&&a.state==='burning'&&(a.towedBy==null||a.towedBy===t.id)).sort(byDist).find(a=>sameFloor(s,t,a)?!!route(s,t,[{x:a.x,y:a.y}],true)||dist(t,a)<4:true);if(!p)return false;}else if(o.kind==='regroup')p=leader;else if(o.kind==='attack')p=enemy||patrolGoal(s,t);else if(o.kind==='suppress'||o.kind==='aim')p=enemy||{x:t.x+Math.cos(searchAim(s,t,0,0,null,null,null))*3,y:t.y+Math.sin(searchAim(s,t,0,0,null,null,null))*3};else if(o.kind==='bomb'){let cover=s.obs.filter(a=>!a.dead&&a.type==='breakable_wall'&&sameFloor(s,t,a)).sort(byDist)[0];p=enemy|| (cover?{x:cover.x+.5,y:cover.y+.5}:patrolGoal(s,t));}else if(o.kind==='defend')p=leader&&dist(t,leader)<5?t:enemy?observationGoal(s,t,enemy)||t:t;else if(o.kind==='move'||o.kind==='scout')p=patrolGoal(s,t);else p=t;if(!p)return false;o.x=clamp(p.x,.05,s.w-.05);o.y=clamp(p.y,.05,s.h-.05);o.target=['attack','revive','tow','armor'].includes(o.kind)?p.id||null:null;o.auto38=false;return true;}
function commandBot(s,t){let o=t.orders33[0];if(!o)return null;if(/^follow[123]$/.test(o.kind)){t.follow42=Number(o.kind.slice(-1));return completeOrder(s,t,'Following formation.');}if(o.kind==='resume'){t.follow42=0;}if(o.auto38&&!autoTarget38(s,t,o)){o.wait38??=s.t;if(s.t-o.wait38>8)return completeOrder(s,t,'No reachable target.');t.task='Waiting for '+o.kind;return {x:0,y:0,aim:t.aim};}o.started??=s.t;let goal=o.destination68||{x:o.x,y:o.y},d=dist(t,goal),v={x:0,y:0,aim:t.aim},go=(p,stop=0)=>Object.assign(v,navigate(s,t,p,stop)),contacts=inSmoke(s,t)?[]:s.visibleContacts?.[t.team]||[],enemy=contacts.filter(a=>a.state==='active'&&sameFloor(s,t,a)&&lineClear(s,t,a)).sort((a,b)=>dist(t,a)-dist(t,b))[0];t.task='Order: '+o.kind;
 let threat=s.shots.find(b=>!b.dead&&b.owner!==t.id&&sameFloor(s,t,b)&&approaching(b,t));if(threat){let a=Math.atan2(threat.dy,threat.dx)+Math.PI/2;if(!navClear(s,t,t.x+Math.cos(a)*.6,t.y+Math.sin(a)*.6))a+=Math.PI;if(navClear(s,t,t.x+Math.cos(a)*.6,t.y+Math.sin(a)*.6))return {x:Math.cos(a),y:Math.sin(a),aim:t.aim}}
 if(s.t-o.started>45&&(o.kind!=='defend'||o.seconds))return completeOrder(s,t,'Order timed out — resuming.');
 if(o.kind==='resume'){t.orders33=[];resetNav(t);t.think=0;t.task='Scouting';return {x:0,y:0,aim:t.aim};}else if(o.kind==='wait'){if(s.t-o.started>=Math.max(.1,o.seconds||5))return completeOrder(s,t,'Wait complete.');return v;}else if(o.kind==='aim'){t.aim=ang(t,goal);return completeOrder(s,t,'Aimed.');}else if(o.kind==='suppress'){if(!sameFloor(s,t,goal)){go(goal);return v;}v.aim=ang(t,goal);v.fire=true;if(s.t-o.started>=Math.max(1,o.seconds||5))return completeOrder(s,t,'Suppression complete.');}else if(o.kind==='move'||o.kind==='regroup'||o.kind==='scout'||o.kind==='defend'){if(d>.45||!sameFloor(s,t,goal)){go(goal);v.aim=enemy?ang(t,enemy):searchAim(s,t,v.x,v.y,goal,null,null)}else{if(o.kind==='move'||o.kind==='regroup')return completeOrder(s,t,'Position reached.');o.arrived??=s.t;v.aim=enemy?ang(t,enemy):t.aim+.25;if(o.kind==='scout'&&s.t-o.arrived>3)return completeOrder(s,t,'Area checked.');if(o.kind==='defend'&&o.seconds&&s.t-o.arrived>=o.seconds)return completeOrder(s,t,'Defense complete.');}if(enemy){v.aim=ang(t,enemy);v.fire=true;}}
 else if(o.kind==='attack'){let m=o.target&&(contacts.find(a=>a.id===o.target)||s.contacts?.[t.team]?.[o.target]);if(m&&m.state==='destroyed')return completeOrder(s,t,'Target eliminated.');if(m){goal={x:m.x,y:m.y};o.x=m.x;o.y=m.y;}if(o.target&&!s.tanks.some(a=>a.id===o.target&&a.state!=='destroyed'))return completeOrder(s,t,'Target eliminated.');if(o.target&&!m&&s.t-o.started>6&&dist(t,goal)<1.2)return completeOrder(s,t,'Last known position checked.');let wall=!o.target&&s.obs.find(a=>!a.dead&&['breakable_wall','barrel'].includes(a.type)&&goal.x>=a.x&&goal.x<a.x+a.width&&goal.y>=a.y&&goal.y<a.y+a.height);if(o.wall36&&!wall)return completeOrder(s,t,'Cover destroyed.');if(wall)o.wall36=true;if(sameFloor(s,t,goal)&&lineClear(s,t,goal,solid,wall)&&dist(t,goal)<12){v.aim=ang(t,goal);v.fire=true;o.fireSince??=s.t;if(!o.target&&!wall&&s.t-o.fireSince>2.5)return completeOrder(s,t,'Marked position fired upon.');}else{let p=observationGoal(s,t,{...goal,id:o.target||'order'});if(p?.demolish&&dist(t,p)<.4)v.mine=true;else go(p||goal);v.aim=ang(t,goal);}}
 else if(o.kind==='bomb'){if(!o.bomb&&!navClear(s,t,goal.x,goal.y)&&sameFloor(s,t,goal)){let choices=[];for(let radius of [.75,1.25,1.8])for(let j=0;j<16;j++){let a=j*TAU/16;choices.push({x:goal.x+Math.cos(a)*radius,y:goal.y+Math.sin(a)*radius})}let rr=route(s,t,choices);if(rr){goal=rr.at(-1);o.x=goal.x;o.y=goal.y;d=dist(t,goal);}}if(o.bomb){if(!s.mines.some(m=>m.id===o.bomb&&!m.dead)||dist(t,goal)>MINE_RADIUS+.5)return completeOrder(s,t,'Bomb placed; blast area clear.');Object.assign(v,retreatFrom(s,t,goal));}else if(d<.36&&sameFloor(s,t,goal)){if(TYPES[t.type][5]<=0)return completeOrder(s,t,'No bomb capability.');let old=s.uid;mine(s,t);if(s.uid!==old){o.bomb=s.mines.at(-1).id;o.x=t.x;o.y=t.y;radio33(s,t,'Bomb deployed. Clearing blast radius.');}}else go(goal);}
 else if(o.kind==='revive'||o.kind==='tow'){let a=s.tanks.find(a=>a.id===o.target);if(!a||a.state!=='burning')return completeOrder(s,t,'Rescue target no longer disabled.');if(o.kind==='tow'){if(t.towing===a.id){if(dist(t,a)<=1.1)return completeOrder(s,t,'Tank retrieved.');}else if(!t.towing&&!a.towedBy&&sameFloor(s,t,a)&&dist(t,a)<=TOW_RANGE&&lineClear(s,t,a,blocksMove)){t.towing=a.id;t.towLength=Math.max(.9,dist(t,a));t.hookAt=s.t;t.hookUntil=s.t+dist(t,a)/20;a.towedBy=t.id;a.lastTowBy=t.id;}else go(a,.9);}else if(sameFloor(s,t,a)&&(t.towing===a.id||dist(t,a)<=1.06&&lineClear(s,t,a,solid))){v.repair=true;v.repairTarget=a.id;}else go(a,.86);v.aim=ang(t,a);}
 else if(o.kind==='armor'){let p=s.pickups.find(p=>p.id===o.target);if(!p||p.usedBy?.includes(t.id)||t.armor>=stationLimit(t))return completeOrder(s,t,'Armor order complete or unavailable.');if(stationReserved38(s,t,p)){let foe=contacts.find(a=>a.id===p.user&&a.state==='active');if(foe){t.task='Interrupting enemy armor';v.aim=ang(t,foe);v.fire=sameFloor(s,t,foe)&&lineClear(s,t,foe)&&dist(t,foe)<10;if(!v.fire||dist(t,foe)>4)go(observationGoal(s,t,foe)||foe,1.1);return v;}let alternate=selectStation35(s,t,s.pickups.filter(a=>a!==p&&!stationReserved38(s,t,a)&&!a.usedBy?.includes(t.id)&&(a.readyAt||0)<=s.t));if(alternate){o.target=alternate.id;o.x=alternate.x;o.y=alternate.y;return v;}t.task='Waiting for armor';o.arrived??=s.t;if(enemy){v.aim=ang(t,enemy);v.fire=true;}else v.aim=searchAim(s,t,0,0,null,null,null);return v;}if(!armorSafe(s,t)){if(enemy){v.aim=ang(t,enemy);v.fire=true;}return v;}if(dist(t,p)<.72&&sameFloor(s,t,p)){if(p.user===t.id||!p.user&&stationEligible(s,t,p)){v.armorTarget35=p.id;o.arrived??=s.t;t.task=p.user===t.id?'Armoring':'Seeking Armor';}}else{let g=stationGoal35(s,t,p);if(!g)return completeOrder(s,t,'Armor station unreachable.');go(g);t.task='Seeking Armor';}}
 // Friendly-fire safeguard for all command fire.
 if(v.fire&&t.fireBlocked36>s.t&&Math.hypot(v.x,v.y)<.05){for(let a of [v.aim+Math.PI/2,v.aim-Math.PI/2]){let p={x:t.x+Math.cos(a)*.8,y:t.y+Math.sin(a)*.8};if(navClear(s,t,p.x,p.y)){v.x=Math.cos(a);v.y=Math.sin(a);break}}}
 if(Math.hypot(v.x,v.y)<.03&&!o.arrived&&!o.bomb&&['move','bomb','regroup','scout'].includes(o.kind)&&d>.5){o.blocked??=s.t;if(s.t-o.blocked>3)return completeOrder(s,t,'Route blocked — order canceled.')}else o.blocked=null;return v;
}
// Objective liveness, explicit station ownership and floor-specific explosive planning.
function clearStation35(s,t){for(let p of s.pickups||[])if(p.user===t.id){p.user=null;p.progress=0}t.station=null;t.stationWait=0;t.stationWaitId=null;}
function stationSpots35(p){return [p,...Array.from({length:8},(_,j)=>({x:p.x+Math.cos(j*TAU/8)*.43,y:p.y+Math.sin(j*TAU/8)*.43}))]}
function stationGoal35(s,t,p){if(stationReserved38(s,t,p))return null;if(!sameFloor(s,t,p))return p;let old=t.stationRoute35;if(old?.id===p.id&&old.until>s.t&&old.goal&&navClear(s,t,old.goal.x,old.goal.y,true))return old.goal;let rr=route(s,t,stationSpots35(p));if(!rr){t.stationRetry35??={};t.stationRetry35[p.id]=s.t+5;return null}let goal=rr.at(-1);t.stationRoute35={id:p.id,goal,until:s.t+2};return goal;}
function selectStation35(s,t,choices){for(let p of choices){if(t.stationRetry35?.[p.id]>s.t)continue;let goal=stationGoal35(s,t,p);if(goal)return p}return null}
function watchdog35(s,t){let g=t.navGoal35;if(!g||s.t-g.at>.6||t.station||t.repairing||t.orders33?.[0]?.kind==='defend'&&t.orders33[0].arrived){t.watch35=null;return}let w=t.watch35;if(!w||dist(w.goal,g)>.8){t.watch35={goal:g,x:t.x,y:t.y,at:s.t};return}if(dist(w,t)>.65){t.watch35={goal:g,x:t.x,y:t.y,at:s.t};return}if(s.t-w.at<2)return;t.avoid35={x:g.x,y:g.y,until:s.t+6};if(t.stationRoute35){t.stationRetry35??={};t.stationRetry35[t.stationRoute35.id]=s.t+6;t.stationRoute35=null;}if(t.searchContact){t.contactRetry35??={};t.contactRetry35[t.searchContact]=s.t+3;}let o=t.orders33?.[0];if(o){o.retries35=(o.retries35||0)+1;if(o.retries35>=2){completeOrder(s,t,'Route blocked — order canceled.');}}resetNav(t);t.observe33=null;t.patrol=null;t.enemyPost=null;t.moveIntent=null;t.navGoal35=null;t.watch35=null;}

// === Explosive hazards and evacuation ===
function hazards35(s,t){let range=({easy:4.5,normal:6,hard:7,expert:8}[botDifficulty67(s,t)]||6),out=[];for(let m of s.mines){if(m.dead||!sameFloor(s,t,m))continue;if(m.owner===t.id||m.team===t.team||dist(t,m)<range||detected(s,t,m)){let end=m.end;if(m.owner!==t.id&&s.t>=m.at+.7&&dist(t,m)<1.3)end=Math.min(end,s.t+.35);out.push({id:'m'+m.id,x:m.x,y:m.y,r:MINE_RADIUS+.40,end,own:m.owner===t.id,mine:true});}}
 for(let a of s.tanks)if(a.state==='burning'&&sameFloor(s,t,a)&&dist(t,a)<range)out.push({id:'t'+a.id,x:a.x,y:a.y,r:1.85,end:Math.min(a.burnEnd,s.t+.15),shield:true,burning:true,tank:a.id});
 for(let b of s.shots)if(b.mortar&&!b.dead&&sameFloor(s,t,{x:b.tx,y:b.ty})&&dist(t,{x:b.tx,y:b.ty})<range)out.push({id:'s'+b.id,x:b.tx,y:b.ty,r:MORTAR_BLAST+.4,end:s.t+b.flight-b.age});
 // Forecast chains from known live explosives. An intact isolated barrel is not a threat.
 let barrels=s.obs.filter(o=>!o.dead&&o.type==='barrel'&&sameFloor(s,t,o)&&dist(t,{x:o.x+.5,y:o.y+.5})<range+BARREL_RADIUS);for(let o of barrels)if(o.pressUntil34>s.t)out.push({id:'b'+o.id,x:o.x+.5,y:o.y+.5,r:BARREL_RADIUS+.4,end:s.t+Math.max(0,.5-(o.pressProgress34||0)*.5),shield:true});
 for(let i=0;i<out.length;i++){let h=out[i];for(let o of barrels){let p={x:o.x+.5,y:o.y+.5},id='b'+o.id;if(dist(h,p)<=h.r-.38&&(!h.shield||lineClear(s,h,p,solid,o))&&!out.some(q=>q.id===id)){out.push({...p,id,r:BARREL_RADIUS+.4,end:h.end,shield:true});}}for(let q of out)if(q.mine&&q!==h&&dist(h,q)<=h.r-.38&&(!h.shield||lineClear(s,h,q,solid)))q.end=Math.min(q.end,h.end);}
 for(let pass=0;pass<out.length;pass++){let changed=false;for(let h of out)for(let q of out)if(h!==q&&q.end>h.end&&(q.mine||q.burning||q.id.startsWith('b'))&&dist(h,q)<=h.r-.38&&(!h.shield||lineClear(s,h,q,solid,s.obs.find(o=>'b'+o.id===q.id)))){q.end=h.end;changed=true}if(!changed)break;}return out;}
function escape35(s,t,intent={}){if(!TYPES[t.type][0])return null;let hazards=hazards35(s,t),speed=TYPES[t.type][0]*(t.towing?TOW_SPEED:1),buffer=({easy:.20,normal:.45,hard:.7,expert:.95}[botDifficulty67(s,t)]||.45),old=t.escape35;
 let inside=(p,h)=>dist(p,h)<h.r&&(!h.shield||lineClear(s,h,p,solid,s.obs.find(o=>'b'+o.id===h.id)));let rescue=h=>h.burning&&s.tanks.some(a=>a.id===h.tank&&a.team===t.team&&a.state==='burning'&&a.burnEnd-s.t>Math.max(.8,s.cfg.repair-(t.repair||0))+.5&&(t.repairing===a.id||t.towing===a.id||intent.repair&&(!intent.repairTarget||intent.repairTarget===a.id)));hazards=hazards.filter(h=>!rescue(h));let danger=hazards.filter(h=>inside(t,h)&&(h.burning||h.own||h.end-s.t<Math.max(0,h.r-dist(t,h))/speed+buffer+1.1));let probe={x:t.x+(intent.x||0)*speed*.7,y:t.y+(intent.y||0)*speed*.7};let crossing=hazards.filter(h=>!inside(t,h)&&inside(probe,h)&&h.end-s.t<1.5+buffer);if(!danger.length&&!crossing.length){t.escape35=null;return null;}let active=[...new Set([...danger,...crossing,...hazards.filter(h=>h.end-s.t<2+buffer)])];let safe=p=>active.every(h=>!inside(p,h));if(old&&old.until>s.t&&safe(old.goal)){let v=navigate(s,t,old.goal);if(Math.hypot(v.x,v.y)>.04)return v;}
 let opts=[];for(let r of [.8,1.5,2.4,3.2,4.2,5.2])for(let j=0;j<16;j++){let a=j*TAU/16,p={x:t.x+Math.cos(a)*r,y:t.y+Math.sin(a)*r};if(sameFloor(s,t,p)&&navClear(s,t,p.x,p.y,true)&&safe(p))opts.push(p)}let rr=route(s,t,opts);if(rr?.length){let goal=rr.at(-1);t.escape35={goal,until:s.t+.85};let v=navigate(s,t,goal);if(Math.hypot(v.x,v.y)>.04)return v;}if(danger.length)return retreatFrom(s,t,danger[0]);return {x:0,y:0,wait38:true};}
function clearCover35(s,t){if(TYPES[t.type][5]<=0||s.mines.some(m=>!m.dead&&m.owner===t.id&&dist(t,m)<MINE_RADIUS+.5))return null;let walls=s.obs.filter(o=>!o.dead&&['breakable_wall','barrel'].includes(o.type)&&sameFloor(s,t,o)).sort((a,b)=>dist(t,{x:a.x+.5,y:a.y+.5})-dist(t,{x:b.x+.5,y:b.y+.5}));for(let o of walls.slice(0,6)){let p={x:o.x+o.width/2,y:o.y+o.height/2};if(dist(t,p)<1.8)return {x:0,y:0,aim:ang(t,p),mine:true};let rr=route(s,t,routeTargets(s,t,p,1.3));if(rr)return {...navigate(s,t,rr.at(-1)),aim:ang(t,p)};}return null;}
function stabilize38(s,t,i){let x=Number(i.x)||0,y=Number(i.y)||0,n=Math.hypot(x,y),old=t.motion38||{x:0,y:0,at:s.t,hold:0};let emergency=t.type==='homing'||t.task==='Evading explosives';if(!t.hazard40||s.t-t.hazard40.at>.12){t.hazard40={at:s.t,v:escape35(s,t,i)};}let ev=t.hazard40.v;if(ev){clearStation35(s,t);t.stationBlockedUntil=s.t+1;t.task=ev.wait38?'Waiting out explosives':'Evading explosives';t.watch35=null;return {...i,...ev,mine:false,repair:false,armorTarget35:null};}let leader=t.companion&&s.tanks.find(a=>a.team===t.team&&!a.ai&&a.state==='active'&&(t.follow42??a.followOrder)),rad=leader?followRadius(t,leader):0;if(leader&&rad&&!emergency&&!t.orders33?.length&&!i.repair&&t.task!=='Rescuing'&&sameFloor(s,t,leader)&&dist(t,leader)>rad-.6&&dist({x:t.x+x*.4,y:t.y+y*.4},leader)>dist(t,leader)+.02){x=0;y=0;n=0;t.think=0;}if(i.wait38||t.station||n<.035){t.motion38={x:0,y:0,at:s.t,hold:old.hold||0};return {...i,x:0,y:0};}if(!emergency){let hx=old.x,hy=old.y,hn=Math.hypot(hx,hy);if(s.t<(old.hold||0))return {...i,x:0,y:0};if(hn>.15&&(hx*x+hy*y)/(hn*n)<-.35){t.motion38={x:0,y:0,at:s.t,hold:s.t+.22};t.watch35=null;return {...i,x:0,y:0};}let rate=Math.min(1,DT*9);x=hx+(x-hx)*rate;y=hy+(y-hy)*rate;}t.motion38={x,y,at:s.t,hold:0};return {...i,x,y};}
function armorDefense43(s,t){if(!t.companion)return null;let p=s.pickups.find(a=>a.user===t.id);if(!p)return null;let known=[...(s.visibleContacts?.[t.team]||[]),...memoryRecords(s,t)].filter(a=>a.state==='active'&&sameFloor(s,t,a)),seen=s.visibleContacts?.[t.team]||[];let threat=known.sort((a,b)=>rampTravel(s,t,a)/(TYPES[a.type]?.[0]||1)-rampTravel(s,t,b)/(TYPES[b.type]?.[0]||1))[0];if(!threat)return {x:0,y:0,aim:searchAim(s,t,0,0,null,null,null),armorTarget35:p.id};let visible=seen.some(a=>a.id===threat.id),clear=visible&&lineClear(s,t,threat),aim=ang(t,threat),speed=TYPES[threat.type]?.[0]||0,eta=speed?rampTravel(s,t,threat)/speed:Infinity;if(threat.type==='homing'&&eta<Math.max(1.1,5-p.progress)&&(!clear||dist(t,threat)<3.5)||visible&&dist(t,threat)<2.2){clearStation35(s,t);t.stationBlockedUntil=s.t+3;t.think=0;t.task='Evading threat';return {...retreatFrom(s,t,threat),aim,fire:clear};}return {x:0,y:0,aim,fire:clear,armorTarget35:p.id};}
function bot(s,t){
 if(s.t<t.think)return t.input;t.think=s.t+(t.companion?({easy:.24,normal:.12,hard:.10,expert:.08}[botDifficulty67(s,t)]||.12):.12);watchdog35(s,t);routeRecovery(s,t);
 // Explicit tactical orders must override automatic objective behavior.
 if(t.companion&&t.orders33?.length){let order=commandBot(s,t);if(order){t.input=order;return order}}
 let defense43=armorDefense43(s,t);if(defense43){t.input=defense43;return defense43;}
 const following=t.companion&&s.tanks.some(a=>a.team===t.team&&!a.ai&&a.state==='active'&&(t.follow42??a.followOrder));
 if(!following&&!s.rescuePlan?.[t.id]){const action62=botBattle62(s,t);if(action62){t.input=action62;return action62;}}
 let cfg=TYPES[t.type],contacts=(cfg[0]===0||t.type==='homing')?s.tanks.filter(a=>a.team!==t.team&&a.state!=='destroyed'&&(!inSmoke(s,t)&&!inSmoke(s,a)&&(t.type==='homing'||sameFloor(s,t,a)))).map(a=>({id:a.id,x:a.x,y:a.y,state:a.state,type:a.type,vx:s.intents34?.[a.id]?.x*TYPES[a.type][0]||0,vy:s.intents34?.[a.id]?.y*TYPES[a.type][0]||0})):botContacts(s,t),enemy=contacts.filter(a=>sameFloor(s,t,a)).sort((a,b)=>dist(t,a)-dist(t,b))[0],ally=s.tanks.find(a=>t.type!=='homing'&&a.id===s.rescuePlan?.[t.id]&&a.state==='burning'),memory=enemy?null:rememberedGoal(s,t),goal=ally||enemy||memory;
 let aim=enemy?ang(t,enemy):t.aim+.20,fireNow=!!enemy&&lineClear(s,t,enemy),mortarTarget=null;let follow=t.companion?followGoal(s,t):null,leader=t.companion?s.tanks.find(a=>!a.ai&&a.team===t.team&&a.state==='active'):null,stance=leader?.aiStance||'intermediate',pickup=cfg[0]&&!ally&&!follow&&!(stance==='guard'&&leader)&&armorSafe(s,t)&&t.type!=='homing'&&t.armor<(t.boss?stationLimit(t):Math.min(3,stationLimit(t)))?selectStation35(s,t,(s.pickups||[]).filter(p=>sameFloor(s,t,p)&&!p.usedBy?.includes(t.id)&&(!p.user||p.user===t.id)&&(p.readyAt||0)<=s.t&&dist(t,p)<9&&(!leader||leader.armor>=t.armor||dist(leader,p)>dist(t,p)+2||p.user===t.id)).sort((a,b)=>dist(t,a)-dist(t,b))):null;
 if(isMortar(t.type)){let candidates=contacts.filter(e=>sameFloor(s,t,e)&&e.state==='active'&&dist(t,e)>=MORTAR_MIN&&dist(t,e)<=MORTAR_RANGE).sort((a,b)=>dist(t,a)-dist(t,b));mortarTarget=candidates.find(e=>!s.tanks.some(a=>a.team===t.team&&a.state!=='destroyed'&&dist(a,e)<=MORTAR_BLAST+.35))||null;fireNow=!!mortarTarget;if(mortarTarget){aim=ang(t,mortarTarget);goal=mortarTarget}else if(enemy&&dist(t,enemy)<MORTAR_MIN){goal={x:clamp(t.x-Math.cos(ang(t,enemy))*3,.5,s.w-.5),y:clamp(t.y-Math.sin(ang(t,enemy))*3,.5,s.h-.5)}}}
 // Use observed snapshots only. Search by sweeping around a last-known direction rather than tracking the hidden target.
 if(!enemy&&memory)aim=ang(t,memory)+Math.sin(s.t*3+botSeed(t))*.85;
 if(t.type==='green'){let b=greenAim38(s,t,contacts);fireNow=b!==null;if(fireNow)aim=b;}else if(enemy&&!fireNow&&['purple','brown','commander','bastion'].includes(t.type)){let b=bankAim(s,t,enemy);if(b!==null){aim=b;fireNow=true}}
 
 // Companions default to independent exploration; follow is an explicit, reversible order.
 let evading=false,x=0,y=0,repair=!!ally&&dist(t,ally)<=1.05&&lineClear(s,t,ally,blocksMove),stop=0;if(t.towing){let a=towTarget(s,t);if(a&&a.team===t.team){ally=a;repair=true;goal=a}}else if(ally&&dist(t,ally)>1.05&&dist(t,ally)<=TOW_RANGE&&!ally.towedBy&&lineClear(s,t,ally,blocksMove)){let nearest=s.tanks.filter(a=>a.state==='burning'&&!a.towedBy&&dist(t,a)<=TOW_RANGE&&lineClear(s,t,a,blocksMove)).sort((a,b)=>dist(t,a)-dist(t,b))[0];if(nearest===ally)towToggle(s,t)}
 if(t.companion){let was=t.navSample;if(was){let elapsed=s.t-was.at;if(was.moving&&dist(t,was)<.055)t.blockedFor=(t.blockedFor||0)+elapsed;else t.blockedFor=0;}t.navSample={x:t.x,y:t.y,at:s.t,moving:false};
  if(ally){goal=ally;stop=.86;t.task='Rescuing'}
  else if(follow){goal=follow.goal;stop=follow.stop;t.task='Following'}
   else if(stance==='guard'&&leader){let d=dist(t,leader);goal=d>3.2?leader:null;stop=2.2;t.task='Guarding';if(d<3.2&&enemy&&dist(t,enemy)<3&&fireNow){let a=ang(t,enemy)+Math.PI;let p={x:t.x+Math.cos(a),y:t.y+Math.sin(a)};if(dist(leader,p)<3.2&&navClear(s,t,p.x,p.y)){goal=p;stop=0}}}
   else if(pickup&&(!enemy||stance==='intermediate'&&dist(t,enemy)>5)){goal=stationGoal35(s,t,pickup);stop=0;t.task='Seeking Armor'}
  else if(enemy){let d=dist(t,enemy);t.task='Engaging';if(!fireNow||d>(stance==='attack'?2.8:4.5)){goal=enemy;stop=fireNow?(stance==='attack'?2.2:3.6):1.4}else{let a=ang(t,enemy),side=botSeed(t)%2<1?1:-1;let candidates=[a+side*Math.PI/2,a-side*Math.PI/2,a+Math.PI];goal=null;for(let b of candidates){let p={x:t.x+Math.cos(b)*1.4,y:t.y+Math.sin(b)*1.4};if(navClear(s,t,p.x,p.y)&&navSegment(s,t,t,p)){goal=p;break}}}}
  else if(memory){goal=memory;stop=0;t.task='Searching'}
  else{goal=patrolGoal(s,t);t.task='Scouting'}
  if(t.blockedFor>.75&&!memory){resetNav(t);if(!ally&&!follow&&!enemy&&!memory&&stance!=='guard'){goal=patrolGoal(s,t);stop=0}}
  if(goal&&!repair&&(stop?dist(t,goal)>stop+.06:dist(t,goal)>.20)){({x,y}=navigate(s,t,goal,stop));t.navSample={x:t.x,y:t.y,at:s.t,moving:Math.hypot(x,y)>.1||dist(t,goal)>(stop||.3)+.3};}
  if(!enemy&&!repair)aim=searchAim(s,t,x,y,goal,follow||ally?null:memory,null);
  }else if(cfg[0]){
   let was=t.navSample;if(was){let elapsed=s.t-was.at;if(was.moving&&dist(t,was)<.035)t.blockedFor=(t.blockedFor||0)+elapsed;else t.blockedFor=0}t.navSample={x:t.x,y:t.y,at:s.t,moving:false};
   let defensive=defensiveRole(t),searching=!ally&&!enemy,post=null;
   if(searching&&!memory){post=enemySearchGoal(s,t);goal=post;t.task=defensive?'Defending':'Patrolling'}else if(searching){t.task='Investigating';}
   else{t.enemyPost=null;t.task=ally?'Rescuing':'Engaging'}
   if(goal&&!repair&&(ally||!fireNow||dist(t,goal)>(isMortar(t.type)?MORTAR_RANGE:5))){let stop=ally ? .86 : 0;if(dist(t,goal)>(stop||.28)){({x,y}=navigate(s,t,goal,stop));t.navSample={x:t.x,y:t.y,at:s.t,moving:true}}}
   if(searching&&!repair)aim=searchAim(s,t,x,y,goal,memory,post||t.enemyPost);
  }
   if(!enemy&&!repair&&!cfg[0])aim=searchAim(s,t,0,0,null,null,null);if(s.floorCount>1&&cfg[0]&&!enemy&&!ally&&!follow&&!memory&&(!pickup||dist(t,pickup)>2)&&s.t>(t.nextFloorSearch||8)){let f=floorOf(s,t);if(!t.floorGoal||t.floorGoal.from!==f){let choices=s.ramps.filter(r=>r.from===f).sort((a,b)=>(t.floorVisited?.[a.to]||-100)-(t.floorVisited?.[b.to]||-100)||dist(t,a)-dist(t,b));t.floorGoal=choices[0];}if(t.floorGoal){({x,y}=navigate(s,t,t.floorGoal));t.task='Searching floors';}}if(t.lastFloor!==floorOf(s,t)){t.lastFloor=floorOf(s,t);t.floorVisited??={};t.floorVisited[t.lastFloor]=s.t;t.nextFloorSearch=s.t+10;t.floorGoal=null;}
  if(['purple','black','white','pink','gray','player','mortar','hunter','commander','siege','bastion'].includes(t.type)){let threat=s.shots.find(b=>b.owner!==t.id&&dist(t,b)<2.4&&approaching(b,t));if(threat){let a=Math.atan2(threat.dy,threat.dx)+Math.PI/2;if(!free(s,t.x+Math.cos(a)*.6,t.y+Math.sin(a)*.6,t))a+=Math.PI;x=Math.cos(a);y=Math.sin(a);repair=false;evading=true}}
 let incoming=s.shots.find(b=>b.mortar&&!b.dead&&dist(t,{x:b.tx,y:b.ty})<MORTAR_BLAST+.35);if(incoming&&cfg[0]){let a=ang({x:incoming.tx,y:incoming.ty},t);if(dist(t,{x:incoming.tx,y:incoming.ty})<.05)a=botSeed(t);x=Math.cos(a);y=Math.sin(a);if(!free(s,t.x+x*.5,t.y+y*.5,t)){a+=Math.PI/2;x=Math.cos(a);y=Math.sin(a)}repair=false}let armorTarget35=null;if(pickup&&!evading&&!incoming&&!ally&&(!enemy||dist(t,enemy)>5)){if(dist(t,pickup)<.72&&stationEligible(s,t,pickup)){x=0;y=0;armorTarget35=pickup.id;t.task=pickup.user===t.id?'Armoring':'Seeking Armor';}else{let g=stationGoal35(s,t,pickup);if(g){({x,y}=navigate(s,t,g));t.task='Seeking Armor';}}}if(!ally&&t.type!=='homing'&&(t.stationBlockedUntil||0)>s.t&&s.pickups.some(p=>dist(t,p)<1.2)&&!evading&&!incoming&&cfg[0]){let nearest=s.pickups.slice().sort((a,b)=>dist(t,a)-dist(t,b))[0],a=dist(t,nearest)<.1?t.body:ang(nearest,t);let escape=[a,a+.75,a-.75,a+1.5,a-1.5,a+Math.PI].find(a=>navSegment(s,t,t,{x:t.x+Math.cos(a)*.8,y:t.y+Math.sin(a)*.8}));if(escape!==undefined){x=Math.cos(escape);y=Math.sin(escape);t.task='Repositioning';evading=true}}if(t.type==='homing'){let left=t.bombsLeft??5;let quarry=contacts.slice().sort((a,b)=>rampTravel(s,t,a)-rampTravel(s,t,b))[0];if(!quarry){let q=patrolGoal(s,t);if(q)({x,y}=navigate(s,t,q));}if(quarry){if(sameFloor(s,t,quarry)){({x,y}=navigate(s,t,quarry,0));aim=ang(t,quarry);if(dist(t,quarry)<1.6&&lineClear(s,t,quarry,solid)){x=Math.cos(aim);y=Math.sin(aim);}}else{let f=floorOf(s,t),dest=floorOf(s,quarry),r=s.ramps.filter(r=>r.from===f&&Math.sign(r.to-f)===Math.sign(dest-f)).sort((a,b)=>dist(t,a)-dist(t,b))[0];if(r){({x,y}=navigate(s,t,r));aim=ang(t,r);}}}if(left>0){let ownBomb=s.mines.find(m=>m.owner===t.id&&!m.dead&&dist(t,m)<2.85);if(ownBomb){let a=ang(ownBomb,t);if(dist(t,ownBomb)<.15)a=t.body;let opts=[a,a+.8,a-.8,a+1.6,a-1.6];let b=opts.find(b=>navSegment(s,t,t,{x:t.x+Math.cos(b)*1.1,y:t.y+Math.sin(b)*1.1}));if(b!==undefined){x=Math.cos(b);y=Math.sin(b)}}}fireNow=false;}let yellowBomb=t.type==='yellow'&&!ally&&((enemy&&dist(t,enemy)<4.5)||(!enemy&&Math.hypot(x,y)>.2))&&s.t-(t.lastBomb||-10)>1.5&&!s.mines.some(m=>m.owner===t.id&&!m.dead&&dist(t,m)<2.5)&&!s.tanks.some(a=>a!==t&&a.team===t.team&&a.state!=='destroyed'&&dist(t,a)<2.8);if(t.type==='yellow'){let m=s.mines.find(m=>m.owner===t.id&&!m.dead&&dist(t,m)<2.7);if(m){let a=dist(t,m)<.1?t.body:ang(m,t);let b=[a,a+.8,a-.8,a+1.6,a-1.6].find(b=>navSegment(s,t,t,{x:t.x+Math.cos(b),y:t.y+Math.sin(b)}));if(b!==undefined){x=Math.cos(b);y=Math.sin(b)}}}if(!evading&&!enemy&&!ally&&!follow&&!pickup&&!incoming&&t.type!=='homing'&&t.type!=='yellow'&&Math.hypot(x,y)>.1){let prev=t.moveIntent;if(prev&&s.t<prev.until&&x*prev.x+y*prev.y<-.25&&navClear(s,t,t.x+prev.x*.5,t.y+prev.y*.5)){x=prev.x;y=prev.y}else if(!prev||s.t>=prev.until||x*prev.x+y*prev.y<.8)t.moveIntent={x,y,until:s.t+.65}}else t.moveIntent=null;let demo=false;if(!evading&&!incoming&&!ally&&!follow&&!pickup&&cfg[0]&&t.type!=='homing'){let m=memory||(!fireNow&&enemy?observationGoal(s,t,enemy):null);if(m){if(m.unreachable){x=0;y=0}else if(m.demolish&&dist(t,m)<.4){x=0;y=0;demo=true;t.task='Clearing cover'}else if(memory||!fireNow){({x,y}=navigate(s,t,m));aim=ang(t,m.contact||enemy||m);}}}if(!enemy&&!ally&&!follow&&!pickup&&!incoming&&!evading&&cfg[0]&&t.type!=='homing'&&Math.hypot(x,y)<.04&&(!goal||t.recover33>s.t)){let v=clearCover35(s,t);if(v){x=v.x;y=v.y;aim=v.aim;demo=!!v.mine;t.task='Clearing cover';}}if(cfg[0]&&t.recover33>s.t&&!ally&&!follow&&!pickup&&!armorTarget35&&!evading&&!incoming&&!fireNow&&Math.hypot(x,y)<.04){let p=exploration35(s,t,false);if(p)({x,y}=navigate(s,t,p));if(Math.hypot(x,y)<.04){let v=clearCover35(s,t);if(v){x=v.x;y=v.y;aim=v.aim;demo=!!v.mine;}}}if(t.type==='hunter'&&(s.t+botSeed(t))%4>2.6)fireNow=false;if(fireNow&&cfg[0]&&t.fireBlocked36>s.t&&!evading&&!incoming&&!ally&&!armorTarget35){for(let a of [aim+Math.PI/2,aim-Math.PI/2]){let p={x:t.x+Math.cos(a)*.8,y:t.y+Math.sin(a)*.8};if(navSegment(s,t,t,p)){x=Math.cos(a);y=Math.sin(a);t.task='Clearing firing lane';break}}}t.input={x,y,armorTarget35,aim:aim+(t.type==='green'?0:t.type==='brown'?.05*Math.sin(s.t*4):.025*Math.sin(s.t*5)),fire:fireNow&&(!ally||t.towing===ally.id),mortarTarget,mine:demo|| (t.type==='homing'?(t.bombsLeft??5)>0&&s.t-(t.lastBomb||-10)>2.4&&!s.mines.some(m=>m.owner===t.id&&!m.dead&&dist(t,m)<2.7):t.type==='yellow'?yellowBomb:!ally&&cfg[5]>0&&!!enemy&&dist(t,enemy)<3.5&&s.t%3<.15&&(!t.companion||!s.tanks.some(a=>a!==t&&a.team===t.team&&a.state!=='destroyed'&&dist(t,a)<3))),repair,repairTarget:repair?ally.id:null};return t.input
}
function repairTank(s,a,t=null){clearTow(s,a);a.state='active';a.down39=null;a.stunUntil=0;a.helpUntil=0;a.burnEnd=0;a.last=null;a.cd=.3;a.think=0;a.input={};a.patrol=null;a.repairing=null;a.repair=0;resetNav(a);if(t){t.stats.revives++;if(a.lastTowBy===t.id)t.stats.towRescues=(t.stats.towRescues||0)+1;if((t.id===(s.controller33||'local'))){s.recordEvents??=[];s.recordEvents.push({kind:'revive',type:'Revives'});if(a.lastTowBy===t.id)s.recordEvents.push({kind:'rescue',type:'Tow rescues'})}}a.lastTowBy=null;;a.stats.revived++;effect(s,a.x,a.y,.8,'repair')}
function roundResult(s,winner){s.result={winner,stats:s.tanks.map(t=>({id:t.id,name:t.name,team:t.team,state:t.state,stats:copy(t.stats)}))}}
 function pendingWeapons(s,team){return s.shots.some(b=>!b.dead&&b.team===team)||s.mines.some(m=>!m.dead&&m.team===team);}
 function hostileWeapons(s,team){return s.shots.some(b=>!b.dead&&b.team!==team)||s.mines.some(m=>!m.dead&&m.team!==team);}
 function finalWinner(s,teams){return teams[0]||(['campaign','survival'].includes(s.cfg.mode)?'players':null);}
 function resolveLastBurning(s){let teams=[...new Set(s.tanks.filter(t=>t.state!=='destroyed').map(t=>t.team))];let eliminated=teams.filter(team=>!s.tanks.some(t=>t.team===team&&t.state==='active'));if(!eliminated.length)return;if(teams.length-eliminated.length<=1){s.shots=[];celebrateMines(s);}s.autoEliminate40=true;try{for(let t of s.tanks)if(eliminated.includes(t.team)&&t.state==='burning')destroy(s,t);}finally{s.autoEliminate40=false;}}
 function celebrateMines(s){if(s.victoryMines)return;s.victoryMines=true;for(let m of s.mines)if(!m.dead){m.dead=true;effect(s,m.x,m.y,MINE_RADIUS,'bombBlast');}s.mines=[];}
 function secureVictory(s){if(s.battle62)return !!s.result;resolveLastBurning(s);let alive=s.tanks.filter(t=>t.state!=='destroyed'),teams=[...new Set(alive.map(t=>t.team))];if(teams.length>1)return false;if(!s.tanks.some(t=>t.team==='enemy'&&t.state!=='destroyed')&&s.tanks.some(t=>t.team==='enemy'))celebrateMines(s);else if(!s.tanks.some(t=>t.team==='enemy')&&teams.length===1)celebrateMines(s);
  if(!teams.length){s.settle+=DT;s.fx=s.fx.filter(f=>f.until>s.t);if(!s.victoryMines||s.settle>.6)roundResult(s,finalWinner(s,teams));return true;}
  if(!alive.some(t=>t.state==='active')){s.settle=0;return false;}s.shots=[];s.mines=[];
  for(let a of alive)if(a.state==='burning')repairTank(s,a);s.shots=[];s.mines=[];for(let a of alive){a.repairing=null;a.repair=0;clearTow(s,a)}for(let p of s.pickups||[]){if(!p.user)continue;let t=alive.find(t=>t.id===p.user);if(!t||t.type!=='player'||t.state!=='active'||dist(t,p)>=.72||t.armor>=stationLimit(t)){if(t)t.station=null;p.user=null;p.progress=0;continue;}t.station=p.id;p.progress=(p.progress||0)+DT;if(p.progress+1e-8>=5){p.usedBy??=[];if(!p.usedBy.includes(t.id))p.usedBy.push(t.id);t.armor++;t.armorMax=stationLimit(t);t.station=null;p.user=null;p.progress=0;p.readyAt=s.t+5;effect(s,p.x,p.y,.55,'repair');}}s.settle+=DT;s.fx=s.fx.filter(f=>f.until>s.t);if(s.settle>.6&&!s.pickups.some(p=>p.user))roundResult(s,teams[0]);return true;}
 function canEndDefeat(s,id){if(!s||s.result||!['campaign','classic','survival'].includes(s.cfg.mode))return false;let own=s.tanks.find(t=>t.id===id);return !!own&&own.team==='players'&&!s.tanks.some(t=>t.team===own.team&&t.state==='active')&&s.tanks.some(t=>t.team===own.team&&t.state==='burning')&&s.tanks.some(t=>t.team!==own.team&&t.state==='active')&&!pendingWeapons(s,own.team);}
 function endDefeat(s,id){if(!canEndDefeat(s,id))return false;let team=s.tanks.find(t=>t.id===id).team;for(let t of s.tanks)if(t.team===team&&t.state==='burning')destroy(s,t);secureVictory(s);return true;}

// === Fixed-timestep simulation ===
// A tread can depress the pad before the tank center enters it. Check again
// after movement so the gate and plate agree in the very same snapshot.
function latchGates(s){
 let links;
 for(const p of s.obs)if(p.type==='pressure_plate'&&!p.dead){
  p.pressed=s.tanks.some(t=>t.state!=='destroyed'&&Math.hypot(
   t.x-clamp(t.x,p.x,p.x+p.width),t.y-clamp(t.y,p.y,p.y+p.height))<R-1e-8);
  if(p.pressed)(links??=new Set()).add(p.linkId);
 }
 if(links)for(const g of s.obs)if(g.type==='gate'&&links.has(g.linkId)){
  g.openUntil=s.t+(g.openSeconds||8);g.open=true;
 }
}
function step(s,inputs={}){if(s.result)return;s.t+=DT;if(secureVictory(s))return;
latchGates(s);
for(let o of s.obs)if(o.type==='gate'){let was=o.open;o.open=(o.openUntil||0)>s.t;let warning=o.open?Math.ceil(Math.max(0,o.openUntil-s.t)):0;if(o.open&&warning<=3&&warning!==o.gateWarn41)effect(s,o.x+o.width/2,o.y+o.height/2,.4,'gateWarning');o.gateWarn41=warning;if(was&&!o.open){let victims=s.tanks.filter(t=>t.state!=='destroyed'&&Math.hypot(t.x-clamp(t.x,o.x,o.x+o.width),t.y-clamp(t.y,o.y,o.y+o.height))<R+1e-8);effect(s,o.x+o.width/2,o.y+o.height/2,.7,'gateClose');for(let t of victims)destroy(s,t,{kind:'gate'});}}
for(let t of s.tanks)if(!t.ai){t.followOrder=clamp(Number(inputs[t.id]?.follow)||0,0,3);let a=inputs[t.id]?.aiStance;if(['guard','intermediate','attack'].includes(a))t.aiStance=a;}for(let t of s.tanks)if(!t.ai&&t.state==='burning'&&(inputs[t.id]?.help||inputs[t.id]?.repair)) {t.helpUntil=t.burnEnd;s.nextSense=0;}if(s.t+1e-8>=(s.nextSense||0)){perceive(s);planRescues(s);s.nextSense=s.t+.12;}s.intents34=Object.create(null);for(let t of s.tanks)if(t.state==='active'){
 if(t.ai){
  decisionGrids.set(t,[]);
  try{s.intents34[t.id]=stabilize38(s,t,bot(s,t));}finally{decisionGrids.delete(t)}
 }else s.intents34[t.id]=inputs[t.id]||{};
}for(let t of s.tanks){t.cd-=DT;t.mcd-=DT;if(t.state!=='active'){t.barrelPress34=null;if(!t.ai&&Number.isSafeInteger(inputs[t.id]?.repairCommand))t.lastRepairCommand=inputs[t.id].repairCommand;if(!t.ai&&Number.isSafeInteger(inputs[t.id]?.towCommand))t.lastTowCommand=inputs[t.id].towCommand;continue;}let i=s.intents34[t.id]||{};if(t.ai&&t.companion&&Math.hypot(i.x||0,i.y||0)>.15&&!i.fire&&!i.repair&&!['aim','suppress','defend'].includes(t.orders33?.[0]?.kind)&&!t.task?.includes('Evading')){let a=Math.atan2(i.y,i.x);i={...i,aim:a+.28*Math.sin(s.t*3+botSeed(t))};}if(t.ai&&TYPES[t.type][0]>0){if(!t.orders33?.length&&!['homing','green'].includes(t.type)&&!isMortar(t.type)){let trapped=(s.visibleContacts?.[t.team]||[]).find(e=>e.state==='active'&&sameFloor(s,t,e)&&dist(t,e)<7&&lineClear(s,t,e,solid)&&s.obs.some(o=>o.type==='gate'&&o.open&&o.openUntil-s.t<=2.5&&e.x>=o.x&&e.x<=o.x+o.width&&e.y>=o.y&&e.y<=o.y+o.height));if(trapped){i={...i,aim:ang(t,trapped),fire:true};t.task='Covering closing gate';}}let gate=s.obs.find(o=>o.type==='gate'&&o.open&&o.openUntil-s.t<1.4&&Math.hypot(t.x-clamp(t.x,o.x,o.x+o.width),t.y-clamp(t.y,o.y,o.y+o.height))<R+.1);if(gate){let candidates=[{x:gate.x-R-.08,y:t.y},{x:gate.x+gate.width+R+.08,y:t.y},{x:t.x,y:gate.y-R-.08},{x:t.x,y:gate.y+gate.height+R+.08}].filter(p=>terrainFree34(s,p.x,p.y)&&!s.obs.some(o=>o.type==='pit'&&!o.dead&&Math.hypot(p.x-clamp(p.x,o.x,o.x+o.width),p.y-clamp(p.y,o.y,o.y+o.height))<R)).sort((a,b)=>dist(t,a)-dist(t,b));if(candidates.length){let a=ang(t,candidates[0]);i={...i,x:Math.cos(a),y:Math.sin(a)};t.task='Clearing gate';}}}if((t.stunUntil||0)>s.t){t.aim=Number.isFinite(i.aim)?i.aim:t.aim;t.stationMoving=false;for(let k of ['repairCommand','towCommand','armorCommand'])if(!t.ai&&Number.isSafeInteger(i[k]))t['last'+k[0].toUpperCase()+k.slice(1)]=i[k];continue;}if(!t.ai&&Number.isSafeInteger(i.armorCommand)&&i.armorCommand!==(t.lastArmorCommand||0)){t.lastArmorCommand=i.armorCommand;stationToggle(s,t)}if(!t.ai&&Number.isSafeInteger(i.towCommand)&&i.towCommand!==(t.lastTowCommand||0)){t.lastTowCommand=i.towCommand;towToggle(s,t)}retractTow(s,t);if(t.state!=='active')continue;t.aim=Number.isFinite(i.aim)?i.aim:t.aim;let command=!t.ai&&Number.isSafeInteger(i.repairCommand)&&i.repairCommand!==(t.lastRepairCommand||0);if(command)t.lastRepairCommand=i.repairCommand;let eligible=a=>a!==t&&a.team===t.team&&(a.state==='burning'||(!t.ai&&a.state==='active'&&a.armor<MAX_PLAYER_ARMOR&&t.armor>0))&&sameFloor(s,t,a)&&(dist(t,a)<=1.06&&lineClear(s,t,a,solid)||a.id===t.towing&&a.towedBy===t.id);let choose=()=>s.tanks.filter(a=>eligible(a)&&(!i.repairTarget||a.id===i.repairTarget)).sort((a,b)=>Number(b.id===t.towing)-Number(a.id===t.towing)||Number(b.state==='burning')-Number(a.state==='burning')||dist(t,a)-dist(t,b))[0];let allowed=t.type!=='homing'&&s.cfg.revive&&(t.type==='player'||s.cfg.enemyRevive),target=allowed?(t.ai?(i.repair?choose():null):command?(t.repairing?null:choose()):Number.isSafeInteger(i.repairCommand)?s.tanks.find(a=>a.id===t.repairing&&eligible(a)):i.repair?choose():null):null;if(!target||t.repairing!==target.id)t.repair=0;t.repairing=target?.id||null;t.stationMoving=Math.hypot(Number(i.x)||0,Number(i.y)||0)>.04;move(s,t,clamp(Number(i.x)||0,-1,1),clamp(Number(i.y)||0,-1,1));if(t.state!=='active')continue;if(target){if(eligible(target)){if(dist(t,target)<=1.06||t.towing===target.id&&dist(t,target)<=1.5)t.repair+=DT;}else{t.repair=0;t.repairing=null}}if(i.fire)fire(s,t,i.mortarTarget);if(i.mine)mine(s,t)}
rampTransitions(s);latchGates(s);if(secureVictory(s))return;for(let b of s.shots){if(b.dead)continue;b.age+=DT;if(b.mortar){let f=Math.min(1,b.age/b.flight);b.x=b.sx+(b.tx-b.sx)*f;b.y=b.sy+(b.ty-b.sy)*f;if(f>=1){resolveShot41(s,b,s.tanks.some(t=>t.state!=='destroyed'&&t.team!==b.team&&dist(b,t)<=MORTAR_BLAST&&lineClear(s,b,t,solid)));b.dead=true;blast(s,b,MORTAR_BLAST,b);if(secureVictory(s))return;}continue}if(b.age>12){resolveShot41(s,b);b.dead=true;continue}let owner=s.tanks.find(t=>t.id===b.owner);if(!owner||dist(b,owner)>.52)b.cleared=true;let remain=DT;for(let iter=0;iter<4&&remain>1e-7&&!b.dead;iter++){let dx=b.dx*remain,dy=b.dy*remain,best={t:1.00001};const test=(v,what,obj)=>{if(v&&v.t<best.t)best={...v,what,obj}};let radius=b.rocket?.075:.065;for(let o of s.obs)if(solid(o))test(rectHit(b.x,b.y,dx,dy,o,radius),o.type==='barrel'?'barrel':'wall',o);for(let [v,d,edge,nx,ny] of [[b.x,dx,radius,1,0],[b.x,dx,s.w-radius,-1,0],[b.y,dy,radius,0,1],[b.y,dy,s.h-radius,0,-1]])if(d*(nx||ny)<0){let t=(edge-v)/d;if(t>=-1e-8&&t<=1)test({t:Math.max(0,t),nx,ny},'wall')};for(let t of s.tanks)if(t.state!=='destroyed'&&(t.id!==b.owner||b.cleared)&&!(!b.banked&&owner?.towing===t.id&&t.towedBy===owner.id&&t.team===owner.team)){let z=circleHit(b.x,b.y,dx,dy,t,R+radius);if(z!==null)test({t:z},'tank',t)}for(let m of s.mines)if(!m.dead){let z=circleHit(b.x,b.y,dx,dy,m,MINE_SIZE+radius);if(z!==null)test({t:z},'mine',m)}for(let other of s.shots)if(other!==b&&!other.dead&&!other.mortar){if(other.owner===b.owner&&b.age<.07&&other.age<.07)continue;let z=circleHit(b.x,b.y,dx,dy,other,radius+.075);if(z!==null)test({t:z},'shot',other)}if(best.t>1){b.x+=dx;b.y+=dy;break}b.x+=dx*best.t;b.y+=dy*best.t;remain*=1-best.t;let closeWall=false;if(best.what==='wall'&&!b.banked){let ox=b.originX??owner?.x??b.x-3,oy=b.originY??owner?.y??b.y;closeWall=closeWall43(Math.hypot(b.x-ox,b.y-oy));}if(best.what==='wall'&&b.bounces>0&&!closeWall){if(!best.nx&&!best.ny){resolveShot41(s,b);b.dead=true;break}b.bounces--;b.banked=true;b.cleared=true;if(best.nx)b.dx*=-1;if(best.ny)b.dy*=-1;b.x+=best.nx*.002;b.y+=best.ny*.002;effect(s,b.x,b.y,.13,'spark')}else{resolveShot41(s,b,best.what==='tank'&&best.obj.team!==b.team);b.dead=true;if(best.what==='tank'){hit(s,best.obj,b);if(secureVictory(s))return;}if(best.what==='mine')boomMine(s,best.obj);if(best.what==='barrel')boomBarrel(s,best.obj,b);if(best.what==='shot'){resolveShot41(s,best.obj);best.obj.dead=true;}effect(s,b.x,b.y,closeWall?.32:.14,closeWall?'hit':'spark')}}}
 if(!s.tanks.some(t=>t.team==='enemy'&&t.state!=='destroyed')&&s.tanks.some(t=>t.team==='enemy'))celebrateMines(s);for(let m of s.mines){if(m.dead)continue;let owner=s.tanks.find(t=>t.id===m.owner);if(!owner||dist(m,owner)>.95)m.clear=true;if(s.t>=m.at+.7&&s.tanks.some(t=>t.state!=='destroyed'&&(m.clear||t.id!==m.owner)&&dist(m,t)<.95))m.end=Math.min(m.end,s.t+.35);if(s.t>=m.end){boomMine(s,m);if(secureVictory(s))return;}}for(let t of s.tanks)if(t.state==='burning'&&s.t>=t.burnEnd){destroy(s,t);}for(let t of s.tanks)if(t.state==='active'&&t.repairing&&t.repair+1e-8>=s.cfg.repair){let a=s.tanks.find(a=>a.id===t.repairing);if(a&&(dist(t,a)<=1.06&&lineClear(s,t,a,solid)||t.towing===a.id&&dist(t,a)<=1.5)){if(a.state==='burning')repairTank(s,a,t);else if(!t.ai&&a.state==='active'&&a.team===t.team&&a.armor<MAX_PLAYER_ARMOR&&t.armor>0){t.armor--;a.armor++;t.stats.donated=(t.stats.donated||0)+1;if((t.id===(s.controller33||'local'))){s.recordEvents??=[];s.recordEvents.push({kind:'donation',type:'Armor donated'})}effect(s,a.x,a.y,.55,'repair')}}t.repairing=null;t.repair=0;t.think=0;t.input={};t.patrol=null;resetNav(t)}
if(secureVictory(s))return;collectArmor(s);s.shots=s.shots.filter(b=>!b.dead);s.mines=s.mines.filter(m=>!m.dead);s.fx=s.fx.filter(f=>f.until>s.t);s.blips=s.blips.filter(b=>b.until>s.t);if(s.cfg.radar&&s.cfg.visibility!=='full'&&s.t+1e-6>=s.nextRadar&&(s.cfg.mode!=='team'||s.t-(s.lastShotHit63||0)+1e-6>=15)){s.radarStart=s.t;s.nextRadar=s.t+s.cfg.radarInterval;s.radarSeen=[]}if(s.t-s.radarStart<1&&s.radarSeen){let sweep=(s.t-s.radarStart)*TAU;for(let t of s.tanks){let a=(Math.atan2(t.y-s.h/2,t.x-(floorOf(s,t)*(s.floorStride||s.w)+(s.floorWidth||s.w)/2))+TAU)%TAU;if(t.state!=='destroyed'&&!s.radarSeen.includes(t.id)&&a<=sweep+DT*TAU){s.radarSeen.push(t.id);s.blips.push({id:t.id,x:t.x,y:t.y,team:t.team,state:t.state,type:t.type,at:s.t,until:s.t+1});s.nextSense=0}}}for(let [id,p] of Object.entries(s.gunContacts||{}))if(p.until<=s.t)delete s.gunContacts[id];if(s.battle62)battleTick62(s);if(!secureVictory(s))s.settle=0;}
function levelTitle(s){let name=s.name||'Arena';return s.tanks.some(t=>t.boss||BOSSES[t.type])?'BOSS: '+name.replace(/^(?:boss:\s*)+/i,'').replace(/^Boss Wave — /i,'Wave '):name}

// === Visibility and public render snapshot ===
// The server passes a new frame for each synchronous broadcast. Visibility
// decisions specific to an observer (smoke, floor, individual sight) stay local.
function visibleRows(s,a,frame){
 if(!a)return [];
 if(!frame||s.cfg.visibility!=='shared'||inSmoke(s,a))return s.tanks.filter(b=>seen(s,a,b));
 const key=JSON.stringify([a.team,floorOf(s,a)]);
 if(!frame.sight.has(key))frame.sight.set(key,s.tanks.filter(b=>seen(s,a,b)));
 return frame.sight.get(key);
}
function view(s,id,observerId,viewFloor,frame){let t=s.tanks.find(t=>t.id===id),a=t?.state==='destroyed'?s.tanks.find(x=>x.id===observerId&&x.team===t.team&&x.state==='active')||s.tanks.find(x=>x.team===t.team&&x.state==='active')||t:t;if(a&&Number.isInteger(viewFloor)&&viewFloor>=0&&viewFloor<s.floorCount&&floorOf(s,a)!==viewFloor){a=s.tanks.find(x=>x.team===t.team&&x.state==='active'&&floorOf(s,x)===viewFloor)||{id:t.id,team:t.team,state:'destroyed',x:viewFloor*s.floorStride+s.floorWidth/2,y:s.h/2,aim:0};}const spectating57=s.cfg.mode==='ffa'&&t?.state==='destroyed';
 if(spectating57)a=s.tanks.find(q=>q.state==='active'&&floorOf(s,q)===floorOf(s,t))||s.tanks.find(q=>q.state!=='destroyed')||t;
 let tanks=(spectating57?s.tanks:visibleRows(s,a,frame)).map(tank=>{
 if(frame?.rows.has(tank))return frame.rows.get(tank);
 const {input,memory,trackedContacts,rememberedRadar,searchedContacts,way,last,think,pathAt,pathGoal,pathStop,patrol,patrolUntil,visited,navSample,blockedFor,scanCells,scanAngle,scanHeading,scanGeometry,scanUntil,motion33,motion38,hazard40,floorVisited,nextFloorSearch,floorGoal,moveIntent,barrelPress34,fireBlocked36,watch35,lastFloor,ai,...b}=tank;
 b.human65=tank.type==='player'&&!tank.ai;b.ammoCap=TYPES[b.type][3];b.ammoUsed=s.shots.filter(p=>!p.dead&&p.owner===b.id).length;
 frame?.rows.set(tank,b);
 return b;
});let visibleIds=new Set(tanks.map(b=>b.id)),gunFlashes=Object.values(s.gunContacts||{}).filter(p=>p.team!==a?.team&&p.until>s.t&&!visibleIds.has(p.id)).map(({x,y,until})=>({x,y,until}));let battleView62;if(s.battle62){const {spawns,distributed,...pub}=s.battle62;battleView62=copy(pub);battleView62.teamColors=Object.fromEntries(['blue','red'].map(side=>[side,s.tanks.find(t=>t.team===side)?.color||(side==='blue'?'#367bbf':'#b94d48')]));battleView62.respawnAt=t?.respawnAt62||0;for(let f of Object.values(battleView62.flags||{}))if(f.carrier&&!visibleIds.has(f.carrier)){delete f.x;delete f.y;}if(battleView62.channel&&!visibleIds.has(battleView62.channel.id))battleView62.channel=null;}let v={battle62:battleView62,rescueAction41:rescueAction41(s,id,visibleIds),gunFlashes,observer:a?.id,w:s.w,h:s.h,name:levelTitle(s),bossLevel:s.tanks.some(t=>t.boss||BOSSES[t.type]),round:s.round,t:s.t,cfg:spectating57?{...s.cfg,visibility:'full',night:false}:s.cfg,obs:s.obs.filter(o=>!o.dead),pickups:s.pickups||[],tanks,shots:s.shots.filter(b=>!b.dead).map(({owner,team,...b})=>owner===id?{...b,ownShot:true}:b),mines:s.mines.filter(m=>!m.dead&&mineVisible63(s,a,m)).map(({owner,...m})=>m),fx:s.fx.filter(f=>f.kind.startsWith('armorBreak')?(!inSmoke(s,f)||f.owner===id)&&!!a&&(f.owner===id||(!inSmoke(s,a)&&(s.cfg.visibility==='full'||(s.cfg.visibility==='shared'?teamSees(s,a.team,f):inCone(s,a,f))||visibleIds.has(f.owner)))):f.kind!=='minePlaced'||f.owner===id),scorch:s.cfg.visibility==='full'?s.scorch:[],blips:s.blips.filter(b=>b.team!==a?.team).map(({x,y,until})=>({x,y,until})),radarStart:s.radarStart,result:s.result,own:t?.id,ownShots:s.shots.filter(b=>b.owner===id).length,ownMines:s.mines.filter(b=>b.owner===id).length,ownState:t?.state,selfEliminations65:t?.stats?.selfEliminations65||0,teamColor65:t?.color,team:t?.team,remaining:s.tanks.filter(b=>b.team!==t?.team&&b.state!=='destroyed').length};if(s.cfg.night&&a){let offset=floorOf(s,a)*(s.floorStride||s.w);v.enemyBeams=s.tanks.filter(b=>b.team!==a.team&&b.state==='active'&&b.type!=='homing'&&!inSmoke(s,b)&&!inSmoke(s,a)&&sameFloor(s,a,b)&&s.tanks.some(t=>t.team===a.team&&t.state==='active'&&sameFloor(s,t,b)&&dist(t,b)<=2*Math.min(s.cfg.range||9,9)&&(s.cfg.visibility==='shared'||t===a))).map(b=>[[b.x-offset,b.y],...visionPolygon(s,b).map(([x,y])=>[x-offset,y])]);}if(s.checkpointFlag41&&a&&sameFloor(s,a,s.checkpointFlag41)){let p=s.tanks.find(t=>t.id==='local');if(p)v.checkpointFlag41={...s.checkpointFlag41,x:s.checkpointFlag41.x-floorOf(s,a)*s.floorStride,color:p.color,secondary:p.secondary,pattern:p.pattern,emblem:p.emblem,emblemColor:p.emblemColor,emblemNumber:p.emblemNumber,emblemRotation40:p.emblemRotation40,emblemScale40:p.emblemScale40};}v.audibleMines=a?s.mines.filter(m=>!m.dead&&sameFloor(s,a,m)&&dist(a,m)<8).map(m=>({id:m.id,at:m.at,end:m.end,distance:dist(a,m)})):[];if(s.floorCount>1){let f=floorOf(s,a||{x:0}),offset=f*s.floorStride,loc=p=>({...p,x:p.x-offset,...(p.sx!=null?{sx:p.sx-offset}:{}),...(p.tx!=null?{tx:p.tx-offset}:{})});v.w=s.floorWidth;v.floor=f;v.floorCount=s.floorCount;for(let key of ['obs','pickups','shots','mines','fx','scorch','blips','gunFlashes'])v[key]=v[key].filter(p=>!p.divider&&sameFloor(s,a,p)).map(loc);v.tanks=v.tanks.filter(b=>sameFloor(s,a,b)).map(loc);v.ghosts=tanks.filter(b=>(spectating57||b.team===a?.team)&&b.state!=='destroyed'&&!sameFloor(s,a,b)).map(b=>({...b,x:b.x-floorOf(s,b)*s.floorStride,floorDiff:floorOf(s,b)-f}));v.ramps=s.ramps.filter(r=>r.from===f).map(loc);}return v}

// === Map validation ===
function validate(map){if(map?.floorCount>1){if(!Number.isInteger(map.floorCount)||map.floorCount>3||!Array.isArray(map.ramps)||map.ramps.some(r=>!Number.isInteger(r.floor)||!Number.isInteger(r.to)||r.floor<0||r.to>=map.floorCount||r.to!==r.floor+1||!Number.isInteger(r.x)||!Number.isInteger(r.y)||r.x<0||r.y<0||r.x>=map.width||r.y>=map.height))return false;let all=[...map.obstacles,...map.enemies,...map.playerSpawnSlots];if(all.some(o=>!Number.isInteger(o.floor||0)||(o.floor||0)<0||(o.floor||0)>=map.floorCount)||!map.playerSpawnSlots.length||map.playerSpawnSlots.length>16||map.enemies.length>24)return false;for(let f=0;f<map.floorCount;f++){let obs=map.obstacles.filter(o=>(o.floor||0)===f),ramps=map.ramps.filter(r=>r.floor===f||r.to===f),sp=map.playerSpawnSlots.filter(p=>(p.floor||0)===f),en=map.enemies.filter(p=>(p.floor||0)===f);if(!ramps.length||f<map.floorCount-1&&!ramps.some(r=>r.floor===f))return false;let pts=[...sp,...en,...ramps];if(!validate({...map,floorCount:1,obstacles:obs,enemies:en,playerSpawnSlots:sp.length?sp:[ramps[0]]}))return false;let hard=(x,y)=>obs.some(o=>['solid_wall','glass_wall','pit'].includes(o.type)&&x>=o.x&&x<o.x+o.width&&y>=o.y&&y<o.y+o.height),q=[pts[0]],seen=new Set([pts[0].x+','+pts[0].y]);for(let i=0;i<q.length;i++)for(let [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){let x=q[i].x+dx,y=q[i].y+dy,k=x+','+y;if(x<0||y<0||x>=map.width||y>=map.height||seen.has(k)||hard(x,y))continue;seen.add(k);q.push({x,y})}if(pts.some(p=>!seen.has(p.x+','+p.y))||ramps.some(p=>obs.some(o=>blocksMove(o)&&p.x>=o.x&&p.x<o.x+o.width&&p.y>=o.y&&p.y<o.y+o.height)))return false;}return true;}if(!map||!Number.isInteger(map.width)||!Number.isInteger(map.height)||map.width<12||map.width>(map.bases&&map.sites&&map.distributed?44:40)||map.height<8||map.height>(map.bases&&map.sites&&map.distributed?26:24)||!Array.isArray(map.obstacles)||!Array.isArray(map.enemies)||!Array.isArray(map.playerSpawnSlots)||map.obstacles.length>300||map.enemies.length>24||!map.playerSpawnSlots.length||map.playerSpawnSlots.length>16)return false;let allowed=['solid_wall','breakable_wall','pit','glass_wall','barrel','smoke','gate','pressure_plate','armor_station'];return map.obstacles.every(o=>allowed.includes(o.type)&&[o.x,o.y,o.width,o.height].every(Number.isInteger)&&o.x>=0&&o.y>=0&&o.width>0&&o.height>0&&o.x+o.width<=map.width&&o.y+o.height<=map.height)&&[...map.enemies,...map.playerSpawnSlots].every(p=>Number.isInteger(p.x)&&Number.isInteger(p.y)&&p.x>=0&&p.y>=0&&p.x<map.width&&p.y<map.height&&!map.obstacles.some(o=>blocksMove(o)&&p.x>=o.x&&p.x<o.x+o.width&&p.y>=o.y&&p.y<o.y+o.height))}
return {BOT_DIFFICULTIES67,botDifficulty67,botOverride67,setBotDifficulty67,battleMap62,prepareOpening60,gallery57,campaignMap,slideCorner,previewShot,playerLimit,issueOrder,route,path,rememberedGoal,observationGoal,canEndDefeat,endDefeat,searchAim,perceive,fire,DT,MAX_PLAYER_ARMOR,TYPES,BOSSES,enemyArmor,isMortar,TOW_RANGE,TOW_SPEED,aimEnd,MINE_RADIUS,MINE_SIZE,MORTAR_RANGE,MORTAR_MIN,MORTAR_FLIGHT,MORTAR_BLAST,defaults,visionPolygon,proximityPolygon,inCone,inSmoke,rosterFor,create,step,view,arena,validate,scaleMap,hit,blast,seen,free,copy};
});
