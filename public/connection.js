/* Persistent full-duplex connection. No request-per-input or client-driven physics. */
window.TankConnection=class {
 constructor(){this.readyState=0;this.closed=false;this.edgeTriggers=true;this.realtime=true;this.errors=0;this.latency=null;this.actionId=0;this.inputSeq=0;this.actions=[];this.lastInput=null;this.lastInputAt=0;this.retry=0;this.seq=0;this.open()}
 open(){
  if(this.closed)return;
  const ws=new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/api/ws');
  this.socket=ws;this.readyState=0;
  this.timeout=setTimeout(()=>ws.close(),8000);
  ws.onopen=()=>{
   clearTimeout(this.timeout);if(this.closed||this.socket!==ws)return;
   this.readyState=1;this.seq=0;this.state=null;this.actionId=0;this.inputSeq=0;this.actions=[];this.lastInput=null;
   if(this.join)this.raw(this.join);else this.onopen?.();
   this.ping();clearInterval(this.timer);this.timer=setInterval(()=>{this.ping();this.flushActions()},1000);
  };
  ws.onmessage=e=>{
   if(this.closed||this.socket!==ws)return;let m;try{m=JSON.parse(e.data)}catch{return}
   if(m.type==='pong47'){const sample=performance.now()-m.at;if(sample>=0&&sample<10000)this.latency=this.latency==null?sample:this.latency*.75+sample*.25;return}
   if(m.type==='heartbeat47')return;
   if(m.type==='ack'){this.actions=this.actions.filter(a=>a.id>m.id);this.flushActions();return}
   if(m.type==='welcome'){const rejoining=!!this.join?.token;this.join={type:'join',code:m.code,token:m.token,profile:this.profile};this.retry=0;this.errors=0;if(rejoining)this.onreconnected?.();}
   if(m.type==='state'){this.seq=m.seq;this.state=m.state;}
   if(m.type==='delta'){
    if(!this.state||m.base!==this.seq){if(!this.resyncAt||performance.now()-this.resyncAt>250){this.resyncAt=performance.now();this.raw({type:'resync'})}return;}
    const {viewDelta,...fields}=m.patch;
    this.state={...this.state,...fields};if(viewDelta)this.state.view={...this.state.view,...viewDelta};
    this.seq=m.seq;m={type:'state',state:this.state};
   }
   this.onmessage?.({data:JSON.stringify(m)});
  };
  ws.onerror=()=>{};
  ws.onclose=()=>{
   if(this.closed||this.socket!==ws)return;clearTimeout(this.timeout);clearInterval(this.timer);this.readyState=0;this.errors++;
   if(this.join&&this.retry<12){this.onreconnecting?.();this.reconnectTimer=setTimeout(()=>this.open(),Math.min(3000,350*2**Math.min(3,this.retry++)));}
   else{this.readyState=3;this.onerror?.();this.onclose?.();}
  };
 }
 raw(packet){if(this.socket?.readyState===WebSocket.OPEN&&this.socket.bufferedAmount<128*1024){this.socket.send(JSON.stringify(packet));return true}return false;}
 ping(){this.raw({type:'ping47',at:performance.now()})}
 send(raw){
  if(this.closed)return;const m=JSON.parse(raw);
  if(m.type==='create'||m.type==='join'){this.profile=m.profile;this.raw(m);return}
  if(m.type==='input'){
   const now=performance.now(),encoded=JSON.stringify(m.input);
   // Do not queue stale samples. A stationary pointer/input only needs a keepalive.
   if(encoded===this.lastInput&&now-this.lastInputAt<120)return;
   const seq=this.inputSeq+1;
   if(this.raw({type:'input',seq,input:m.input})){this.inputSeq=seq;this.lastInput=encoded;this.lastInputAt=now;}return;
  }
  if(this.actions.length>=32)return;
  this.actions.push({type:'action',id:++this.actionId,message:m});this.flushActions();
 }
 flushActions(){const a=this.actions[0];if(!a)return;if(a.sent&&performance.now()-a.sent<400)return;if(this.raw({type:a.type,id:a.id,message:a.message}))a.sent=performance.now();}
 close(){this.closed=true;this.readyState=3;clearTimeout(this.timeout);clearTimeout(this.reconnectTimer);clearInterval(this.timer);this.raw({type:'leave'});this.socket?.close();}
};
