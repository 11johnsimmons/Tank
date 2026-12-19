const test=require('node:test'),assert=require('node:assert/strict');
const {service}=require('../lib/rooms'),{createMemoryStore}=require('../lib/store');
test('private lobby with two players and authorized, deduplicated gameplay',async()=>{
 let now=1000;const store=createMemoryStore(),a=service(store,{clock:()=>now}),b=service(store,{clock:()=>now});
 const h=await a.handle({op:'create',name:'Host'},'1'),g=await b.handle({op:'join',code:h.code,name:'Guest'},'2');
 const act=(s,p,action,seq)=>{now+=100;return s.handle({op:'action',code:h.code,token:p.token,action,seq})};
 await assert.rejects(act(b,g,'start',1),/Host only/);
 await act(a,h,'ready',1);await act(b,g,'ready',1);await act(a,h,'start',2);
 await act(b,g,'score',2);const r=await act(b,g,'score',2);assert.equal(r.game.scores[g.id],1);
 assert.ok(!JSON.stringify(r).includes(h.token));assert.equal((await b.handle({op:'join',code:h.code,token:g.token},'2')).id,g.id);
});
