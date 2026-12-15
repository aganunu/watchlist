// Included only in the native build, inside the existing discovery closure.
function createProviderManager(index){
  const preset='https://caching.stremio.net/publicdomainmovies.now.sh/manifest.json';
  const presetId='org.stremio.pubdomainmovies';
  const options={redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'};
  const key=()=>'watchlist_staging_provider_manager:'+b25Owner();
  const keys=new Map(),cache=new Map();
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
    const url=endpoint(p.url),feed=url.endsWith('/api');
    const supported=types.filter(t=>p.types?.includes(t));
    if(!supported.length||!clean(p.id))throw Error('Invalid declaration');
    return {url,id:clean(p.id),name:clean(p.name)||new URL(url).hostname,types:supported,feed,
      queryOnly:!!p.queryOnly,locked:feed&&!!p.locked,enabled:p.enabled!==false,priority:p.priority===1?1:0,
      stream:!!p.stream,meta:!!p.meta,catalogs:(Array.isArray(p.catalogs)?p.catalogs:[]).filter(c=>types.includes(c?.type)&&ID.test(c.id)).slice(0,8).map(({id,type})=>({id,type}))};
  }
  function read(){
    const items=b16Load(key(),[]),list=[];
    for(const item of Array.isArray(items)?items.slice(0,4):[])try{list.push(normalize(item))}catch{}
    return list;
  }
  function priority(p){return p.url===preset&&[0,1].includes(state.openCinemaPriority)?state.openCinemaPriority:p.priority}
  async function get(url,signal,token,xml=false){
    const res=await fetch(url,{...options,signal,headers:{Accept:xml?'application/xml':'application/json',...(token?{'X-Api-Key':token}:{})}});
    const text=await body(res,xml?262144:1048576);
    if(!xml)return JSON.parse(text);
    if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('XML');
    const doc=new DOMParser().parseFromString(text,'application/xml');
    if(doc.documentElement.localName!=='caps'||doc.querySelector('parsererror,error'))throw Error('Invalid caps');
    return doc;
  }
  async function inspect(raw,signal,token){
    const url=endpoint(raw);
    if(url.endsWith('/api')){
      const doc=await get(url+'?t=caps',signal,token,true);
      const nodes=['movie-search','tv-search'].map(k=>doc.querySelector('searching > '+k+'[available="yes"]'));
      return normalize({url,id:'torznab',name:doc.querySelector('server')?.getAttribute('title'),locked:!!token,
        types:types.filter((t,i)=>nodes[i]),queryOnly:nodes.some(n=>n&&!n.getAttribute('supportedParams')?.split(',').includes('tmdbid'))});
    }
    const m=await get(url,signal);
    if(!Array.isArray(m.resources)||!Array.isArray(m.types)||!ID.test(m.id)||m.behaviorHints?.configurationRequired||
       url===preset&&m.id!==presetId)throw Error('Invalid manifest');
    const supports=k=>m.resources.some(r=>r===k||r?.name===k);
    if(!['stream','meta','catalog'].some(supports))throw Error('Resources');
    return normalize({url,id:m.id,name:m.name,types:m.types,stream:supports('stream'),meta:supports('meta'),catalogs:supports('catalog')?m.catalogs:[]});
  }
  const resource=(p,path,signal)=>get(new URL(path+'.json',p.url),signal);
  async function resolve(p,t,signal){
    const series=t.kind==='episode',type=series?'series':'movie';
    if(!p.types.includes(type)||!B25Catalog.identity(t))return [];
    let imdb=series?null:index.aliases[t.tmdbId]?.[1];
    const maze=series&&index.series[t.tmdbId]?.maze;
    if(maze&&Number.isSafeInteger(maze))imdb=(await get('https://api.tvmaze.com/shows/'+maze,signal))?.externals?.imdb;
    imdb=imdb||t.imdbId;
    if(!/^tt\d{5,10}$/.test(imdb))return [];
    const video=imdb+(series?':'+t.seasonNumber+':'+t.episodeNumber:'');
    if(p.meta){
      const {meta}=await resource(p,'meta/'+type+'/'+imdb,signal);
      if(meta?.id!==imdb||meta.type!==type||series&&(!Array.isArray(meta.videos)||!meta.videos.some(v=>v.id===video&&v.season===t.seasonNumber&&v.episode===t.episodeNumber)))return [];
    }
    const {streams}=await resource(p,'stream/'+type+'/'+video,signal);
    if(!Array.isArray(streams)||streams.length>100)throw Error('Streams');
    const result=[];
    for(const s of streams){
      if(!s||s.externalUrl||s.ytId||s.behaviorHints?.proxyHeaders||s.behaviorHints?.notWebReady||s.id&&s.id!==video)continue;
      const rights=p.url===preset&&p.id===presetId?'Public Domain':s.license;
      if(typeof rights!=='string'||!RIGHTS.test(rights))continue;
      const title=clean(s.name)||clean(t.title)||p.name,quality=Number(title.match(/\b(360|480|720|1080|1440|2160)p?\b/i)?.[1])||null;
      if(typeof s.infoHash==='string'&&HASH.test(s.infoHash)&&!s.url){
        result.push({target:t,hash:s.infoHash.toLowerCase(),title,rights,metadataPending:true,quality});
      }else if(!s.infoHash&&typeof s.url==='string'){
        const u=new URL(s.url,p.url),ext=u.pathname.split('.').pop().toLowerCase();
        if(u.origin!==new URL(p.url).origin||u.username||u.password||u.hash||u.search||!['mp4','m3u8','webm'].includes(ext))continue;
        const row=B24Online.row({url:u.href,format:ext==='m3u8'?'hls':ext,label:title,quality:quality?quality+'p':'',attribution:rights},p.name);
        if(row)result.push(row);
      }
    }
    return result;
  }
  function active(){
    const current=b25Owner(),list=read(),stamp=JSON.stringify([current,list,state.openCinemaPriority]);
    if(snapshot===stamp)return providers;
    if(owner!==current)keys.clear();
    snapshot=stamp;owner=current;cache.clear();
    providers=list.filter(p=>p.enabled&&(p.feed||p.stream)&&(!p.locked||keys.has(p.url))).sort((a,b)=>priority(b)-priority(a)).map((p,i)=>{
      const entry={...p,endpoint:p.url,id:'extension-'+i,adapter:'extension',preferred:priority(p)};
      entry.lookup=async(t,signal)=>{
        if(!active().includes(entry)||!p.types.includes(t.kind==='episode'?'series':'movie'))return [];
        if(p.feed){
          const token=keys.get(p.url);
          return nativeFeed(entry,t,signal,(url,opts)=>fetch(url,{...opts,cache:'no-store',headers:{...opts.headers,...(token?{'X-Api-Key':token}:{})}}));
        }
        const k=JSON.stringify([p.url,B25Catalog.identity(t)]),prior=cache.get(k);
        if(prior?.until>Date.now())return prior.value;
        const value=await resolve(p,t,signal);
        if(!active().includes(entry)||signal?.aborted)throw Error('Cancelled');
        if(cache.size>=8)cache.delete(cache.keys().next().value);
        cache.set(k,{until:Date.now()+15000,value});
        return value;
      };
      return entry;
    });
    return providers;
  }
  function mount(root,signal){
    active();
    const account=b25Owner();
    const valid=()=>!signal.aborted&&root.isConnected&&account===b25Owner();
    root.innerHTML=`<details><summary>Поставщики · Stremio и Torznab</summary>
      <p class="b16-muted">Подключайте только доверенные каталоги с правом распространения. Они получат запросы о выбранных произведениях. Адреса остаются на устройстве.</p>
      <button type="button" class="small-btn" data-preset>Подключить Public Domain Movies</button>
      <label>HTTPS · manifest.json или Torznab /api<input data-url autocomplete="off" type="url" maxlength="320"></label>
      <label>Ключ Torznab, если нужен · только до выхода<input data-token autocomplete="off" type="password" maxlength="200"></label>
      <label>Импорт JSON или изображение QR<input data-file type="file" accept=".json,application/json,image/png,image/jpeg"></label>
      <button type="button" class="small-btn gold" data-add>Проверить и подключить</button>
      <p role="status"></p><div data-list></div><div data-results></div></details>`;
    const el=s=>root.querySelector(s),url=el('[data-url]'),token=el('[data-token]'),status=el('[role=status]'),results=el('[data-results]');
    let job;
    async function run(fn){
      job?.abort();const ctl=job=new AbortController(),abort=()=>ctl.abort(),timer=setTimeout(abort,10000);
      signal.addEventListener('abort',abort,{once:true});results.replaceChildren();status.textContent='Проверяю…';
      try{await fn(ctl.signal)}catch{if(valid()&&job===ctl)status.textContent='Проверьте HTTPS, формат, ключ и доступ для приложения (CORS).'}
      finally{clearTimeout(timer);signal.removeEventListener('abort',abort)}
    }
    function save(items){
      if(!valid()||items.length>4||!b16Save(key(),items))throw Error('Storage');
      snapshot=null;b109InvalidateProviders();draw();
    }
    function add(raw){
      run(async sig=>{
        const secret=token.value.trim();token.value='';
        const p=await inspect(raw,sig,secret);
        if(!valid()||sig.aborted)return;
        const items=read(),old=items.find(a=>a.url===p.url);
        if(old&&old.id!==p.id)throw Error('Changed provider');
        if(!old&&items.length>=4){status.textContent='Подключено максимум 4 поставщика.';return}
        p.priority=old?.priority||0;
        if(p.feed&&secret)keys.set(p.url,secret);
        save([...items.filter(a=>a.url!==p.url),p]);url.value='';
        status.textContent=p.name+' · подключён';
      });
    }
    el('[data-preset]').onclick=()=>{token.value='';add(preset)};
    el('[data-add]').onclick=()=>add(url.value.trim());
    el('[data-file]').onchange=async e=>{
      const f=e.target.files[0];token.value='';url.value='';
      try{
        let value;
        if(f.type.startsWith('image/')){
          if(!window.BarcodeDetector||f.size>1000000)throw Error();
          const [qr]=await new BarcodeDetector({formats:['qr_code']}).detect(f);value=qr.rawValue;
        }else{if(f.size>4096)throw Error();value=JSON.parse(await f.text()).url}
        if(valid()){url.value=endpoint(value);status.textContent='Проверьте адрес и подтвердите подключение.'}
      }catch{status.textContent='Не удалось прочитать файл. Используйте JSON с полем url.'}
    };
    function button(container,text,action){
      const b=document.createElement('button');b.className='small-btn';b.type='button';b.textContent=text;b.onclick=action;container.append(b);
    }
    function browse(p,c){
      run(async sig=>{
        const {metas}=await resource(p,'catalog/'+c.type+'/'+c.id,sig);
        const movies=new Map(Object.entries(index.aliases).map(([id,a])=>[a[1],id]));
        if(!valid()||sig.aborted)return;
        const seen=new Set();
        for(const m of metas.slice(0,1000)){
          if(m?.type!==c.type||!/^tt\d{5,10}$/.test(m.id)||seen.has(m.id))continue;
          const id=c.type==='movie'?movies.get(m.id):null;
          if(!id)continue;
          seen.add(m.id);
          button(results,clean(m.name)||m.id,()=>{closeModal();openTmdbDetail('movie',id,{b160Indexed:true})});
          if(seen.size===60)break;
        }
        status.textContent='Точные совпадения · '+seen.size;
      });
    }
    function draw(){
      const list=el('[data-list]');list.replaceChildren();
      for(const p of read()){
        const row=document.createElement('article'),title=document.createElement('p');
        title.textContent=[p.name,new URL(p.url).hostname,p.types.map(t=>t==='movie'?'Фильмы':'Сериалы').join(', '),
          p.feed?(p.queryOnly?'Torznab · по названию':'Torznab · TMDB'):[p.stream&&'stream',p.meta&&'meta',p.catalogs.length&&'catalog'].filter(Boolean).join(' · '),
          p.locked&&!keys.has(p.url)&&'Введите ключ заново'].filter(Boolean).join(' · ');
        row.append(title);list.append(row);
        const update=patch=>{
          if(!valid())return;job?.abort();results.replaceChildren();
          try{
            save(read().flatMap(x=>x.url!==p.url?[x]:patch?[{...x,...patch}]:[]));
            if(!patch||patch.enabled===false)keys.delete(p.url);
            if(p.url===preset&&patch?.priority!=null){state.openCinemaPriority=patch.priority;saveState({origin:SYNC_ORIGINS.LOCAL});draw()}
            status.textContent='Сохранено';el('summary').focus();
          }catch{status.textContent='Не удалось сохранить.'}
        };
        button(row,p.enabled?'Отключить':'Включить',()=>update({enabled:!p.enabled}));
        button(row,priority(p)?'Приоритет высокий':'Приоритет обычный',()=>update({priority:priority(p)?0:1}));
        button(row,'Обновить',()=>{url.value=p.url;token.value='';if(p.locked)token.focus();else add(p.url)});
        button(row,'Удалить',()=>update(null));
        if(p.enabled)for(const c of p.catalogs.filter(c=>c.type==='movie'))button(row,'Каталог · '+c.id,()=>browse(p,c));
      }
    }
    draw();
  }
  return {mount,active,inspect,clear(){keys.clear();cache.clear();snapshot=null}};
}
