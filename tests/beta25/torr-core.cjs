'use strict';
// Beta25 A: read-only TorrServer connection. No account data, no remote indexers.
const B25Torr=(()=>{
  const HASH=/^[0-9a-f]{40}$/i, FORMATS={mp4:'mp4',m4v:'mp4',webm:'webm',mkv:'hls'};
  function localHost(host){return ['127.0.0.1','localhost','[::1]'].includes(host)}
  function privateHost(host){const a=host.split('.');if(a.length!==4||!a.every(x=>/^\d{1,3}$/.test(x)&&Number(x)<=255))return false;const [x,y]=a.map(Number);return x===10||x===172&&y>=16&&y<=31||x===192&&y===168}
  function remoteHost(host){return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(host)&&!/^\d+(?:\.\d+)*$/.test(host)&&!host.endsWith('.localhost')&& !host.endsWith('.local')}
  function base(value='http://127.0.0.1:8090'){
    const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||!(localHost(u.hostname)||privateHost(u.hostname)||u.protocol==='https:'&&remoteHost(u.hostname))||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Нужен адрес своего TorrServer: localhost, частный IPv4 или доверенный HTTPS-домен без пути и параметров.');return u.origin;
  }
  function isRemote(value){const host=new URL(base(value)).hostname;return !localHost(host)&&!privateHost(host)}
  function isLan(value){return privateHost(new URL(base(value)).hostname)}
  function hash(value){if(typeof value!=='string'||!HASH.test(value))throw Error('Некорректный идентификатор раздачи.');return value.toLowerCase()}
  function file(value){if(!value||!Number.isSafeInteger(value.id)||value.id<1||typeof value.path!=='string'||value.path.length>1024||/[\u0000-\u001f]/.test(value.path))return null;const name=value.path.split(/[\\/]/).pop(),ext=name.split('.').pop().toLowerCase();const nativeAvi=ext==='avi'&&typeof globalThis.watchlistNativeOffer==='function';if((!nativeAvi&&!Object.hasOwn(FORMATS,ext))||!name.includes('.')||!name.slice(0,-ext.length-1))return null;return {id:value.id,name,ext,format:nativeAvi?'avi':FORMATS[ext],length:Number.isSafeInteger(value.length)&&value.length>=0?value.length:null}}
  function normalize(rows){if(!Array.isArray(rows)||rows.length>500)throw Error('Некорректный список раздач.');const seen=new Set(),out=[];for(const row of rows){if(!row||typeof row.hash!=='string'||!HASH.test(row.hash))continue;const id=hash(row.hash);if(seen.has(id))continue;seen.add(id);let source=Array.isArray(row.file_stats)?row.file_stats:[];if(!source.length&&typeof row.data==='string'&&row.data.length<=262144){try{const cached=JSON.parse(row.data)?.TorrServer?.Files;if(Array.isArray(cached))source=cached}catch(_){}}const ids=new Set(),files=[];for(const v of source.slice(0,2000)){const f=file(v);if(f&&!ids.has(f.id)){ids.add(f.id);files.push(f)}}
    const unsupported=!files.length&&source.slice(0,2000).some(f=>typeof f?.path==='string'&&/\.(?:avi|wmv|mpeg|mpg|flv|vob|ts|m2ts|mov)$/i.test(f.path));
    out.push({hash:id,...(unsupported?{unsupported:true}:{}),title:String(row.title||row.name||'').slice(0,200),files,status:String(row.stat_string||'').slice(0,100),peers:count(row.active_peers),seeds:count(row.connected_seeders),metrics:{loaded_size:row.loaded_size,torrent_size:row.torrent_size,download_speed:row.download_speed,preloaded_bytes:row.preloaded_bytes,preload_size:row.preload_size}})}return out}
  function count(v){return Number.isSafeInteger(v)&&v>=0?v:null}
  function source(server,rows,torrentHash,fileId,{gst=false,audio=null}={}){const b=base(server),h=hash(torrentHash);const t=rows.find(x=>x.hash===h),f=t?.files.find(x=>x.id===fileId);if(!f)throw Error('Файл не найден в выбранной раздаче.');if(f.ext==='mkv'){if(!gst)throw Error('Для MKV требуется проверенный GStreamer.');const u=new URL(`/gst/${h}/master.m3u8`,b);u.searchParams.set('index',String(f.id));if(audio!==null){if(!Number.isSafeInteger(audio)||audio<0||audio>1024)throw Error('Некорректная аудиодорожка.');u.searchParams.set('audio',String(audio))}return {kind:'user-url',url:u.href,format:'hls'}}if(audio!==null)throw Error('Выбор дорожки через GStreamer доступен для MKV.');const u=new URL('/stream/'+encodeURIComponent(f.name),b);u.searchParams.set('link',h);u.searchParams.set('index',String(f.id));return {kind:'user-url',url:u.href+'&play',format:f.format}}
  async function read(server,path,{fetcher=globalThis.fetch,signal,body,limit=2*1024*1024,timeout=8000}={}){const ctl=new AbortController(),abort=()=>ctl.abort();if(signal?.aborted)throw Error('Запрос отменён.');signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,timeout);try{const r=await fetcher(base(server)+path,{method:body?'POST':'GET',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:ctl.signal});if(!r.ok)throw Error(`TorrServer HTTP ${r.status}`);const reader=r.body?.getReader();if(!reader)throw Error('Пустой ответ TorrServer.');let n=0,s='';const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>limit)throw Error('Ответ TorrServer слишком большой.');s+=decoder.decode(value,{stream:true})}return s+decoder.decode()}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}}
  async function diagnose(server,opts={}){const version=(await read(server,'/echo',{...opts,limit:1024})).trim();if(!/^MatriX[.\w-]{1,60}$/i.test(version))throw Error('Сервер не идентифицирован как TorrServer.');let gst=false,gstVersion=null;try{const data=JSON.parse(await read(server,'/gst/echo',{...opts,limit:16384}));gst=data.gstreamer?.works===true&&data.gstreamer?.available===true;gstVersion=gst?String(data.gstreamer.version||'').slice(0,40):null}catch(e){if(opts.signal?.aborted)throw e}return {version,gst,gstVersion}}
  async function list(server,opts={}){return normalize(JSON.parse(await read(server,'/torrents',{...opts,body:{action:'list'}})))}
  function matchFile(rows,torrentHash,expected){
    const h=hash(torrentHash),torrent=rows.find(row=>row.hash===h);
    const file=torrent?.files.find(row=>row.id===expected?.id&&row.name===expected.name&&row.length===expected.length);
    return file?{torrent,file}:null;
  }
  function waitDelay(ms,signal){return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException('Запрос отменён','AbortError'));return}
    const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);resolve()};
    const abort=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);reject(new DOMException('Запрос отменён','AbortError'))};
    const timer=setTimeout(finish,ms);signal?.addEventListener('abort',abort,{once:true});
  })}
  async function awaitFiles(server,torrentHash,{signal,fetcher=globalThis.fetch,maxWaitMs=18000,intervalMs=1500,maxAttempts=10}={}){
    const h=hash(torrentHash),deadline=Date.now()+Math.min(30000,Math.max(1,maxWaitMs));
    let rows=null,attempts=0;
    const check=()=>{if(signal?.aborted)throw new DOMException('Запрос отменён','AbortError')};
    check();
    while(attempts<Math.min(20,Math.max(1,maxAttempts))&&Date.now()<deadline){
      check();attempts++;
      try{rows=await list(server,{signal,fetcher,timeout:Math.max(1,Math.min(4000,deadline-Date.now()))})}catch(_){check()}
      check();
      if(rows?.some(row=>row.hash===h&&row.files.length))return {rows,state:'ready',attempts};
      if(rows?.some(row=>row.hash===h&&row.unsupported))return {rows,state:'unsupported',attempts};
      if(attempts>=Math.min(20,Math.max(1,maxAttempts))||Date.now()>=deadline)break;
      await waitDelay(Math.min(Math.max(0,intervalMs),Math.max(0,deadline-Date.now())),signal);
    }
    return {rows,state:rows===null?'unavailable':'pending',attempts};
  }
  const OPEN_HASH='dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c', OPEN_LINK='https://webtorrent.io/torrents/big-buck-bunny.torrent';
  function isOpenFilm(target){return target?.kind==='movie'&&target.mediaType==='movie'&&String(target.tmdbId)==='10378'}
  function exactOpen(target,torrent,f){return isOpenFilm(target)&&torrent.hash===OPEN_HASH&&f.id===2&&f.name==='Big Buck Bunny.mp4'}
  function magnet(value){if(typeof value!=='string'||value.length>8192||/[\u0000-\u001f]/.test(value))throw Error('Некорректная magnet-ссылка.');const u=new URL(value.trim());if(u.protocol!=='magnet:'||u.pathname||u.hash||u.host||u.username||u.password)throw Error('Введите magnet-ссылку.');const ids=u.searchParams.getAll('xt');if(ids.length!==1||!/^urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})$/i.test(ids[0]))throw Error('Нужна magnet-ссылка с BTIH.');for(const k of u.searchParams.keys())if(!['xt','dn','tr'].includes(k))throw Error('Неподдерживаемый параметр magnet.');return u.href}
  async function add(server,link,opts={}){const safe=link===OPEN_LINK?OPEN_LINK:magnet(link);const raw=JSON.parse(await read(server,'/torrents',{...opts,timeout:60000,body:{action:'add',link:safe,save_to_db:true}}));if(!raw||typeof raw.hash!=='string'||!HASH.test(raw.hash))throw Error('Сервер не подтвердил добавление. Обновите список.');return hash(raw.hash)}
  async function preload(server,rows,torrentHash,fileId,opts={}){const h=hash(torrentHash),f=rows.find(t=>t.hash===h)?.files.find(f=>f.id===fileId);if(!f)throw Error('Файл не найден.');const u=new URL('/stream/'+encodeURIComponent(f.name),base(server));u.searchParams.set('link',h);u.searchParams.set('index',String(f.id));return read(server,u.pathname+u.search+'&preload',{...opts,timeout:65000,limit:16384})}
  function normalizeProbe(raw){if(!raw||!Array.isArray(raw.Tracks)||raw.Tracks.length>256)throw Error('Некорректный ответ анализа видео.');const seen=new Set(),tracks=[];for(const t of raw.Tracks){if(!t||!['audio','video','subtitle'].includes(t.Type)||!Number.isSafeInteger(t.Index)||t.Index<0||t.Index>1024)continue;const key=t.Type+':'+t.Index;if(seen.has(key))continue;seen.add(key);const label=v=>typeof v==='string'?v.slice(0,100):'';tracks.push({type:t.Type,index:t.Index,language:label(t.Language),title:label(t.Title),codec:label(t.Codec),width:count(t.Width),height:count(t.Height),channels:count(t.Channels)})}return {container:typeof raw.Container==='string'?raw.Container.slice(0,120):'',tracks}}
  async function probe(server,rows,torrentHash,fileId,opts={}){const h=hash(torrentHash),f=rows.find(t=>t.hash===h)?.files.find(f=>f.id===fileId);if(!f||f.ext!=='mkv')throw Error('Анализ GStreamer доступен для выбранного MKV.');return normalizeProbe(JSON.parse(await read(server,`/gst/${h}/probe?index=${f.id}`,{...opts,timeout:45000,limit:262144})))}
  return Object.freeze({base,isLan,isRemote,normalizeProbe,probe,normalize,source,diagnose,list,matchFile,awaitFiles,add,magnet,isOpenFilm,exactOpen,OPEN_LINK,preload});
})();
if(typeof module!=='undefined')module.exports=B25Torr;
