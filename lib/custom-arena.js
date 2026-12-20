'use strict';
const E=require('./engine');
const {str,clamp}=require('./validate');
module.exports=function customArena(src,cfg){
 const invalid=()=>{throw Error('Invalid custom arena. Check walls, spawns, ramps and enemies in the editor.')};
 if(!src||!Array.isArray(src.obstacles)||!Array.isArray(src.enemies)||!Array.isArray(src.playerSpawnSlots)||
    src.obstacles.length>300||src.enemies.length>24||src.playerSpawnSlots.length>16||
    (src.ramps!=null&&(!Array.isArray(src.ramps)||src.ramps.length>300)))invalid();
 if(src.playerSpawnSlots.length<2)throw Error('Add at least two player spawns to host a custom game.');
 if(cfg.customRule==='campaign'&&!src.enemies.length)throw Error('Add an enemy to host a cooperative arena.');
 const floorCount=src.floorCount??1;
 if(!Number.isInteger(floorCount)||floorCount<1||floorCount>3)invalid();
 function point(p){
  if(!p||!Number.isInteger(p.x)||!Number.isInteger(p.y)||!Number.isInteger(p.floor??0)||(p.floor??0)<0||(p.floor??0)>=floorCount)invalid();
  return {x:p.x,y:p.y,floor:p.floor??0};
 }
 const spawn=p=>({...point(p),headingDegrees:clamp(p.headingDegrees,-360,360,0)});
 const map={name:str(src.name,60,'Custom arena'),width:src.width,height:src.height,night:src.night===true,floorCount,
  playerSpawnSlots:src.playerSpawnSlots.map(spawn),
  enemies:src.enemies.map((e,i)=>{
   if(!e||typeof e.type!=='string'||e.type==='player'||!Object.hasOwn(E.TYPES,e.type))invalid();
   return {...spawn(e),id:'enemy-'+i,type:e.type};
  }),
  obstacles:src.obstacles.map((o,i)=>({...point(o),id:'custom-'+i,type:o.type,width:o.width,height:o.height,
    ...(['pressure_plate','gate'].includes(o.type)?{linkId:str(o.linkId,60,'gate'),openSeconds:clamp(o.openSeconds,1,60,8)}:{})})),
  ramps:(src.ramps||[]).map(r=>({...point(r),to:r.to}))};
 if(!E.validate(map)||new Set(map.playerSpawnSlots.map(s=>[s.x,s.y,s.floor].join(','))).size!==map.playerSpawnSlots.length)invalid();
 if(map.obstacles.reduce((n,o)=>n+o.width*o.height,0)>map.width*map.height*floorCount)invalid();
 cfg.maxPlayers=Math.min(cfg.maxPlayers,map.playerSpawnSlots.length);
 cfg.aiTeammates=Math.min(cfg.aiTeammates,cfg.maxPlayers-1);
 return map;
};
