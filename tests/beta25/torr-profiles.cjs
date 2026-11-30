'use strict';
// Device-local connection policy. Only explicitly verified origins participate.
const B25Profiles=(()=>{
  const Torr=typeof module!=='undefined'&&module.exports?require('./torr-core.cjs'):B25Torr;
  const modes=['auto','local','home','remote','online'], slots=['local','home','remote'];
  function slot(value){const url=Torr.base(value);return Torr.isLan(url)?'home':Torr.isRemote(url)?'remote':'local'}
  function normalize(raw,legacy=''){
    const result={mode:modes.includes(raw?.mode)?raw.mode:'auto',local:'',home:'',remote:''};
    if(raw&&typeof raw==='object')for(const k of slots){try{if(raw[k]&&slot(raw[k])===k)result[k]=Torr.base(raw[k])}catch(_){}}
    else if(legacy){try{const k=slot(legacy);result[k]=Torr.base(legacy)}catch(_){}}
    return result;
  }
  function candidates(raw){const p=normalize(raw);return p.mode==='online'?[]:p.mode==='auto'?slots.map(k=>p[k]).filter(Boolean):[p[p.mode]].filter(Boolean)}
  async function find(raw,{signal,diagnose=Torr.diagnose,list=Torr.list,valid=()=>true}={}){
    const check=()=>{if(signal?.aborted||!valid())throw Error('Подключение изменилось или запрос отменён.');};
    for(const server of candidates(raw)){check();try{const diag=await diagnose(server,{signal});check();const rows=await list(server,{signal});check();return {server,diag,rows}}catch(e){check()}}
    return null;
  }
  return Object.freeze({slot,normalize,candidates,find,modes:Object.freeze(modes),slots:Object.freeze(slots)});
})();
if(typeof module!=='undefined')module.exports=B25Profiles;
