/* Rendering only: authoritative snapshots always win; never infer damage, map changes or hidden tanks. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.TankMotion=factory();})(typeof window!=='undefined'?window:globalThis,function(){
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n)),mix=(a,b,t)=>a+(b-a)*t;
 const angle=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
 function compatible(a,b){return a&&b&&a.round===b.round&&a.name===b.name&&a.floor===b.floor&&a.observer===b.observer&&b.t>=a.t;}
 function blend(a,b,f){
  if(!compatible(a,b)||f>=1)return b;
  const result={...b};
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
  reset(){this.from=this.to=null;this.at=0;this.duration=0;}
  constructor(){this.reset();}
  push(view,now,frozen=false){
   if(!view){this.reset();return;}
   const last=this.to;
   if(frozen||!compatible(last,view)||view.t<=last.t){this.from=this.to=view;this.at=now;this.duration=0;return;}
   this.from=this.read(now)||last;this.to=view;
   this.duration=clamp((view.t-last.t)*1000,60,180);this.at=now;
  }
  read(now){if(!this.to)return null;return this.duration?blend(this.from,this.to,clamp((now-this.at)/this.duration,0,1)):this.to;}
 }
 return {Buffer,blend};
});
