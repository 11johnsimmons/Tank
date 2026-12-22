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
  reset(){this.history=[];this.to=null;this.at=0;this.presentT=-Infinity;this.readAt=null;this.delay=.075;this.stable=0;this.jitter=0;}
  constructor(){this.reset();}
  push(view,now,frozen=false){
   if(!view){this.reset();return;}
   const last=this.to;
   // Chat, role changes and resyncs may deliver a newer snapshot of the same tick.
   // Keep the interpolation clock running and replace only the newest sample.
   if(!frozen&&compatible(last,view)&&view.t===last.t){
    this.to=view;this.history[this.history.length-1]=view;return;
   }
   if(frozen||!compatible(last,view)||view.t<last.t){this.history=[view];this.to=view;this.at=now;this.presentT=view.t;this.readAt=null;this.delay=.075;this.stable=this.jitter=0;return;}
   // Reserve less interpolation time when packets are regularly spaced.
   const gap=now-this.at;
   // A burst is multiple sequential updates delivered in one browser turn.
   // Build a small reserve only after repeated gaps. The local tank and
   // crosshair still use current controls, independent of this clock.
   if(gap>68||gap<32){
    this.stable=0;
    if(gap>85&&gap<500)this.jitter=Math.min(4,this.jitter+1);
    this.delay=this.jitter>=2?Math.min(.15,Math.max(this.delay,gap/1000)):.075;
   }else if(++this.stable>=10){this.delay=.055;this.jitter=0}

   this.to=view;this.at=now;this.history.push(view);if(this.history.length>12)this.history.shift();
  }
  read(now){
   if(!this.to)return null;
   const a=this.history;
   if(a.length<2)return this.to;
   // Move the render clock steadily through uneven packet arrivals.
   const ideal=Math.min(this.to.t,this.to.t+Math.max(0,now-this.at)/1000-this.delay);
   let target=ideal;
   if(this.readAt!=null){
    const dt=Math.max(0,now-this.readAt)/1000,expected=this.presentT+dt;
    if(Math.abs(ideal-expected)<.15){
     const reserve=this.to.t-this.presentT;
     const speed=this.jitter>=2&&reserve<.05?.68:.85;
     target=expected+clamp(ideal-expected,dt*(speed-1),dt*.15);
    }
   }
   this.readAt=now;target=clamp(target,this.presentT,this.to.t);this.presentT=target;
   for(let i=1;i<a.length;i++)if(a[i].t>=target){
    const p=a[i-1],q=a[i],frame=blend(p,q,clamp((target-p.t)/(q.t-p.t),0,1));
    if(q===this.to)return frame;
    // Interpolate positions only. Terrain, fuses, blasts, visibility and
    // removals are always from the newest server frame.
    const out={...this.to,t:frame.t};
    for(const k of ['tanks','shots']){
     const prior=new Map((frame[k]||[]).map(row=>[row.id,row]));
     out[k]=(this.to[k]||[]).map(row=>{
      const old=prior.get(row.id);
      if(!old||old.state!==row.state||old.bounces!==row.bounces||
         Math.hypot(old.x-row.x,old.y-row.y)>(k==='tanks'?1.25:4))return row;
      return {...row,x:old.x,y:old.y,...(k==='shots'?{age:old.age}:{aim:old.aim,body:old.body})};
     });
    }
    return out;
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
   const heading=Math.atan2(y,x)-q.body;
   q.body+=clamp(Math.atan2(Math.sin(heading),Math.cos(heading)),-dt*12.56,dt*12.56);
   for(let remain=dt;remain>1e-6;){const h=Math.min(1/60,remain);remain-=h;
     if(x){if(canMove(q.x+x*3*h,q.y))q.x+=x*3*h;else canMove.slide?.(q,x*3*h,0)}
     if(y){if(canMove(q.x,q.y+y*3*h))q.y+=y*3*h;else canMove.slide?.(q,0,y*3*h)}
   }
   return q;
 }
 class Predictor{
  constructor(){this.reset();}
  reset(){this.pose=null;this.auth=null;this.key=null;this.at=0;this.history=[];this.error={x:0,y:0};}
  read(auth,view,input,now,rtt,canMove,enabled,seq=0,ack=0,receivedAt=now){
   if(!auth)return null;
   const key=[view.round,view.name,view.floor,auth.id].join(':');
   const active=enabled&&auth.state==='active'&&!auth.station&&!auth.towing&&!auth.repairing&&!(auth.stunUntil>view.t);
   if(!active||this.key!==key||!this.pose){
    this.reset();this.key=key;this.pose={...auth};this.auth=auth;this.at=now;this.serverTime=view.t;
    this.history.push({x:active?input.x||0:0,y:active?input.y||0:0,at:now,seq});
    return {...auth,aim:Number.isFinite(input.aim)?input.aim:auth.aim};
   }
   const dt=clamp((now-this.at)/1000,0,.05);this.at=now;
   const previous=this.history[this.history.length-1];
   if(!previous||previous.x!==input.x||previous.y!==input.y||previous.seq!==seq)this.history.push({x:input.x||0,y:input.y||0,at:now,seq});
   while(this.history.length>1&&this.history[1].at<now-350)this.history.shift();
   this.pose=walk(this.pose,input,dt,canMove);
   if(auth!==this.auth||view.t!==this.serverTime){
    this.serverTime=view.t;
    // Estimate the time between the authoritative frame and presentation, then replay
    // the recent local inputs. Unacknowledged changes are kept through reconciliation.
    const pending=this.history.find(h=>h.seq>ack);
    // The tick reflects controls sent one full trip ago, plus any time
    // between packet receipt and drawing. Replaying half that led to pullback.
    const from=clamp(Math.min(receivedAt-clamp(rtt??50,0,200),pending?.at??now),Math.max(now-250,this.history[0].at),now);
    let target={...auth},t=from,held=this.history[0]||input;
    for(let j=this.history.length-1;j>=0;j--)if(this.history[j].at<=from){held=this.history[j];break}
    for(const h of this.history){if(h.at<=from)continue;target=walk(target,held,(h.at-t)/1000,canMove);held=h;t=h.at;}
    target=walk(target,held,(now-t)/1000,canMove);
    const dx=target.x-this.pose.x,dy=target.y-this.pose.y;
    if(Math.hypot(dx,dy)>1.1||(!canMove(this.pose.x,this.pose.y)&&canMove(target.x,target.y))){this.pose=target;this.error={x:0,y:0};}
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
 // No speculative damage, bounced trajectories or changes to ammunition.
 class LocalFire{
  reset(){this.pending=null;this.last=-Infinity;this.key=null}
  constructor(){this.reset()}
  start(view,pose,now,speed,cooldown){
   if(!pose||pose.state!=='active'||pose.stunUntil>view.t||pose.cd>0||
      pose.ammoUsed>=pose.ammoCap||now-this.last<cooldown*1000||this.pending)return;
   this.last=now;this.key=[view.round,view.floor,view.own].join(':');
   this.pending={count:pose.stats.shots,id:-1,x:pose.x,y:pose.y,age:0,
    dx:Math.cos(pose.aim)*speed,dy:Math.sin(pose.aim)*speed};
  }
  draw(view,paint,now,receivedAt,rtt,preview){
   const own=view.tanks.find(t=>t.id===view.own);
   if(!own||own.state!=='active'||this.key!==[view.round,view.floor,view.own].join(':'))this.reset();
   const since=(now-this.last)/1000,latency=clamp((rtt??50)/1000,0,.2);
   if(this.pending&&(own.stats.shots!==this.pending.count||since>latency+.1))this.pending=null;
   const shots=paint.shots.filter(b=>!b.ownShot);
   for(const b of view.shots)if(b.ownShot){
    const dt=clamp((now-receivedAt)/1000+latency*.5,0,.14);
    const buffered=paint.shots.find(a=>a.id===b.id);
    shots.push(b.banked||b.mortar?(buffered?.bounces===b.bounces?buffered:b):preview(view,b,dt));
   }
   if(this.pending)shots.push(preview(view,this.pending,clamp(since,0,.14)));
   return shots;
  }
 }
 // Reduce the number of pixels painted under sustained load. This never
 // changes world coordinates, controls, the simulation, or server visibility.
 class FrameBudget{
  constructor(){this.scale=1.5;this.fps=0;this.seconds=0;this.frames=0;this.fast=0;}
  sample(dt,playing){
   if(!playing){this.seconds=this.frames=this.fast=this.fps=0;return}
   if(!(dt>0))return;
   this.frames++;this.seconds+=dt;
   if(this.seconds<.999)return;
   this.fps=Math.round(this.frames/this.seconds);
   this.seconds=this.frames=0;
   this.fast=this.fps>=57?this.fast+1:0;
   if(this.fps<45)this.scale=Math.max(.75,this.scale-.25);
   else if(this.fast>=8){this.scale=Math.min(1.5,this.scale+.25);this.fast=0}
  }
 }
 return {Buffer,Predictor,LocalFire,walk,blend,localTank,FrameBudget};
});
