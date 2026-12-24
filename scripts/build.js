'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'), out=path.join(root,'public','generated');
fs.mkdirSync(out,{recursive:true});
for(const name of ['engine','session','wire','campaign-transfer'])fs.copyFileSync(path.join(root,'lib',name+'.js'),path.join(out,name+'.js'));
// This public value is fixed at build time. Never accept a destination from an invite.
const endpoint=require('../lib/endpoint')(process.env.TANK_WS_URL);
fs.appendFileSync(path.join(out,'wire.js'),'\nwindow.TANK_WS_URL='+JSON.stringify(endpoint)+';\n');
fs.writeFileSync(path.join(out,'battlefields.js'),'window.BATTLEFIELDS62='+JSON.stringify(require('../lib/battlefields.json'))+';');
const levels=require('../lib/campaign.json'),classic=require('../lib/classic.json');
fs.writeFileSync(path.join(out,'campaign.js'),'window.CAMPAIGN='+JSON.stringify({schemaVersion:1,levels})+';');
fs.writeFileSync(path.join(out,'classic.js'),'window.MY_TANK_STATIC=false;window.CLASSIC40='+JSON.stringify(classic)+';');
for(const [file,hash] of Object.entries(require('../docs/music-sha256.json'))) {
 if(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')!==hash)throw Error('Original music asset differs: '+file);
}
// A manual, same-origin diagnostic belongs only on authenticated previews.
const smoke=path.join(out,'room-smoke.html');
if(process.env.VERCEL_ENV==='preview')fs.copyFileSync(path.join(root,'scripts/room-smoke.html'),smoke);
else fs.rmSync(smoke,{force:true});
console.log('My Tank: shared engine, map data and 17 original music assets ready.');
