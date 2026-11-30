'use strict';
// Deadline policy: no fabricated percentages; monotonic clock, bounded wait.
const B251Cinema=(()=>{
  const IDLE=90000, LIMIT=300000;
  const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
  function begin(now){return {start:now,last:now,loaded:null,preloaded:null,seen:false}}
  function update(state,metrics,now){
    const loaded=num(metrics?.loaded_size),preloaded=num(metrics?.preloaded_bytes),size=num(metrics?.preload_size),speed=num(metrics?.download_speed);
    const advanced=(loaded!==null&&(state.loaded===null?loaded>0:loaded>state.loaded))||(preloaded!==null&&(state.preloaded===null?preloaded>0:preloaded>state.preloaded));
    const max=(a,b)=>a===null?b:b===null?a:Math.max(a,b);
    const next={...state,last:advanced?now:state.last,loaded:max(state.loaded,loaded),preloaded:max(state.preloaded,preloaded),seen:state.seen||!!metrics};
    return {state:next,percent:size>0&&preloaded!==null?Math.min(100,Math.floor(100*preloaded/size)):null,preloaded,size,speed};
  }
  function expired(state,now){return now-state.start>=LIMIT?'limit':now-state.last>=IDLE?'idle':null}
  function poster(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='image.tmdb.org'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/t\/p\/(?:w\d+|original)\/[a-zA-Z0-9_.-]+\.(?:jpg|jpeg|png|webp)$/i.test(u.pathname)?u.href:''}catch(_){return ''}}
  return Object.freeze({begin,update,expired,poster,IDLE,LIMIT});
})();
if(typeof module!=='undefined')module.exports=B251Cinema;
