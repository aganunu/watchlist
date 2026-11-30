'use strict';
const B252Playback=(()=>{
  const modes=['auto','vidstack','html5'];
  const mode=v=>modes.includes(v)?v:'auto';
  const direct=s=>s?.kind==='direct'&&['video/mp4','video/webm'].includes(s.type);
  function pick(pref,android,source,forced){if(!direct(source))return 'vidstack';if(forced==='vidstack'||forced==='html5')return forced;return mode(pref)==='auto'?(android?'html5':'vidstack'):mode(pref)}
  function alternate(pref,source,used,already){return mode(pref)==='auto'&&!already&&direct(source)?(used==='html5'?'vidstack':used==='vidstack'?'html5':null):null}
  function shouldPrepare(decision,recovery,options){return !options?.skipPreload&&decision?.mode!=='resume'&&!(Number(recovery)>0)}
  function watch(state,percent,now,stage){const readyAt=percent===100?(state.readyAt??now):percent===null?state.readyAt??null:null;const next={...state,readyAt};const reason=stage==='preload'?null:readyAt!==null&&now-readyAt>=25000?'player':null;return {state:next,reason}}
  function intent(value){try{const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.username||u.password||u.hash||!u.pathname.startsWith('/stream/')||! /^[a-f0-9]{40}$/i.test(u.searchParams.get('link')||'')||!/^\d+$/.test(u.searchParams.get('index')||'')||!u.searchParams.has('play')||u.href.includes(';'))return null;return 'intent://'+u.host+u.pathname+u.search+'#Intent;scheme='+u.protocol.slice(0,-1)+';action=android.intent.action.VIEW;type=video%2F*;end'}catch(_){return null}}
  return Object.freeze({mode,direct,pick,alternate,shouldPrepare,watch,intent});
})();
if(typeof module!=='undefined')module.exports=B252Playback;
