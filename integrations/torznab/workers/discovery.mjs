const HASH = /^[0-9a-f]{40}$/i;
const FILE = /\.(mp4|m4v|webm|mkv)$/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const ARCHIVE = 'https://archive.org/metadata/';
async function body(response, limit) {
  if (!response.ok || !response.body) throw Error('Unavailable response');
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8',{fatal:true});
  let text = '', size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw Error('Oversized response');
      text += decoder.decode(value,{stream:true});
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function upstream(fetcher, url, format, limit, signal) {
  return body(await fetcher(url,{
    // Workerd supports manual redirects. A 3xx is rejected by body() before it can be followed.
    redirect:'manual', signal,
    headers:{Accept:format,'User-Agent':'Watchlist/150 (open film catalogue lookup)'},
  }),limit);
}

function statements(entity, property) {
  return (entity?.claims?.[property] ?? []).flatMap(row => {
    const value = row?.mainsnak?.datavalue?.value;
    return row?.rank !== 'deprecated' && typeof value === 'string' ? [value] : [];
  });
}

function archiveRights(url) {
  if (['http://creativecommons.org/licenses/publicdomain/','https://creativecommons.org/publicdomain/mark/1.0/','http://creativecommons.org/publicdomain/mark/1.0/'].includes(url)) return 'Public Domain';
  if (url === 'https://creativecommons.org/publicdomain/zero/1.0/') return 'CC0 1.0';
  if (typeof url !== 'string') return '';
  const match = /^https?:\/\/creativecommons\.org\/licenses\/(by|by-sa)\/([1-4]\.0)(?:\/[a-z]{2})?\/?$/.exec(url);
  return match ? 'CC '+match[1].toUpperCase()+' '+match[2] : '';
}

async function archiveLookup(provider,target,fetcher,signal) {
  if (target.kind !== 'movie') return [];
  const tmdb = String(target.tmdbId);
  async function get(url,params) {
    const endpoint = new URL(url);
    if (params) endpoint.search = new URLSearchParams({...params,format:'json'});
    return JSON.parse(await upstream(fetcher,endpoint,'application/json',1024*1024,signal));
  }
  const search = await get(WIKIDATA,{action:'query',list:'search',srnamespace:'0',srlimit:'4',srsearch:'haswbstatement:P4947='+tmdb});
  const ids = search.query.search.slice(0,4).map(row=>row.title).filter(id=>/^Q[1-9]\d{0,15}$/.test(id));
  if (!ids.length) return [];
  const found = await get(WIKIDATA,{action:'wbgetentities',ids:ids.join('|'),props:'claims'});
  const exact = Object.entries(found.entities).filter(([id,row])=>ids.includes(id)&&row.id===id&&statements(row,'P4947').includes(tmdb));
  if (exact.length !== 1) return [];
  const items = new Set(statements(exact[0][1],'P724').filter(id=>ID.test(id)));
  const multiple=items.size>1;
  const title=String(provider.originalTitle||'').trim().toLowerCase();
  const year=String(provider.year||'');
  // Different editions on the same entity require an independent title/year check.
  // Never send the device's title or year to either service.
  const slug=value=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
  const candidates=multiple?[...items].filter(id=>title&&slug(title)&&/^(18|19|20|21)\d{2}$/.test(year)
    &&[slug(title)+year,slug(title)].includes(slug(id))).slice(0,3):[...items];
  const releases=await Promise.allSettled(candidates.map(async id=>{
    const {metadata:m,files}=await get(ARCHIVE+id);
    if(multiple&&(typeof m?.title!=='string'||m.title.trim().toLowerCase()!==title||
        String(m.year||m.date||'').slice(0,4)!==year))return [];
    const rows=archiveRelease(id,m,files,provider,target);
    if(multiple)for(const row of rows)row.title=(row.title+' · '+id).slice(0,160);
    return rows;
  }));
  if(signal?.aborted||releases.length&&releases.every(r=>r.status==='rejected'))throw Error('Archive unavailable');
  return releases.flatMap(r=>r.status==='fulfilled'?r.value:[]);
}

function archiveRelease(id,m,files,provider,target) {
  const rights = archiveRights(m?.licenseurl);
  const collections = typeof m?.collection === 'string' ? [m.collection] : m?.collection;
  if (/\bpart\s+(?:[ivxl]+|\d+)\b/i.test(m?.title)||m?.identifier !== id || m.mediatype !== 'movies' || !rights || typeof m.title !== 'string' || !m.title.trim()
      || !Array.isArray(collections) || !collections.some(c=>provider.collections.includes(c)) || !Array.isArray(files)) return [];
  const hashes = new Set(files.filter(f=>f?.source==='metadata'&&f.format==='Archive BitTorrent'&&f.name===id+'_archive.torrent'
    && typeof f.btih==='string'&&HASH.test(f.btih)).map(f=>f.btih.toLowerCase()));
  const playable = files.some(f=>{
    if (!f || [true,'true'].includes(f.private) || !['original','derivative'].includes(f.source)
        || typeof f.name !== 'string' || !FILE.test(f.name)) return false;
    return [id,id+'.ia',id+'_512kb'].includes(f.name.slice(0,f.name.lastIndexOf('.')));
  });
  return hashes.size === 1 && playable ? [
    {target,hash:[...hashes][0],title:m.title.slice(0,160),rights,metadataPending:true,publicTracker:'internet-archive'}
  ] : [];
}


// APK adapters are compiled in. No executable code, credentials or URLs from a catalogue.
function nativeProviders() {
  const cooldown=new Map();
  const adapters = new Map([['archive',archiveLookup]]);
  const specs = [{id:'archive-direct',name:'Internet Archive',adapter:'archive',collections:['prelinger','feature_films']}];
  return Object.freeze(specs.map(spec=>Object.freeze({
    id:spec.id,name:spec.name,adapter:'direct',endpoint:'direct:'+spec.id,
    async lookup(target,signal,fetcher=globalThis.fetch) {
      if(target.kind!=='movie'||target.mediaType!=='movie'||!/^[1-9]\d{0,8}$/.test(String(target.tmdbId)))return [];
      const safe={kind:'movie',mediaType:'movie',tmdbId:Number(target.tmdbId)};
      const request=(endpoint,options)=>{
        const url=new URL(endpoint);
        if(url.origin==='https://www.wikidata.org'&&url.pathname==='/w/api.php')url.searchParams.set('origin','*');
        else if(url.origin!=='https://archive.org'||!url.pathname.startsWith('/metadata/'))throw Error('Unknown origin');
        if(cooldown.get(url.origin)>Date.now())throw Error('Rate limited');
        return fetcher(url.href,{signal:options.signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',
          headers:{Accept:'application/json'}}).then(response=>{
          if(response.status===429){
            const delay=Number(response.headers.get('Retry-After'))||60;
            cooldown.set(url.origin,Date.now()+Math.max(1,Math.min(3600,delay))*1000);
          }
          return response;
        });
      };
      return adapters.get(spec.adapter)({...spec,originalTitle:target.originalTitle||target.title,year:target.year},safe,request,signal);
    }
  })));
}

export {HASH,FILE,ID,body,upstream,archiveLookup,nativeProviders};
