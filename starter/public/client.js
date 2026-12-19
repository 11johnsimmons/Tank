'use strict';
const $=id=>document.getElementById(id);let session=null,seq=0,busy=false;
async function call(body){const res=await fetch('/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await res.json();if(!res.ok)throw new Error(data.error);return data}
async function connect(op){if(busy)return;busy=true;try{const code=$('code').value.trim().toUpperCase(),saved=sessionStorage.getItem('room:'+code),r=await call({op,name:$('name').value,code,...(op==='join'&&saved?{token:saved}:{})});session={code:r.code,token:r.token};sessionStorage.setItem('room:'+r.code,r.token);seq=r.ack||0;$('code').value=r.code;render(r)}catch(e){$('status').textContent=e.message}finally{busy=false}}
function render(r){seq=Math.max(seq,r.ack||0);$('status').textContent='Room '+r.code;$('state').textContent=JSON.stringify({players:r.players.map(p=>({name:p.name,ready:p.ready,online:p.online})),scores:r.game?.scores,winner:r.game?.winner},null,2)}
async function update(action){if(!session||busy)return;busy=true;try{render(await call({...session,op:action?'action':'poll',action,seq:action?++seq:undefined}))}catch(e){$('status').textContent=e.message}finally{busy=false}}
$('create').onclick=()=>connect('create');$('join').onclick=()=>connect('join');for(const a of ['ready','start','score'])$(a).onclick=()=>update(a);setInterval(()=>update(),700);
