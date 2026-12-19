/* Browser-only transport for Vercel. The backend owns game state; one poll is in flight per client. */
window.TankConnection=class {
 constructor(){this.readyState=0;this.edgeTriggers=true;this.closed=false;this.pending=null;this.actions=[];this.sequence=0;this.cursor=0;this.phase='lobby';this.errors=0;this.latency=null;this.retryDelay=0;queueMicrotask(()=>{if(!this.closed){this.readyState=1;this.onopen?.()}})}
 emit(packet){if(!this.closed)this.onmessage?.({data:JSON.stringify(packet)})}
 async request(body){const response=await fetch('/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});let data;try{data=await response.json()}catch{data={error:'The multiplayer endpoint did not respond. Check the Vercel deployment.'}}if(!response.ok)throw Object.assign(Error(data.error||'Multiplayer request failed.'),{status:response.status});return data}
 async send(raw){
  if(this.closed)return;
  const m=JSON.parse(raw);
  if(m.type==='create'||m.type==='join'){
    try{
      const result=await this.request({op:'connect',...m});if(this.closed){fetch('/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'disconnect',connection:result.connection}),keepalive:true}).catch(()=>{});return}
      this.connection=result.connection;this.accept(result);this.poll();
    }catch(e){this.emit({type:'error',message:e.message});}
    return;
  }
  if(!this.connection)return;
  if(m.type==='input'){this.pending=m.input;this.pendingAt=performance.now();}else if(this.actions.length<32)this.actions.push({id:++this.sequence,message:m});
  if(!this.inFlight&&m.type!=='input'){clearTimeout(this.timer);this.timer=setTimeout(()=>this.poll(),Math.max(0,85-(performance.now()-(this.lastPollStart||0))))}
 }
 accept(result){this.phase=result.phase||this.phase;this.cursor=result.cursor??this.cursor;if(Number.isSafeInteger(result.ack))this.actions=this.actions.filter(a=>a.id>result.ack);for(const m of result.packets||[])this.emit(m)}
 async poll(){
  if(this.closed||!this.connection||this.inFlight)return;
  this.inFlight=true;let start=performance.now();this.lastPollStart=start;
  try{
   const result=await this.request({op:'poll',connection:this.connection,cursor:this.cursor,input:performance.now()-(this.pendingAt||0)<350?this.pending:{},actions:this.actions.slice(0,8)});
   if(!this.closed){this.latency=this.latency==null?performance.now()-start:this.latency*.8+(performance.now()-start)*.2;this.accept(result);this.errors=0;this.retryDelay=0}
  }catch(e){
   if(!this.closed){
    this.errors++;this.retryDelay=e.status===409||e.status===429?100+Math.random()*100:Math.min(3000,300*this.errors);if(e.status===401||e.status===404){this.readyState=3;this.emit({type:'error',message:e.message});this.onclose?.();return}
    if(e.status!==409&&e.status!==429&&(this.errors===1||this.errors%5===0))this.emit({type:'error',message:e.message+' Reconnecting…'});
   }
  }finally{
   this.inFlight=false;if(!this.closed&&this.readyState!==3){const interval=this.errors?this.retryDelay:this.actions.length?85:this.phase==='playing'?180:this.phase==='paused'?300:this.phase==='intermission'?350:950;this.timer=setTimeout(()=>this.poll(),Math.max(30,interval-(performance.now()-start)))}
  }
 }
 close(){this.closed=true;this.readyState=3;clearTimeout(this.timer);if(this.connection)fetch('/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'disconnect',connection:this.connection}),keepalive:true}).catch(()=>{})}
};
