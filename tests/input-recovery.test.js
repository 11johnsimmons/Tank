const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=file=>fs.readFileSync(require.resolve('../public/'+file),'utf8');
test('mobile stick accepts a new finger after reset or missed capture loss',()=>{
 const game=source('js/game.js'),captures=new Set(),moves=[];
 const el={firstElementChild:{style:{}},getBoundingClientRect:()=>({width:100,height:100,left:0,top:0}),hasPointerCapture:id=>captures.has(id),setPointerCapture:id=>captures.add(id),releasePointerCapture:id=>captures.delete(id)};
 const context={$:()=>el,resetSticks:[],moves};
 vm.runInNewContext(game.slice(game.indexOf('function stick('),game.indexOf("stick('moveStick'"))+"stick('test',(...a)=>moves.push(a))",context);
 const down=pointerId=>el.onpointerdown({pointerId,clientX:90,clientY:50,preventDefault(){}});
 down(1);context.resetSticks[0]();assert.equal(moves.at(-1)[2],false);
 down(2);captures.clear();down(3);
 assert.equal(captures.has(3),true);assert.equal(moves.at(-1)[0],1);
});
test('late snapshots cannot rewind a client and a missing delta triggers recovery',()=>{
 const sent=[];let now=0;
 class Socket{static OPEN=1;readyState=1;bufferedAmount=0;send(s){sent.push(JSON.parse(s))}}
 const ctx={window:{},WebSocket:Socket,location:{},performance:{now:()=>now},setTimeout(){},setInterval(){},clearTimeout(){},clearInterval(){},TankWire:require('../lib/wire')};
 vm.runInNewContext(source('connection.js'),ctx);
 const c=new ctx.window.TankConnection(),recv=m=>c.socket.onmessage({data:JSON.stringify(m)});
 c.socket.onopen();recv({type:'state',seq:8,state:{phase:'playing'}});
 recv({type:'state',seq:7,state:{phase:'lobby'}});assert.equal(c.seq,8);
 recv({type:'delta',base:9,seq:10,patch:{}});assert.equal(sent.at(-1).type,'resync');
 recv({type:'state',seq:11,state:{phase:'playing'}});assert.equal(c.seq,11);
 now=400;c.checkLink();assert.equal(sent.filter(m=>m.type==='resync').length,2);
});
