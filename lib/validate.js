'use strict';
const crypto=require('node:crypto'),E=require('./engine');
const random=(n=24)=>crypto.randomBytes(n).toString('base64url');
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const clamp=(n,min,max,fallback)=>Number.isFinite(Number(n))?Math.min(max,Math.max(min,Number(n))):fallback;
const str=(x,n,def='')=>typeof x==='string'?x.trim().slice(0,n)||def:def;
const color=(x,d)=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x)?x:d;
const choose=(x,opts,d)=>opts.includes(x)?x:d;
function cleanProfile(p={}){
  return {name:str(p.name,20,'Player'),nick:str(p.nick,24,str(p.name,20,'Player')),color:color(p.color,'#347fc5'),secondary:color(p.secondary,'#242824'),pattern:str(p.pattern,32,'stripe').replace(/[^a-z0-9_-]/gi,''),emblem:str(p.emblem,32,'star').replace(/[^a-z0-9_-]/gi,''),emblemColorMode:choose(p.emblemColorMode,['custom','pattern'],'pattern'),emblemColor:color(p.emblemColor,'#ffffff'),emblemNumber:String(Math.floor(clamp(p.emblemNumber,0,99,0))).padStart(2,'0')};
}
function cleanConfig(c={}){
  const mode=choose(c.mode,['campaign','classic','team','ffa','survival','custom'],'');
  if(!mode)throw Error('Choose a valid game mode.');
  const cfg={...E.defaults,mode,maxPlayers:E.playerLimit(mode),planner36:false,startRound:1};
  if(mode==='campaign'){
    const limit=require('./campaign.json').length;
    if(Number.isSafeInteger(c.startRound)&&c.startRound>=1&&c.startRound<=limit)cfg.startRound=c.startRound;
    cfg.campaignName=str(c.campaignName,48,'Campaign');
  }
  if(mode==='team'){cfg.teamMode=choose(c.teamMode,['tdm','frontlines','ctf','snd','elimination'],'elimination');cfg.battlefield=choose(c.battlefield,['junction','citadel','harbor','random'],'junction');}
  if(mode==='custom')cfg.customRule=choose(c.customRule,['campaign','ffa','team'],'campaign');
  // Map only known bot identifier shapes and valid difficulty values.
  cfg.botDifficulties67={};
  for(const [id,value] of Object.entries(c.botDifficulties67&&typeof c.botDifficulties67==='object'?c.botDifficulties67:{}).slice(0,64))
    if(/^(?:ally-bot-|opponent-bot-|local-bot-|lobby-bot-)\d+$|^practice-bot$/.test(id)&&E.BOT_DIFFICULTIES67.includes(value))cfg.botDifficulties67[id]=value;
  cfg.difficulty=choose(c.difficulty,['easy','normal','hard','expert'],'normal');
  cfg.visibility=mode==='classic'?'full':choose(c.visibility,['full','shared','individual','cone'],'shared');
  for(const [k,a,b] of [['fov',45,180],['range',0,30],['radarDelay',0,180],['radarInterval',5,120],['maxPlayers',2,E.playerLimit(mode)],['rounds',1,15],['aiTeammates',0,7]])cfg[k]=Math.floor(clamp(c[k],a,b,cfg[k]));
  for(const k of ['friendly','revive','enemyRevive','chain','radar'])if(typeof c[k]==='boolean')cfg[k]=c[k];
  return cfg;
}
function cleanInput(m={}){
  const v={x:clamp(m.x,-1,1,0),y:clamp(m.y,-1,1,0),fire:m.fire===true,mine:m.mine===true,help:m.help===true};
  if(Number.isFinite(m.aim))v.aim=Math.atan2(Math.sin(m.aim),Math.cos(m.aim));
  if(Number.isFinite(m.aimX)&&Number.isFinite(m.aimY)&&Number.isInteger(m.aimFloor)&&m.aimFloor>=0&&m.aimFloor<3){v.aimX=clamp(m.aimX,-100,100,0);v.aimY=clamp(m.aimY,-100,100,0);v.aimFloor=m.aimFloor;}
  for(const k of ['repairCommand','towCommand','armorCommand'])if(Number.isSafeInteger(m[k])&&m[k]>=0&&m[k]<1000000)v[k]=m[k];
  v.follow=Math.floor(clamp(m.follow,0,3,0));v.aiStance=choose(m.aiStance,['guard','intermediate','attack'],'intermediate');return v;
}
module.exports={random,str,clamp,cleanProfile,cleanConfig,cleanInput};
