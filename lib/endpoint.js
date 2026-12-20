'use strict';
module.exports=function endpoint(value){
 if(!value)return '';
 const url=new URL(value);
 if(url.protocol!=='wss:'||url.pathname!=='/api/ws'||url.username||url.password||url.search||url.hash)
  throw Error('TANK_WS_URL must be wss://<hostname>/api/ws without credentials or parameters');
 return url.origin+'/api/ws';
};
