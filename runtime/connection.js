/* HTTP input + server-sent event transport; preserves the existing lobby protocol. */
window.TankConnection = class TankConnection {
  constructor() {
    this.readyState=0; this.closed=false; this.queue=[]; this.pending=null;
    queueMicrotask(()=>{if(!this.closed){this.readyState=1;this.onopen?.()}});
  }
  async send(raw) {
    if(this.closed)return;
    const m=JSON.parse(raw);
    if(m.type==='create'||m.type==='join'){
      try{
        const r=await fetch('/api/connect',{method:'POST',headers:{'Content-Type':'application/json'},body:raw});
        const result=await r.json();
        if(this.closed){if(result.connection)fetch('/api/disconnect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connection:result.connection}),keepalive:true}).catch(()=>{});return}
        if(!r.ok){this.onmessage?.({data:JSON.stringify({type:'error',message:result.error})});return}
        this.connection=result.connection;
        this.stream=new EventSource('/api/events?connection='+encodeURIComponent(this.connection));
        this.stream.onmessage=e=>{if(!this.closed)this.onmessage?.(e)};
        this.stream.onerror=()=>{if(this.closed)return;this.onmessage?.({data:JSON.stringify({type:'error',message:'Connection interrupted. Trying to reconnect…'})});if(this.stream.readyState===2){this.readyState=3;this.onclose?.()}};
      }catch(e){this.onerror?.()}
      return;
    }
    if(!this.connection)return;
    if(m.type==='input')this.pending=m;else this.queue.push(m);
    this.flush();
  }
  async flush() {
    if(this.sending||this.closed)return;
    this.sending=true;
    try{
      while(!this.closed&&(this.queue.length||this.pending)){
        const m=this.queue.length?this.queue.shift():this.pending;
        if(m===this.pending)this.pending=null;
        const r=await fetch('/api/message',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connection:this.connection,message:m})});
        if(!r.ok){const e=await r.json();this.onmessage?.({data:JSON.stringify({type:'error',message:e.error})});if(r.status===401){this.stream?.close();this.readyState=3;this.onclose?.();break}}
      }
    }catch(e){if(!this.closed)this.onerror?.()}
    finally{this.sending=false}
  }
  close(){
    this.closed=true;this.readyState=3;this.stream?.close();this.queue=[];this.pending=null;
    if(this.connection)fetch('/api/disconnect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({connection:this.connection}),keepalive:true}).catch(()=>{});
  }
};
