/* Rendering only: authoritative snapshots always win; never infer damage, map changes or hidden tanks. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TankMotion=factory();})(typeof window!=='undefined'?window:globalThis,function(){
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),mix=(a,b,t)=>a+(b-a)*t;
 const angle=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
 function compatible(a,b){return a&&b&&a.round===b.round&&a.name===b.name&&a.floor===b.floor&&a.observer===b.observer&&b.t>=a.t;}
 function blend(a,b,f){
  if(!compatible(a,b)||f>=1)return b;
  const result={...b,t:mix(a.t,b.t,f)};
  for(const key of ['tanks','shots']){
   const prev=new Map((a[key]||[]).map(x=>[x.id,x]));
   result[key]=(b[key]||[]).map(x=>{
    const p=prev.get(x.id);
    if(!p||p.state!==x.state||p.dead!==x.dead||Math.hypot(p.x-x.x,p.y-x.y)>(key==='tanks'?1.25:4))return x;
    // Don't draw a missile through its bank-shot corner or a tank through a floor teleport.
    if(key==='shots'&&(p.bounces!==x.bounces||p.dx!==x.dx||p.dy!==x.dy))return x;
    const v={...x,x:mix(p.x,x.x,f),y:mix(p.y,x.y,f)};
    for(const k of ['aim','body'])if(Number.isFinite(p[k])&&Number.isFinite(x[k]))v[k]=angle(p[k],x[k],f);
    if(key==='shots'&&Number.isFinite(p.age)&&Number.isFinite(x.age))v.age=mix(p.age,x.age,f);
    return v;
   });
  }
  return result;
 }
 class Buffer{
  reset(){this.history=[];this.to=null;this.at=0;this.presentT=-Infinity;}
  constructor(){this.reset();}
  push(view,now,frozen=false){
   if(!view){this.reset();return;}
   const last=this.to;
   if(frozen||!compatible(last,view)||view.t<=last.t){this.history=[view];this.to=view;this.at=now;this.presentT=view.t;return;}
   this.to=view;this.at=now;this.history.push(view);if(this.history.length>12)this.history.shift();
  }
  read(now){
   if(!this.to)return null;
   const a=this.history;
   if(a.length<2)return this.to;
   const target=Math.max(this.presentT,Math.min(this.to.t,this.to.t+Math.max(0,now-this.at)/1000-.075));this.presentT=target;
   for(let i=1;i<a.length;i++)if(a[i].t>=target){
    const p=a[i-1],q=a[i];return blend(p,q,clamp((target-p.t)/(q.t-p.t),0,1));
   }
   return this.to;
  }
 }
 // Locally integrate the same walking speed/axis order as the game. Do not predict
 // damage, pushes, teleportation, tow/repair or undiscovered opponents.
 function walk(p,i,dt,canMove){
   let x=Number(i.x)||0,y=Number(i.y)||0,mag=Math.max(1,Math.hypot(x,y));x/=mag;y/=mag;
   const q={...p};
   if(Math.hypot(x,y)<=.04)return q;
   q.body=angle(q.body,Math.atan2(y,x),clamp(dt*12.56,0,1));
   for(let remain=dt;remain>1e-6;){const h=Math.min(1/60,remain);remain-=h;
     if(canMove(q.x+x*3*h,q.y))q.x+=x*3*h;
     if(canMove(q.x,q.y+y*3*h))q.y+=y*3*h;
   }
   return q;
 }
 class Predictor{
  constructor(){this.reset();}
  reset(){this.pose=null;this.auth=null;this.key=null;this.at=0;this.history=[];this.error={x:0,y:0};}
  read(auth,view,input,now,rtt,canMove,enabled,seq=0,ack=0){
   if(!auth)return null;
   const key=[view.round,view.name,view.floor,auth.id].join(':');
   const active=enabled&&auth.state==='active'&&!auth.station&&!auth.towing&&!auth.repairing&&!(auth.stunUntil>view.t);
   if(!active||this.key!==key||!this.pose){
    this.reset();this.key=key;this.pose={...auth};this.auth=auth;this.at=now;
    return {...auth,aim:Number.isFinite(input.aim)?input.aim:auth.aim};
   }
   const dt=clamp((now-this.at)/1000,0,.05);this.at=now;
   const previous=this.history.at(-1);
   if(!previous||previous.x!==input.x||previous.y!==input.y||previous.seq!==seq)this.history.push({x:input.x||0,y:input.y||0,at:now,seq});
   while(this.history.length>1&&this.history[1].at<now-350)this.history.shift();
   this.pose=walk(this.pose,input,dt,canMove);
   if(auth!==this.auth){
    // Estimate the time between the authoritative frame and presentation, then replay
    // the recent local inputs. Unacknowledged changes are kept through reconciliation.
    const pending=this.history.find(h=>h.seq>ack);
    const from=clamp(Math.min(now-clamp((rtt||50)/2,0,180),pending?.at??now),now-250,now);
    let target={...auth},t=from,held=this.history.findLast(h=>h.at<=from)||this.history[0]||input;
    for(const h of this.history){if(h.at<=from)continue;target=walk(target,held,(h.at-t)/1000,canMove);held=h;t=h.at;}
    target=walk(target,held,(now-t)/1000,canMove);
    const dx=target.x-this.pose.x,dy=target.y-this.pose.y;
    if(Math.hypot(dx,dy)>1.1){this.pose=target;this.error={x:0,y:0};}
    else this.error={x:dx,y:dy};
    this.auth=auth;
   }
   const k=1-Math.exp(-dt*14),dx=this.error.x*k,dy=this.error.y*k;
   if(canMove(this.pose.x+dx,this.pose.y)){this.pose.x+=dx;this.error.x-=dx;}else this.error.x=0;
   if(canMove(this.pose.x,this.pose.y+dy)){this.pose.y+=dy;this.error.y-=dy;}else this.error.y=0;
   return {...auth,x:this.pose.x,y:this.pose.y,body:this.pose.body,aim:Number.isFinite(input.aim)?input.aim:auth.aim};
  }
 }
 // Predict a small, bounded cosmetic displacement from current controls. Physics/visibility never use it.
 function localTank(own,view,input,seconds,canMove){
  if(!own||own.state!=='active')return own;
  if(own.station||own.towing||own.repairing||own.stunUntil>view.t)return {...own,aim:Number.isFinite(input.aim)?input.aim:own.aim};
  let x=Number(input.x)||0,y=Number(input.y)||0,mag=Math.max(1,Math.hypot(x,y)),d=3*clamp(seconds,0,.12);
  const out={...own,aim:Number.isFinite(input.aim)?input.aim:own.aim};
  if(Math.hypot(x,y)>.04){
   const dx=x*d/mag,dy=y*d/mag;
   if(canMove(own.x+dx,own.y+dy)) {out.x+=dx;out.y+=dy;}
   if(Number.isFinite(own.body))out.body=angle(own.body,Math.atan2(y,x),clamp(seconds*12,0,1));
  }
  return out;
 }
 return {Buffer,Predictor,walk,blend,localTank};
});
