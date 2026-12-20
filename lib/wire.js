// State patches apply only to a single recipient's already visibility-filtered view.
// Every row refers to the last delivered frame, never to a global entity table.
(function(root,factory){
 if(typeof module==='object')module.exports=factory();else root.TankWire=factory();
})(this,function(){
 'use strict';
 const lists=['tanks','shots','mines','fx','ghosts'];
 const fields=['x','y','body','aim','age','cd','mcd','dx','dy','reveal','repair','ammoUsed','stationWait'];
 const fieldCodes=new Map(fields.map((k,i)=>[k,i]));
 const equal=(a,b)=>a===b||(a!==null&&b!==null&&typeof a==='object'&&typeof b==='object'&&JSON.stringify(a)===JSON.stringify(b));
 function snapshot(state,terrain){
  // Capture all mutable fields, including stats and terrain, before the next tick.
  const view=state.view;
  let copy;
  if(terrain&&Array.isArray(view?.obs)){
   const floor=view.floor??0;
   if(!terrain.has(floor))terrain.set(floor,JSON.parse(JSON.stringify(view.obs)));
   copy=JSON.parse(JSON.stringify({...state,view:{...view,obs:undefined}}));
   copy.view.obs=terrain.get(floor);
  }else copy=JSON.parse(JSON.stringify(state));
  for(const key of lists)for(const row of copy.view?.[key]||[]){
   // Cooldowns below zero are ready. Only round visual data, never simulation state.
   for(const k of ['cd','mcd'])if(row[k]<0)row[k]=0;
   for(const k of ['x','y','aim','body','age','cd','mcd'])if(Number.isFinite(row[k]))row[k]=Math.round(row[k]*1000)/1000;
  }
  return copy;
 }
 function diffRows(before,after){
  const index=new Map(before.map((row,i)=>[row.id,i]));
  let changed=before.length!==after.length;
  const rows=after.map((row,i)=>{
   const j=index.get(row.id);
   if(j===undefined){changed=true;return row}
   if(i!==j)changed=true;
   const prev=before[j];let edits;
   for(const k in row)if(!equal(row[k],prev[k])){
    edits||=[j];edits.push(fieldCodes.get(k)??k,row[k]);
   }
   // A fresh row also clears any optional fields no longer present.
   for(const k in prev)if(!Object.hasOwn(row,k)){changed=true;return row}
   if(edits){changed=true;return edits}
   return j;
  });
  return changed?rows:null;
 }
 // Compare the same floor once per pair of delivered baselines. A slow
 // socket may still refer to a different older frame.
 function patch(before,after,terrainDiffs){
  const out={};
  for(const k in after)if(k!=='view'&&!equal(before[k],after[k]))out[k]=after[k];
  for(const k in before)if(!Object.hasOwn(after,k))(out.unset||=[]).push(k);
  const a=before.view,b=after.view;
  if(!a||!b){if(a!==b)out.view=b;return out}
  for(const k in b){
   // A held pressure plate changes one timer every snapshot. Send only
   // edited obstacle rows, using the existing v48 row format.
   if((lists.includes(k)||k==='obs')&&Array.isArray(a[k])&&Array.isArray(b[k])){
    const cached=k==='obs'&&terrainDiffs?.get(b[k]);
    if(cached&&cached.from===a[k]){
     if(cached.rows)(out.rows||={})[k]=cached.rows;
     continue;
    }
    if(k==='obs'&&(a[k].some(o=>o.id==null)||new Set(a[k].map(o=>o.id)).size!==a[k].length)){
     if(!equal(a[k],b[k]))(out.viewDelta||={})[k]=b[k];
     continue;
    }
    const rows=diffRows(a[k],b[k]);if(k==="obs")terrainDiffs?.set(b[k],{from:a[k],rows});if(rows)(out.rows||={})[k]=rows;
   }else if(!equal(a[k],b[k]))(out.viewDelta||={})[k]=b[k];
  }
  for(const k in a)if(!Object.hasOwn(b,k))(out.unsetView||=[]).push(k);
  return out;
 }
 function apply(before,patch){
  const {rows,viewDelta,unset,unsetView,...fieldsChanged}=patch;
  const state={...before,...fieldsChanged};
  for(const k of unset||[])delete state[k];
  if(rows||viewDelta||unsetView){
   state.view={...before.view,...viewDelta};
   for(const k of unsetView||[])delete state.view[k];
   for(const k of Object.keys(rows||{})){
    const prev=before.view[k];
    state.view[k]=rows[k].map(row=>{
     if(typeof row==='number')return prev[row];
     if(!Array.isArray(row))return row;
     const result={...prev[row[0]]};
     for(let i=1;i<row.length;i+=2){
      const field=typeof row[i]==='number'?fields[row[i]]:row[i];
      result[field]=row[i+1];
     }
     return result;
    });
   }
  }
  return state;
 }
 return {snapshot,patch,apply};
});
