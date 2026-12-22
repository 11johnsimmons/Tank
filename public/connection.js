/* Persistent full-duplex connection. No request-per-input or client-driven physics. */
window.TankConnection=class {
 constructor(){this.diagnostics={started:performance.now(),received:0,resyncs:0,reconnections:0};this.readyState=0;this.closed=false;this.edgeTriggers=true;this.realtime=true;this.errors=0;this.latency=null;this.actionId=0;this.inputSeq=0;this.actions=[];this.lastInput=null;this.lastInputAt=0;this.retry=0;this.seq=0;
  this.resume=()=>{
   if(this.closed||!this.join||globalThis.document?.hidden)return;
   if(this.readyState===1&&this.socket?.readyState===WebSocket.OPEN&&performance.now()-this.lastPacketAt<2500){
    this.resync();this.ping();return;
   }
   if(this.socket?.readyState===WebSocket.CONNECTING)return;
   clearTimeout(this.reconnectTimer);clearTimeout(this.timeout);clearInterval(this.timer);
   const old=this.socket;this.socket=null;old?.close();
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
  const ws=new WebSocket(window.TANK_WS_URL||((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/api/ws'));
  this.socket=ws;this.readyState=0;
  this.timeout=setTimeout(()=>{
   if(this.closed||this.socket!==ws||this.readyState===1)return;
   ws.close();
   if(this.socket===ws)ws.onclose();
  },window.TANK_WS_URL&&!this.join?90000:8000);
  ws.onopen=()=>{
   if(this.closed||this.socket!==ws)return;clearTimeout(this.timeout);
   this.readyState=1;this.seq=0;this.state=null;this.actionId=0;this.inputSeq=0;this.actions=[];this.lastInput=null;
   this.prevLiveAt=null;this.lastCheck=performance.now();this.probeUntil=0;this.simKey=null;this.simAt=performance.now();this.joinPending=!!this.join;this.bufferSince=null;this.awaitingBoard=!!this.stateBeforeDisconnect;this.lastAck=0;this.ackAt=this.lastStateAt=this.lastPacketAt=performance.now();this.resyncAt=null;this.stalled=false;
   if(this.join)this.raw(this.join);else this.onopen?.();
   this.ping();clearInterval(this.timer);this.timer=setInterval(()=>this.checkLink(),250);this.lastPing=performance.now();
  };
  ws.onmessage=e=>{
   if(this.closed||this.socket!==ws)return;let m;try{m=JSON.parse(e.data)}catch{return}
   this.lastPacketAt=performance.now();
   this.diagnostics.received+=e.data.length;
   if(m.type==='pong47'){const sample=performance.now()-m.at;if(sample>=0&&sample<10000)this.latency=this.latency==null?sample:this.latency*.75+sample*.25;return}
   if(m.type==='heartbeat47')return;
   if(m.type==='ack'){this.actions=this.actions.filter(a=>a.id>m.id);this.flushActions();return}
   if(m.type==='welcome'){this.joinPending=false;if(m.inMatch)this.awaitingBoard=true;if(this.requestedSeat)this.awaitingBoard=true;if(m.inMatch===false)this.awaitingBoard=this.stateBeforeDisconnect=false;const rejoining=!!this.join?.token;this.join={type:'join',wire:48,code:m.code,token:m.token,profile:this.profile,resumeOnly:true};this.retry=0;this.errors=0;if(rejoining){this.diagnostics.reconnections++;this.onreconnected?.()}}
   if((m.type==='state'||m.type==='delta')&&Number.isSafeInteger(m.seq)&&m.seq<=this.seq)return;
   if(m.type==='state'){this.awaitingBoard=false;this.stateBeforeDisconnect=true;this.seq=m.seq;this.state=m.state;}
   if(m.type==='delta'){
    if(!this.state||m.base!==this.seq){this.resync();return;}
    try{this.state=TankWire.apply(this.state,m.patch)}catch{this.resync();return}
    this.seq=m.seq;m={type:'state',state:this.state};
   }
   if(m.type==='state'){
    if(m.state.ackInput!==this.lastAck||m.state.onlinePaused||m.state.phase!=='playing'){
     this.lastAck=m.state.ackInput;this.ackAt=this.lastPacketAt;
    }
    const s=m.state;
    if(s.phase==='playing'&&!s.onlinePaused&&!(s.countdown>0)){
     if(this.prevLiveAt!=null)this.diagnostics.maxGap=Math.max(this.diagnostics.maxGap||0,this.lastPacketAt-this.prevLiveAt);
     this.prevLiveAt=this.lastPacketAt;
    }else this.prevLiveAt=null;
    // Network traffic can continue while a relay repeats a stale simulation.
    const key=s.phase==='playing'&&!s.onlinePaused&&Number.isFinite(s.view?.t)
      ?[s.round,s.view.t,s.countdown].join(':'):null;
    if(key===null||key!==this.simKey){this.simKey=key;this.simAt=this.lastPacketAt;this.stalled=false}
    this.lastStateAt=this.lastPacketAt;}
   this.onmessage?.({packet:m,get data(){return JSON.stringify(m)}});
  };
  ws.onerror=()=>{};
  ws.onclose=event=>{
   if(this.closed||this.socket!==ws)return;clearTimeout(this.timeout);clearInterval(this.timer);this.readyState=0;this.errors++;
   this.socket=null;
   if(event)this.diagnostics.lastDrop="socket "+event.code;
   if(event?.code===4001){this.lifecycle(false);this.readyState=3;this.onclose?.('This tank is now active in another tab.');return}
   if(this.join&&this.retry<12){this.onreconnecting?.();this.reconnectTimer=setTimeout(()=>this.open(),Math.min(3000,this.retry++===0?50:350*2**Math.min(3,this.retry-1)));}
   else{this.lifecycle(false);this.readyState=3;this.onerror?.();this.onclose?.();}
  };
 }
 raw(packet){if(this.socket?.readyState===WebSocket.OPEN&&this.socket.bufferedAmount<128*1024){this.socket.send(JSON.stringify(packet));return true}return false;}
 resync(){
  const now=performance.now();
  if(this.resyncAt==null||now-this.resyncAt>=350){
   if(this.raw({type:'resync'})){this.resyncAt=now;this.diagnostics.resyncs++}
  }
 }
 checkLink(){
  if(this.closed||this.readyState!==1)return;
  const now=performance.now(),age=now-this.lastStateAt;
  const checkGap=now-this.lastCheck;this.lastCheck=now;
  // Pongs alone do not mean that the simulation stream is healthy.
  const playing=this.state?.phase==='playing'&&!this.state.onlinePaused;
  // A lost resume response or a missing round transition can leave pongs
  // arriving without any usable board. Request a full baseline in that case.
  if((this.awaitingBoard&&age>600)||(this.state&&!playing&&age>6000))this.resync();
  // A healthy downlink can hide a stalled input path for one player.
  const waiting=playing&&Number.isInteger(this.lastAck)&&this.inputSeq>this.lastAck;
  if(!waiting)this.ackAt=now;
  // A full outbound buffer can reject all samples before a sequence is assigned.
  if(playing&&this.socket.bufferedAmount>4096)this.bufferSince??=now;
  else this.bufferSince=null;
  const inputAge=Math.max(now-this.ackAt,this.bufferSince===null?0:now-this.bufferSince);
  const simAge=playing&&this.simKey!==null?now-this.simAt:0;
  this.stalled=playing&&(age>350||inputAge>850||simAge>600);
  // A delayed browser timer may run before queued socket callbacks.
  // Probe once before replacing a live socket. Never extend an open probe.
  if(playing&&this.stalled&&checkGap>700&&!this.probeUntil&&age<3000){
   this.probeUntil=now+500;this.diagnostics.delayedChecks=(this.diagnostics.delayedChecks||0)+1;
   this.resync();this.ping();return;
  }
  if(!this.stalled)this.probeUntil=0;
  if(now<this.probeUntil)return;
  if(this.stalled||(playing&&age>200))this.resync();
  if(now-this.lastPacketAt>4500||(this.joinPending&&age>4000)||(this.awaitingBoard&&age>2500)||(this.state&&!playing&&age>10500)||(playing&&(age>2100||inputAge>1800||simAge>1800))){
   this.diagnostics.lastDrop=now-this.lastPacketAt>4500?'no traffic':this.joinPending?'join timeout':this.awaitingBoard?'missing board':age>2100?'missing updates':this.bufferSince!==null?'send backlog':inputAge>1800?'input timeout':'clock stopped';
   const old=this.socket;
   old?.close();
   // Mobile networks can leave the socket closing indefinitely.
   if(this.socket===old&&this.readyState===1)old.onclose();
   return;
  }
  if(now-this.lastPing>=1000){this.lastPing=now;this.ping()}
  this.flushActions();
 }
 ping(){this.raw({type:'ping47',at:performance.now()})}
 send(raw){
  if(this.closed)return;const m=JSON.parse(raw);
  if(m.type==='create'||m.type==='join'){this.requestedSeat=!!m.resumeOnly;this.profile=m.profile;this.raw({...m,wire:48});return}
  if(m.type==='input'){
   const now=performance.now(),encoded=JSON.stringify(m.input);
   // Do not queue stale samples. A stationary pointer/input only needs a keepalive.
   if(encoded===this.lastInput&&now-this.lastInputAt<120)return;
   // Never fill the outgoing queue with obsolete joystick samples.
   if(this.socket?.bufferedAmount>4096)return;
   const seq=this.inputSeq+1;
   if(this.raw({type:'input',seq,input:m.input})){if(this.inputSeq===this.lastAck)this.ackAt=now;
    this.inputSeq=seq;this.lastInput=encoded;this.lastInputAt=now;}return;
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
