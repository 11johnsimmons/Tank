'use strict';
// Replace these three game-specific hooks. Never trust a score/position supplied by the browser.
exports.start=players=>({scores:Object.fromEntries(players.map(p=>[p.id,0])),winner:null});
exports.act=(state,id,action)=>{
 if(state.winner||action!=='score')return;
 state.scores[id]=(state.scores[id]||0)+1;
 if(state.scores[id]>=10)state.winner=id;
};
exports.view=(state,id)=>({...state,own:id});
