'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/js/game.js'),'utf8'),html=fs.readFileSync(require.resolve('../public/index.html'),'utf8');
const luminance=c=>{const a=c.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return a[0]*.2126+a[1]*.7152+a[2]*.0722;};
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
test('custom team palettes always choose at least 4.5:1 text contrast',()=>{
 const palette=vm.runInNewContext(source.slice(source.indexOf('function palette69'),source.indexOf('function missionObjectives69'))+'palette69',{});
 for(let r=0;r<256;r+=17)for(let g=0;g<256;g+=17)for(let b=0;b<256;b+=17){
  const color='#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
  const {bg,fg}=palette({color,secondary:'#dddddd'});assert.ok(contrast(bg,fg)>=4.5,color+' '+fg);
 }
 for(const color of ['#000000','#ffffff','#777777','#347fc5','#a84242'])for(const secondary of ['#000000','#ffffff','#ffdd00']){
  const {bg,fg}=palette({color,secondary});assert.ok(contrast(bg,fg)>=4.5);
 }
});
test('opening and intermission panels set local ink and colored headers preserve their contrast',()=>{
 for(const color of ['#f7f3e7','#eee9d8','#eee5cc','#f4f0e3'])assert.ok(contrast(color,'#29322c')>=4.5);
 assert.ok(contrast('#253129','#fff7e4')>=4.5);
 for(const x of ['#openingContent69','#matchScreen69','.teamPanel69','.statsScroll69','.mvp69','.nextBrief69'])assert.ok(html.includes(x));
 assert.match(html,/#openingContent69,#matchScreen69\{color:#29322c\}/);
 assert.match(html,/#matchScreen69 \.resultHead69\{color:var\(--ink69,#fff\)\}/);
 assert.match(html,/#matchScreen69 \.resultHead69 small\{color:inherit\}/);
 assert.ok(contrast('#eee9d8','#4b534b')>=4.5);
});
test('opening screen does not cover local pause or online pause menu',()=>{
 const nodes={};const $=id=>nodes[id]??={hidden:false,dataset:{},innerHTML:'',classList:{toggle(){}},querySelector:()=>null};
 const ctx={$,me:'left',online:false,local:null,paused:false,esc:s=>String(s),playerButton54:p=>p.name,readiness54:()=>'',window:{}};
 const render=vm.runInNewContext(source.slice(source.indexOf('function palette69'),source.indexOf('function syncUI'))+'matchScreen69',ctx);
 const r={phase:'playing',countdown:3,briefing69:{mode:'campaign',sourceMode:'campaign',round:1,name:'First Shot'},players:[{id:'left',name:'Player'}]};
 render(r);assert.equal($('opening69').hidden,false);
 ctx.paused=true;render(r);assert.equal($('opening69').hidden,true);
 ctx.paused=false;render({...r,onlinePaused:true});assert.equal($('opening69').hidden,true);
 render(r);assert.equal($('opening69').hidden,false);
});
