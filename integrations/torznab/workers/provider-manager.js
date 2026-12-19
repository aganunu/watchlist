// Included only in the native build, inside the existing discovery closure.
function createProviderManager(index){
  const preset='https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json';
  const jacred='https://jacred.su'+parserPaths.jackett;
  const torrentio='https://torrentio.strem.fun/manifest.json';
  const presetId='org.stremio.pubdomainmovies';
  const options={redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'};
  const key=()=>'watchlist_staging_provider_manager:'+b25Owner();
  const cache=new Map();
  const publicUrls=[preset,'https://v3-cinemeta.strem.io/manifest.json'];
  const waiting=new Map(),bridge=globalThis.WatchlistVault;
  if(bridge)bridge.onmessage=e=>{
    try{const {id,data}=JSON.parse(e.data);waiting.get(id)?.(data)}catch{}
  };
  function vault(op,url,value,extra={}){
    return new Promise((resolve,reject)=>{
      if(!bridge||waiting.size>=8)return reject(Error('Keystore'));
      const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
      const done=data=>{clearTimeout(timer);waiting.delete(id);data?resolve(data):reject(Error('Keystore'))};
      const timer=setTimeout(()=>done(null),8000);waiting.set(id,done);
      try{bridge.postMessage(JSON.stringify({id,vault:op,binding:b25Owner()+'|'+url,value,...extra}))}catch{done(null)}
    });
  }
  // At most three active extension jobs on low-memory TVs.
  const queue=[];
  let running=0;
  async function limited(signal,task){
    if(signal?.aborted)throw Error('Cancelled');
    if(running>=3)await new Promise((resolve,reject)=>{
      function abort(){queue.splice(queue.indexOf(wake),1);reject(Error('Cancelled'))}
      function wake(){signal?.removeEventListener('abort',abort);resolve()}
      signal?.addEventListener('abort',abort,{once:true});queue.push(wake);
    });else running++;
    try{if(signal?.aborted)throw Error('Cancelled');return await task()}
    finally{if(queue.length)queue.shift()();else running--}
  }
  let snapshot,providers=[],owner;
  function endpoint(raw){
    const u=new URL(raw);
    if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.port||u.href.length>320||
       !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)||/\.(local|internal|localhost)$/.test(u.hostname)||
       !/^\/(?:[a-z0-9_.-]{1,48}\/){0,7}(manifest\.json|api)$/i.test(u.pathname))throw Error('URL');
    return u.href;
  }
  const clean=v=>typeof v==='string'?v.replace(/[\x00-\x1f<>]/g,'').trim().slice(0,65):'';
  const types=['movie','series'];
  function normalize(p){
    const parser=Object.hasOwn(parserPaths,p.parser)?p.parser:'';
    const url=parser?parserAddress(p.url,parser):endpoint(p.url),feed=!!parser||url.endsWith('/api');
    const supported=types.filter(t=>p.types?.includes(t));
    if(!supported.length||!clean(p.id))throw Error('Invalid declaration');
    return {url,parser,searchFallback:url===publicUrls[1]&&p.searchFallback===true,manual:!!parser||p.manual===true,id:clean(p.id),name:url===jacred?'JacRed':clean(p.name)||new URL(url).hostname,types:supported,feed,
      sealed:feed&&p.locked&&typeof p.sealed==='string'&&p.sealed.length<=900?p.sealed:'',imdbTypes:types.filter(t=>p.imdbTypes?.includes(t)),queryOnly:!!p.queryOnly,locked:feed&&!!p.locked,enabled:p.enabled!==false,priority:p.priority===1?1:0,
      stream:!!p.stream,meta:!!p.meta,catalogs:(Array.isArray(p.catalogs)?p.catalogs:[]).filter(c=>types.includes(c?.type)&&ID.test(c.id)).slice(0,32).map(c=>{
        const supports=name=>c[name]===true||c.extraSupported?.includes(name)||c.extra?.some?.(f=>f.name===name);
        return {id:c.id,type:c.type,skip:!!supports('skip'),search:!!supports('search')};
      })};
  }
  function read(){
    const items=b16Load(key(),[]),list=[];
    for(const item of Array.isArray(items)?items.slice(0,32):[])try{list.push(normalize(item))}catch{}
    return list;
  }
  function priority(p){return p.url===preset&&[0,1].includes(state.openCinemaPriority)?state.openCinemaPriority:p.priority}
  async function get(url,signal,token,xml=false){
    const request=()=>fetch(url,{...options,signal,headers:{Accept:xml?'application/xml':'application/json',...(token?{'X-Api-Key':token}:{})}});
    let res;
    try{res=await request()}catch(error){
      // One transport retry for this public read. Never retry HTTP errors or an aborted request.
      if(signal?.aborted||token||!url.startsWith(new URL('stream/',torrentio).href))throw error;
      await new Promise(resolve=>setTimeout(resolve,300));
      if(signal?.aborted)throw error;
      res=await request();
    }
    const text=await body(res,xml?262144:1048576);
    if(!xml)return JSON.parse(text);
    if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('XML');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(doc.documentElement.localName!=='caps'||doc.querySelector('parsererror,error'))throw Error('Invalid caps');
    return doc;
  }
  async function parserRequest(url,sig,token,sealed=''){
    if(sig?.aborted)throw Error('Cancelled');
    const [endpoint,query]=url.split('?');
    if(bridge){
      const text=await vault('search',endpoint,sealed,{endpoint,query,token:token||''});
      if(sig?.aborted)throw Error('Cancelled');
      return JSON.parse(text);
    }
    if(token||sealed||!url.startsWith('https://'))throw Error('Android required');
    return get(url,sig);
  }
  async function inspect(raw,signal,token,parser='',testTitle=''){
    if(parser){
      const url=parserAddress(raw,parser),p={url,parser,id:parser,name:parserNames[parser],types,locked:!!token};
      const probe=parserQueries(p,{kind:'movie',title:testTitle||'Night of the Living Dead',year:testTitle?'':'1968'})[0];
      if(!probe)throw Error('Invalid title');
      const rows=parserRows(await parserRequest(probe,signal,token),parser);
      return {...normalize(p),probeCount:rows.length};
    }
    const url=endpoint(raw);
    if(url.endsWith('/api')){
      const doc=await get(url+'?t=caps',signal,token,true);
      const nodes=['movie-search','tv-search'].map(k=>doc.querySelector('searching > '+k+'[available="yes"]'));
      return normalize({url,id:'torznab',name:doc.querySelector('server')?.getAttribute('title'),locked:!!token,
        types:types.filter((t,i)=>nodes[i]),imdbTypes:types.filter((t,i)=>{
          const params=nodes[i]?.getAttribute('supportedParams')?.toLowerCase().split(/[, ]+/)||[];
          return params.includes('imdbid')&&!params.includes('tmdbid');
        }),queryOnly:nodes.some(n=>n&&!n.getAttribute('supportedParams')?.split(',').includes('tmdbid'))});
    }
    const m=await get(url,signal);
    if(!Array.isArray(m.resources)||!Array.isArray(m.types)||!ID.test(m.id)||m.behaviorHints?.configurationRequired||
       url===preset&&m.id!==presetId||url===publicUrls[1]&&m.id!=='com.linvo.cinemeta'||url===torrentio&&m.id!=='com.stremio.torrentio.addon')throw Error('Invalid manifest');
    const supports=k=>m.resources.some(r=>r===k||r?.name===k);
    if(!['stream','meta','catalog'].some(supports))throw Error('Resources');
    return normalize({url,id:m.id,name:m.name,types:m.types,stream:supports('stream'),meta:supports('meta'),catalogs:supports('catalog')?m.catalogs:[]});
  }
  const resource=(p,path,signal)=>get(new URL(path+'.json',p.url),signal);
  // Optional title fallback for the global search only. Reuse TMDB identity and the
  // regular episode/player paths. Never promote a text match to a library ID.
  const cinemaCards=new Map();
  function cinemaEnabled(){
    return read().some(p=>p.url===publicUrls[1]&&p.enabled&&p.searchFallback);
  }
  function cinemaDetail(media,id){
    if(!cinemaCards.size||owner!==b25Owner()||!cinemaEnabled())return null;
    return cinemaCards.get(media+':'+id)||null;
  }
  function cinemaModel(meta,type,imdb){
    const tv=type==='series',id=Number(meta?.moviedb_id);
    if(!meta||meta.id!==imdb||meta.imdb_id&&meta.imdb_id!==imdb||meta.type!==type||
       !/^[1-9]\d{0,8}$/.test(String(meta.moviedb_id))||!clean(meta.name))return null;
    const media=tv?'tv':'movie',known=tv?index.seriesImdb?.[index.series[id]?.maze]:index.aliases[id]?.[1];
    if(known&&known!==imdb)return null;
    const year=(String(meta.year||meta.releaseInfo||'').match(/^(?:18|19|20)\d{2}/)||[])[0]||'';
    const model={id,imdb_id:imdb,media_type:media,b160Indexed:true,cinemeta:true,genres:[],
      overview:typeof meta.description==='string'?meta.description.slice(0,600):''};
    if(!tv)return {...model,title:clean(meta.name),original_title:clean(meta.name),release_date:year};
    const bySeason=new Map(),seen=new Set();
    if(!Array.isArray(meta.videos))return null;
    for(const v of meta.videos.slice(0,2500)){
      const s=v?.season,e=v?.episode;
      if(!Number.isInteger(s)||s<1||s>999||!Number.isInteger(e)||e<1||e>9999||v.id!==imdb+':'+s+':'+e||seen.has(v.id))continue;
      seen.add(v.id);
      if(!bySeason.has(s))bySeason.set(s,{season_number:s,name:'Сезон '+s,episodes:[]});
      const date=String(v.released||v.firstAired||'').slice(0,10);
      bySeason.get(s).episodes.push({season_number:s,episode_number:e,name:clean(v.name||v.title)||'Эпизод '+e,
        air_date:/^\d{4}-\d\d-\d\d$/.test(date)?date:''});
    }
    if(!bySeason.size)return null;
    const seasons=[...bySeason.values()].sort((a,b)=>a.season_number-b.season_number);
    for(const season of seasons){
      season.episodes.sort((a,b)=>a.episode_number-b.episode_number);
      season.episode_count=season.episodes.length;
    }
    return {...model,name:clean(meta.name),original_name:clean(meta.name),first_air_date:year,seasons};
  }
  async function cinemaSearch(value,signal){
    const term=parserPhrase(value);
    if(!cinemaEnabled()||!term||term.length<2||term!==value.trim().replace(/\s+/g,' ')||term==='..')return [];
    const account=b25Owner(),ctl=new AbortController(),abort=()=>ctl.abort();
    const live=()=>!signal?.aborted&&account===b25Owner()&&cinemaEnabled();
    if(signal?.aborted)return [];
    active();
    const stamp=snapshot;
    signal?.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,8000),p={url:publicUrls[1]};
    try{
      const found=new Map(),byId=/^tt\d{5,10}$/i.test(term);
      let answered=false;
      await Promise.all(types.map(async type=>{
        try{
          const list=byId?[{id:term.toLowerCase(),type}]:(await resource(p,'catalog/'+type+'/top/search='+encodeURIComponent(term),ctl.signal)).metas;
          if(!Array.isArray(list))return;
          answered=true;
          const unique=new Set();
          for(const m of list.slice(0,20)){
            if(m?.type===type&&/^tt\d{5,10}$/.test(m.id))unique.add(m.id);
          }
          await Promise.all([...unique].slice(0,3).map(imdb=>limited(ctl.signal,async()=>{
            if(!live()||stamp!==snapshot)return;
            const {meta}=await resource(p,'meta/'+type+'/'+imdb,ctl.signal);
            const model=cinemaModel(meta,type,imdb);
            if(!model||ctl.signal.aborted)return;
            const key=model.media_type+':'+model.id;
            // Drop contradictory identities regardless of completion order.
            found.set(key,found.has(key)?null:model);
          }).catch(()=>{})));
        }catch{}
      }));
      if(!live()||stamp!==snapshot)throw new DOMException('Поиск отменён','AbortError');
      const models=[...found.values()].filter(Boolean);
      if(!models.length&&(!answered||ctl.signal.aborted))throw Error('Cinemeta недоступна');
      for(const model of models){
        const key=model.media_type+':'+model.id;
        cinemaCards.delete(key);
        if(cinemaCards.size>=24)cinemaCards.delete(cinemaCards.keys().next().value);
        cinemaCards.set(key,model);
      }
      return models.sort((a,b)=>String(a.imdb_id).localeCompare(b.imdb_id));
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort)}
  }
  // Resolve only exact cross-IDs. Neither title nor year alone authorizes a match.
  const identities=new Map();
  async function externalId(t,signal){
    const series=t.kind==='episode',id=Number(t.tmdbId),kind=series?'tv':'movie';
    if(!Number.isSafeInteger(id)||id<1)return null;
    const k=kind+':'+id,valid=x=>typeof x==='string'&&/^tt\d{5,10}$/.test(x);
    const maze=series&&index.series[id]?.maze;
    const fixed=series?index.seriesImdb?.[maze]:index.aliases[id]?.[1];
    if(valid(fixed))return fixed;
    if(valid(t.imdbId))return t.imdbId;
    const mapped=cinemaDetail(kind,id)?.imdb_id;
    if(valid(mapped))return mapped;
    if(identities.has(k))return identities.get(k);
    const remember=value=>{
      if(!valid(value)||signal?.aborted)return null;
      if(identities.size>=96)identities.delete(identities.keys().next().value);
      identities.set(k,value);return value;
    };
    if(maze&&Number.isSafeInteger(maze)){
      const show=await get('https://api.tvmaze.com/shows/'+maze,signal).catch(()=>null);
      if(show?.id===maze&&valid(show.externals?.imdb))return remember(show.externals.imdb);
    }
    const token=localStorage.getItem(TOKEN_KEY);
    if(token&&!signal?.aborted){
      try{
        const res=await fetch('https://api.themoviedb.org/3/'+kind+'/'+id+'/external_ids',{
          ...options,signal,headers:{Authorization:'Bearer '+token,Accept:'application/json'}});
        const data=JSON.parse(await body(res,65536));
        if(data.id===id&&valid(data.imdb_id))return remember(data.imdb_id);
      }catch{}
    }
    const property=series?'P4983':'P4947';
    const wiki=params=>get(WIKIDATA+'?'+new URLSearchParams({origin:'*',format:'json',...params}),signal);
    const search=await wiki({action:'query',list:'search',srnamespace:'0',srlimit:'4',srsearch:'haswbstatement:'+property+'='+id});
    const ids=search.query?.search?.map(x=>x.title).filter(v=>/^Q[1-9]\d{0,15}$/.test(v)).slice(0,4);
    if(!ids?.length)return null;
    const {entities}=await wiki({action:'wbgetentities',ids:ids.join('|'),props:'claims'});
    const exact=ids.map(q=>entities?.[q]).filter(e=>e&&ids.includes(e.id)&&statements(e,property).includes(String(id)));
    if(exact.length!==1)return null;
    const values=[...new Set(statements(exact[0],'P345'))];
    return values.length===1?remember(values[0]):null;
  }
  async function resolve(p,t,signal){
    const series=t.kind==='episode',type=series?'series':'movie';
    if(!p.types.includes(type)||!B25Catalog.identity(t))return [];
    const imdb=await externalId(t,signal);if(!imdb)return [];
    const video=imdb+(series?':'+t.seasonNumber+':'+t.episodeNumber:'');
    if(p.meta){
      const {meta}=await resource(p,'meta/'+type+'/'+imdb,signal);
      if(meta?.id!==imdb||meta.type!==type||series&&(!Array.isArray(meta.videos)||!meta.videos.some(v=>v.id===video&&v.season===t.seasonNumber&&v.episode===t.episodeNumber)))return [];
    }
    const {streams}=await resource(p,'stream/'+type+'/'+video,signal);
    if(!Array.isArray(streams))throw Error('Streams');
    // Body already capped at 1 MiB. Keep one variant per swarm before rendering.
    const result=[],hashes=new Set();
    for(const s of streams.slice(0,1000)){
      if(result.length===500)break;
      if(!s||s.externalUrl||s.ytId||s.behaviorHints?.proxyHeaders||s.behaviorHints?.notWebReady||s.id&&s.id!==video)continue;
      const rights=p.url===preset&&p.id===presetId?'Public Domain':s.license;
      const manualMatch=typeof rights!=='string'||!RIGHTS.test(rights);
      if(manualMatch&&(!p.manual||!s.infoHash))continue;
      const description=typeof s.title==='string'?s.title.slice(0,1000):clean(s.description);
      const detail=[clean(s.name),description].join(' ');
      if(manualMatch&&/https?:|magnet:|(?:token|key|password)=/i.test(detail))continue;
      const title=[clean(typeof s.name==='string'?s.name.replace(/\s+/g,' '):''),clean(description.split('\n')[0])].filter(Boolean).join(' · ').slice(0,150)||clean(t.title)||p.name;
      const audio=clean(s.audio||s.language||s.behaviorHints?.audioLanguage)||parserAudio(detail);
      const file=s.behaviorHints?.filename,bytes=s.behaviorHints?.videoSize;
      const tech=labels({size:bytes,audio,codec:s.codec||detail.match(/HEVC|H\.?26[45]|AV1|VP9|x26[45]/i)?.[0],hdr:s.hdr||detail.match(/HDR10\+?|HDR|Dolby Vision/i)?.[0]});
      const quality=Number(title.match(/\b(360|480|720|1080|1440|2160)p?\b/i)?.[1])||(/\b4k\b/i.test(title)?2160:null);
      if(typeof s.infoHash==='string'&&HASH.test(s.infoHash)&&!s.url){
        const hash=s.infoHash.toLowerCase();
        if(hashes.has(hash))continue;
        hashes.add(hash);
        const safeFile=typeof file==='string'&&file.length<=240&&noControls.test(file)&&FILE.test(file)&&!/[\\/]/.test(file);
        const seeds=Number(description.match(/👤\s*(\d{1,7})\b/u)?.[1]);
        const size=description.match(/💾\s*([0-9]+(?:[.,][0-9]+)?)\s*([KMGT])i?B\b/iu);
        if(!tech.releaseBytes&&size){
          const n=Math.round(Number(size[1].replace(',','.'))*1024**(' KMGT'.indexOf(size[2].toUpperCase())));
          if(Number.isSafeInteger(n)&&n>0)tech.releaseBytes=n;
        }
        result.push({target:t,hash,title,manualMatch,rights:manualMatch?'По IMDb · проверьте файл':rights,metadataPending:true,quality,...tech,
          ...(Number.isSafeInteger(seeds)?{seeds}:{}),
          ...(safeFile?(manualMatch?{fileHint:file}:!series?{verifiedFiles:[file]}:{}):{})});
      }else if(!s.infoHash&&typeof s.url==='string'){
        let u;try{u=new URL(s.url,p.url)}catch{continue}const ext=u.pathname.split('.').pop().toLowerCase();
        if(u.origin!==new URL(p.url).origin||u.username||u.password||u.hash||u.search||!['mp4','m3u8','webm'].includes(ext))continue;
        const row=B24Online.row({url:u.href,format:ext==='m3u8'?'hls':ext,label:title,audio,technical:{sizeBytes:bytes,videoCodec:tech.codec},quality:quality?quality+'p':'',attribution:rights},p.name);
        if(row)result.push(row);
      }
    }
    return result;
  }
  function active(){
    const current=b25Owner(),list=read(),stamp=JSON.stringify([current,list,state.openCinemaPriority]);
    if(snapshot===stamp)return providers;
    snapshot=stamp;owner=current;cache.clear();cinemaCards.clear();identities.clear();
    providers=list.filter(p=>p.enabled&&(p.feed||p.stream)&&(!p.locked||p.sealed)).sort((a,b)=>priority(b)-priority(a)).map((p,i)=>{
      const entry={...p,endpoint:p.url,id:'extension-'+i,adapter:'extension',torrentOnly:p.url===torrentio,preferred:priority(p)};
      entry.lookup=(t,signal)=>limited(signal,async()=>{
        if(!active().includes(entry)||!p.types.includes(t.kind==='episode'?'series':'movie'))return [];
        if(p.feed){
          if(p.parser){
            const request=url=>{
              if(!active().includes(entry))throw Error('Account changed');
              return parserRequest(url,signal,null,p.sealed);
            };
            const kind=t.kind==='episode'?'tv':'movie';
            const fixed=kind==='movie'?index.aliases[t.tmdbId]?.[1]:index.seriesImdb?.[index.series[t.tmdbId]?.maze];
            return searchParser(p,t,signal,request,fixed||t.imdbId||cinemaDetail(kind,t.tmdbId)?.imdb_id);
          }
          const token=p.sealed?await vault('open',p.url,p.sealed):null;
          if(signal?.aborted||!active().includes(entry)||p.locked&&!token)throw Error('Locked');
          const type=t.kind==='episode'?'series':'movie';
          const imdb=entry.imdbTypes.includes(type)?await externalId(t,signal).catch(()=>null):null;
          if(!active().includes(entry)||signal?.aborted)throw Error('Cancelled');
          return nativeFeed({...entry,imdb,matchListing:p.manual?parserRelease:null},t,signal,(url,opts)=>fetch(url,{...opts,cache:'no-store',headers:{...opts.headers,...(token?{'X-Api-Key':token}:{})}}));
        }
        const k=JSON.stringify([p.url,B25Catalog.identity(t)]),prior=cache.get(k);
        if(prior?.until>Date.now())return prior.value;
        const value=await resolve(p,t,signal);
        if(!active().includes(entry)||signal?.aborted)throw Error('Cancelled');
        if(cache.size>=8)cache.delete(cache.keys().next().value);
        cache.set(k,{until:Date.now()+15000,value});
        return value;
      });
      return entry;
    });
    return providers;
  }
  function mount(root,signal){
    active();
    const account=b25Owner();
    const valid=()=>!signal.aborted&&root.isConnected&&account===b25Owner();
    root.innerHTML=`<details><summary>Поставщики и поиск раздач</summary>
      <p class="b16-muted">Подключайте только доверенные каталоги с правом распространения. Они получат запросы о выбранных произведениях. Адреса остаются на устройстве.</p>
      <p class="b16-muted">Поиск как в Lampa. JacRed получит название и год, Torrentio — IMDb и номер серии. Каждый поиск идёт с этого устройства. Вы выбираете раздачу и файл.</p>
      <button type="button" class="small-btn gold" data-jacred>Подключить JacRed</button>
      <button type="button" class="small-btn" data-torrentio>Подключить Torrentio</button>
      <button type="button" class="small-btn" data-preset>Подключить Public Domain Movies</button>
      <p class="b16-muted">Если TMDB не ответит или ничего не найдёт, Cinemeta получит запрос из общего поиска. Поиск в вашей библиотеке остаётся локальным.</p>
      <button type="button" class="small-btn" data-cine>Включить резервный поиск Cinemeta</button>
      <label>Поиск в каталоге<input data-query type="search" maxlength="100" placeholder="Название фильма или сериала"></label>
      <label>Тип подключения<select data-parser>
        <option value="">Stremio / Torznab</option>
        <option value="jackett">Jackett · JSON</option>
        <option value="prowlarr">Prowlarr</option>
        <option value="torsearch">TorrServer · Torznab</option>
        <option value="search">TorrServer · Поиск</option>
      </select></label>
      <p class="b16-muted" data-hint>Укажите HTTPS-адрес manifest.json или Torznab /api.</p>
      <label data-review><input type="checkbox" data-manual> Показывать также раздачи без сведений о лицензии для ручного выбора</label>
      <label>Адрес<input data-url autocomplete="off" type="url" maxlength="320"></label>
      <label>API-ключ, если нужен · защищён Android Keystore<input data-token autocomplete="off" type="password" maxlength="200"></label>
      <label>Импорт JSON или изображение QR<input data-file type="file" accept=".json,application/json,image/png,image/jpeg"></label>
      <button type="button" class="small-btn gold" data-add>Проверить и подключить</button>
      <details><summary>Перенос через аккаунт</summary>
      <p>Передать через синхронизацию только список включённых Public Domain Movies и Cinemeta и их приоритеты. На другом устройстве подтвердите каждое подключение. Частные адреса и ключи остаются здесь.</p>
      <button type="button" class="small-btn" data-publish>Сохранить список в профиле</button>
      <button type="button" class="small-btn" data-receive>Показать список профиля</button></details>
      <p role="status"></p><div data-list></div><div data-results></div></details>`;
    const el=s=>root.querySelector(s),url=el('[data-url]'),token=el('[data-token]'),status=el('[role=status]'),results=el('[data-results]');
    const parser=el('[data-parser]'),manual=el('[data-manual]');
    function describe(){
      const local=['torsearch','search'].includes(parser.value);
      el('[data-review]').hidden=!!parser.value;
      token.disabled=local;
      el('[data-hint]').textContent=parser.value?
        'Укажите базовый адрес. Для проверки будет отправлен поисковый запрос. Результаты по названию проверяйте перед запуском.':
        'Укажите HTTPS-адрес manifest.json или Torznab /api.';
    }
    parser.onchange=()=>{
      token.value='';manual.checked=false;
      url.value=['torsearch','search'].includes(parser.value)?'http://127.0.0.1:8090':'';
      describe();
    };
    let job;
    url.addEventListener('input',()=>{token.value=''});
    signal.addEventListener('abort',()=>{token.value='';job?.abort()},{once:true});
    async function run(fn){
      job?.abort();const ctl=job=new AbortController(),abort=()=>ctl.abort(),timer=setTimeout(abort,10000);
      signal.addEventListener('abort',abort,{once:true});results.replaceChildren();status.textContent='Проверяю…';
      try{await fn(ctl.signal)}catch{if(valid()&&job===ctl)status.textContent='Проверьте HTTPS, формат, ключ и доступ для приложения (CORS).'}
      finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
    }
    function save(items){
      if(!valid()||items.length>32||JSON.stringify(items).length>65536||!b16Save(key(),items))throw Error('Storage');
      snapshot=null;b109InvalidateProviders();draw();
    }
    el('[data-publish]').onclick=()=>{
      if(!valid()||!organizerOwner()||loadCloudRecoverySession()){status.textContent='Сначала войдите в профиль.';return}
      const list=read();
      state.openProviderSelection=publicUrls.map(u=>{
        const item=list.find(p=>p.url===u&&p.enabled);
        return item?String(priority(item)+1):'0';
      }).join('');
      try{saveState({origin:SYNC_ORIGINS.LOCAL});status.textContent='Список сохранён. Проверьте статус синхронизации.'}
      catch{status.textContent='Не удалось сохранить список.'}
    };
    el('[data-receive]').onclick=()=>{
      job?.abort();results.replaceChildren();
      const saved=state.openProviderSelection;
      if(!valid()||!organizerOwner()||typeof saved!=='string'||!/^([012]){2}$/.test(saved)){status.textContent='Нет списка в профиле.';return}
      status.textContent='Подключить выбранные каталоги';
      publicUrls.forEach((u,i)=>{
        if(saved[i]!=='0')button(results,'Подключить · '+(i?'Cinemeta':'Public Domain Movies'),()=>{
          token.value='';add(u,Number(saved[i])-1);
        });
      });
      if(saved==='00')status.textContent='Список пуст.';
    };
    function add(raw,imported,kind='',review=false,fallback=false){
      run(async sig=>{
        const secret=token.value.trim();token.value='';
        const p=await inspect(raw,sig,secret,kind,el('[data-query]').value.trim());
        if(review)p.manual=true;
        if(secret&&!bridge){status.textContent='Защищённое хранилище недоступно.';return}
        if(!valid()||sig.aborted)return;
        const items=read(),old=items.find(a=>a.url===p.url);
        if(old&&old.id!==p.id)throw Error('Changed provider');
        if(!old&&items.length>=32){status.textContent='Подключено максимум 32 поставщика.';return}
        p.priority=imported??old?.priority??0;
        if(p.url===publicUrls[1])p.searchFallback=fallback||old?.searchFallback===true;
        if(p.feed&&secret){
          p.sealed=await vault('seal',p.url,secret);
          if(!valid()||sig.aborted)return;
        }
        const anchor=document.activeElement;
        save([...items.filter(a=>a.url!==p.url),p]);url.value='';
        if(anchor?.hidden&&root.contains(anchor))el('[data-list] article:last-child button')?.focus();
        status.textContent=p.name+' · подключён'+(p.parser?' · ответов при проверке: '+p.probeCount:'');
      });
    }
    el('[data-jacred]').onclick=()=>{token.value='';add(jacred,undefined,'jackett',true)};
    el('[data-torrentio]').onclick=()=>{token.value='';add(torrentio,undefined,'',true)};
    el('[data-cine]').onclick=()=>{token.value='';add(publicUrls[1],undefined,'',false,true)};
    el('[data-preset]').onclick=()=>{token.value='';add(preset)};
    el('[data-add]').onclick=()=>add(url.value.trim(),undefined,parser.value,manual.checked);
    el('[data-file]').onchange=async e=>{
      const f=e.target.files[0];token.value='';url.value='';
      try{
        let value,kind=parser.value;
        if(f.type.startsWith('image/')){
          if(f.size>1000000||!['image/png','image/jpeg'].includes(f.type))throw Error();
          const bitmap=await createImageBitmap(f);
          try{
            if(window.BarcodeDetector){
              try{const [qr]=await new BarcodeDetector({formats:['qr_code']}).detect(bitmap);value=qr?.rawValue}catch{}
            }
            if(!value){
              const scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height));
              const canvas=document.createElement('canvas');
              canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
              const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
              const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
              value=providerQR(pixels.data,pixels.width,pixels.height)?.data;
            }
          }finally{bitmap.close()}
        }else{if(f.size>4096)throw Error();const config=JSON.parse(await f.text());value=config.url;kind=config.parser||''}
        if(valid()){url.value=kind?parserAddress(value,kind):endpoint(value);parser.value=kind;describe();status.textContent='Проверьте адрес и подтвердите подключение.'}
      }catch{status.textContent='Не удалось прочитать файл. Используйте JSON с полем url.'}
    };
    function button(container,text,action){
      const b=document.createElement('button');b.className='small-btn';b.type='button';b.textContent=text;b.onclick=action;container.append(b);
    }
    function browse(p,c,skip=0,query=''){
      run(async sig=>{
        const extra=[query?'search='+encodeURIComponent(query):'',skip?'skip='+skip:''].filter(Boolean).join('&');
        const {metas}=await resource(p,'catalog/'+c.type+'/'+c.id+(extra?'/'+extra:''),sig);
        if(!Array.isArray(metas)||!valid()||sig.aborted)return;
        const movies=new Map(Object.entries(index.aliases).map(([id,a])=>[a[1],id]));
        const series=new Map(Object.entries(index.series).map(([id,v])=>[v.maze,id]));
        const seen=new Set(),matches=[];
        for(const m of metas.slice(0,1000)){
          if(m?.type!==c.type||!/^tt\d{5,10}$/.test(m.id)||seen.has(m.id))continue;
          seen.add(m.id);
          if(c.type==='movie'){
            const id=movies.get(m.id);
            if(id)matches.push({id,m});
          }else if(query&&matches.length<5&&Object.values(index.series).some(v=>v.name.toLowerCase()===clean(m.name).toLowerCase())){
            const candidate=Object.values(index.series).find(v=>v.name.toLowerCase()===clean(m.name).toLowerCase());
            const mapped=index.seriesImdb?.[candidate.maze];
            const show=mapped?{id:candidate.maze,externals:{imdb:mapped}}:await get('https://api.tvmaze.com/shows/'+candidate.maze,sig).catch(()=>null);
            const id=series.get(show?.id);
            if(id&&show.externals?.imdb===m.id)matches.push({id,m});
          }
        }
        if(!valid()||sig.aborted)return;
        let offset=0;
        function page(){
          results.replaceChildren();
          const move=n=>{offset=n;page();results.querySelector('button')?.focus()};
          if(offset)button(results,'Назад',()=>move(offset-40));
          else if(skip)button(results,'К началу',()=>browse(p,c,0,query));
          for(const {m,id} of matches.slice(offset,offset+40)){
            button(results,clean(m.name)||m.id,()=>{closeModal();openTmdbDetail(c.type==='movie'?'movie':'tv',id,{b160Indexed:true})});
          }
          if(offset+40<matches.length)button(results,'Ещё',()=>move(offset+40));
          else if(c.skip&&metas.length&&skip<10000)button(results,'Следующая страница',()=>browse(p,c,skip+metas.length,query));
          status.textContent='Точные совпадения · '+matches.length+' из '+metas.length+' · ID TVmaze (CC BY-SA)';
        }
        page();
      });
    }
    function draw(){
      const list=el('[data-list]');list.replaceChildren();
      const items=read();
      el('[data-cine]').hidden=items.some(p=>p.searchFallback&&p.enabled);
      for(const [selector,address] of [['[data-jacred]',jacred],['[data-torrentio]',torrentio]]){
        el(selector).hidden=items.some(p=>p.url===address);
      }
      for(const p of items){
        const row=document.createElement('article'),title=document.createElement('p');
        title.textContent=[p.name,p.searchFallback&&'Резервный поиск',new URL(p.url).hostname,p.types.map(t=>t==='movie'?'Фильмы':'Сериалы').join(', '),
          p.parser?'Ручная проверка раздач':p.feed?(p.queryOnly?'Torznab · по названию':'Torznab · TMDB'):[p.stream&&'stream',p.meta&&'meta',p.catalogs.length&&'catalog'].filter(Boolean).join(' · '),
          p.locked&&(p.sealed?'Android Keystore':'Введите ключ заново')].filter(Boolean).join(' · ');
        row.append(title);list.append(row);
        const update=patch=>{
          if(!valid())return;job?.abort();results.replaceChildren();
          try{
            save(read().flatMap(x=>x.url!==p.url?[x]:patch?[{...x,...patch}]:[]));
            if(p.url===preset&&patch?.priority!=null){state.openCinemaPriority=patch.priority;saveState({origin:SYNC_ORIGINS.LOCAL});draw()}
            status.textContent='Сохранено';el('summary').focus();
          }catch{status.textContent='Не удалось сохранить.'}
        };
        button(row,p.enabled?'Отключить':'Включить',()=>update({enabled:!p.enabled}));
        button(row,priority(p)?'Приоритет высокий':'Приоритет обычный',()=>update({priority:priority(p)?0:1}));
        button(row,'Обновить',()=>{parser.value=p.parser;manual.checked=p.manual;describe();url.value=p.url;token.value='';if(p.locked)token.focus();else add(p.url,undefined,p.parser,p.manual)});
        button(row,'Удалить',()=>update(null));
        if(p.enabled)for(const c of p.catalogs.filter(c=>c.type==='movie'||c.search)){
          button(row,(c.type==='movie'?'Каталог':'Сериалы')+' · '+c.id,()=>{
            const q=el('[data-query]').value.trim();
            if(c.type==='series'&&!q){status.textContent='Введите название сериала.';el('[data-query]').focus();return}
            browse(p,c,0,c.search?q:'');
          });
        }
      }
    }
    draw();
  }
  return {mount,active,inspect,cinemaEnabled,cinemaSearch,cinemaDetail,
    clear(){cache.clear();identities.clear();cinemaCards.clear();snapshot=null}};
}
