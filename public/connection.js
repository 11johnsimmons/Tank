/* Persistent full-duplex connection. No request-per-input or client-driven physics. */
window.TankConnection=class {
 constructor(){this.readyState=0;this.closed=false;this.edgeTriggers=true;this.realtime=true;this.errors=0;this.latency=null;this.actionId=0;this.inputSeq=0;this.actions=[];this.lastInput=null;this.lastInputAt=0;this.retry=0;this.seq=0;
  this.resume=()=>{
   if(this.closed||!this.join||globalThis.document?.hidden)return;
   if(this.readyState===1&&this.socket.readyState===WebSocket.OPEN&&performance.now()-this.lastPacketAt<2500){
    this.resync();this.ping();return;
   }
   if(this.socket.readyState===WebSocket.CONNECTING)return;
   clearTimeout(this.reconnectTimer);clearTimeout(this.timeout);clearInterval(this.timer);
   const old=this.socket;this.socket=null;old.close();
   this.retry=0;this.onreconnecting?.();this.open();
  };
  this.lifecycle=on=>{
   const method=on?'addEventListener':'removeEventListener';
   globalThis.document?.[method]?.('visibilitychange',this.resume);
   for(const event of ['pageshow','online','focus'])window[method]?.(event,this.resume);
  };
  this.lifecycle(true);this.open()}
 open(){
  if(this.closed)return;
  const ws=new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/api/ws');
  this.socket=ws;this.readyState=0;
  this.timeout=setTimeout(()=>ws.close(),8000);
  ws.onopen=()=>{
   clearTimeout(this.timeout);if(this.closed||this.socket!==ws)return;
   this.readyState=1;this.seq=0;this.state=null;this.actionId=0;this.inputSeq=0;this.actions=[];this.lastInput=null;
   this.lastStateAt=this.lastPacketAt=performance.now();this.resyncAt=null;this.stalled=false;
   if(this.join)this.raw(this.join);else this.onopen?.();
   this.ping();clearInterval(this.timer);this.timer=setInterval(()=>this.checkLink(),250);this.lastPing=performance.now();
  };
  ws.onmessage=e=>{
   if(this.closed||this.socket!==ws)return;let m;try{m=JSON.parse(e.data)}catch{return}
   this.lastPacketAt=performance.now();
   if(m.type==='pong47'){const sample=performance.now()-m.at;if(sample>=0&&sample<10000)this.latency=this.latency==null?sample:this.latency*.75+sample*.25;return}
   if(m.type==='heartbeat47')return;
   if(m.type==='ack'){this.actions=this.actions.filter(a=>a.id>m.id);this.flushActions();return}
   if(m.type==='welcome'){const rejoining=!!this.join?.token;this.join={type:'join',wire:48,code:m.code,token:m.token,profile:this.profile};this.retry=0;this.errors=0;if(rejoining)this.onreconnected?.();}
   if((m.type==='state'||m.type==='delta')&&Number.isSafeInteger(m.seq)&&m.seq<=this.seq)return;
   if(m.type==='state'){this.seq=m.seq;this.state=m.state;}
   if(m.type==='delta'){
    if(!this.state||m.base!==this.seq){this.resync();return;}
    try{this.state=TankWire.apply(this.state,m.patch)}catch{this.resync();return}
    this.seq=m.seq;m={type:'state',state:this.state};
   }
   if(m.type==='state'){this.lastStateAt=this.lastPacketAt;this.stalled=false;}
   this.onmessage?.({packet:m,get data(){return JSON.stringify(m)}});
  };
  ws.onerror=()=>{};
  ws.onclose=()=>{
   if(this.closed||this.socket!==ws)return;clearTimeout(this.timeout);clearInterval(this.timer);this.readyState=0;this.errors++;
   if(this.join&&this.retry<12){this.onreconnecting?.();this.reconnectTimer=setTimeout(()=>this.open(),Math.min(3000,350*2**Math.min(3,this.retry++)));}
   else{this.lifecycle(false);this.readyState=3;this.onerror?.();this.onclose?.();}
  };
 }
 raw(packet){if(this.socket?.readyState===WebSocket.OPEN&&this.socket.bufferedAmount<128*1024){this.socket.send(JSON.stringify(packet));return true}return false;}
 resync(){
  const now=performance.now();
  if(this.resyncAt==null||now-this.resyncAt>=350){
   if(this.raw({type:'resync'}))this.resyncAt=now;
  }
 }
 checkLink(){
  if(this.closed||this.readyState!==1)return;
  const now=performance.now(),age=now-this.lastStateAt;
  // Pongs alone do not mean that the simulation stream is healthy.
  const playing=this.state?.phase==='playing'&&!this.state.onlinePaused;
  this.stalled=playing&&age>450;
  if(playing&&age>200)this.resync();
  if(now-this.lastPacketAt>5500||(playing&&age>2800)){this.socket.close();return}
  if(now-this.lastPing>=1000){this.lastPing=now;this.ping()}
  this.flushActions();
 }
 ping(){this.raw({type:'ping47',at:performance.now()})}
 send(raw){
  if(this.closed)return;const m=JSON.parse(raw);
  if(m.type==='create'||m.type==='join'){this.profile=m.profile;this.raw({...m,wire:48});return}
  if(m.type==='input'){
   const now=performance.now(),encoded=JSON.stringify(m.input);
   // Do not queue stale samples. A stationary pointer/input only needs a keepalive.
   if(encoded===this.lastInput&&now-this.lastInputAt<120)return;
   const seq=this.inputSeq+1;
   if(this.socket?.bufferedAmount>4096)return;
   if(this.raw({type:'input',seq,input:m.input})){this.inputSeq=seq;this.lastInput=encoded;this.lastInputAt=now;}return;
  }
  if(this.actions.length>=32)return;
  this.actions.push({type:'action',id:++this.actionId,message:m});this.flushActions();
 }
 flushActions(){
  // Ordered delivery with cumulative acknowledgments. Don't wait a round trip
  // between a quick shot, bomb and pause. Retry gaps without double-firing.
  const now=performance.now();
  for(const a of this.actions.slice(0,8)){
   if(a.sent!=null&&now-a.sent<400)continue;
   if(!this.raw({type:a.type,id:a.id,message:a.message}))break;
   a.sent=now;
  }
 }
 close(){this.lifecycle(false);this.closed=true;this.readyState=3;clearTimeout(this.timeout);clearTimeout(this.reconnectTimer);clearInterval(this.timer);this.raw({type:'leave'});this.socket?.close();}
};
