import { SaxesParser } from 'saxes';

const MAX = 256 * 1024;
const MAX_REGISTRY = 530 * 1024;
const HASH = /^[0-9a-f]{40}$/i;
const FILE = /\.(mp4|m4v|webm|mkv)$/i;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const PATH = /^\/torznab\/v1\/(?:(movie)\/([1-9]\d{0,8})|(tv)\/([1-9]\d{0,8})\/([1-9]\d{0,3})\/([1-9]\d{0,3}))\.json$/;
const RIGHTS = /^(?:CC0 1\.0|CC BY(?:-SA)? [1-4]\.0|Public Domain)$/i;
const WIKIDATA = 'https://www.wikidata.org/w/api.php';
const ARCHIVE = 'https://archive.org/metadata/';
const HINTS = new Set(['title', 'originalTitle', 'episodeTitle', 'year']);
const noControls = /^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/u;

function input(url) {
  const match = PATH.exec(url.pathname);
  if (!match || url.search.length > 2601) return null;
  const target = match[1]
    ? {kind:'movie',mediaType:'movie',tmdbId:Number(match[2])}
    : {kind:'episode',mediaType:'tv',tmdbId:Number(match[4]),seasonNumber:Number(match[5]),episodeNumber:Number(match[6])};
  const hints = Object.create(null);
  for (const [name, raw] of url.searchParams) {
    const value = raw.trim();
    if (!HINTS.has(name) || Object.hasOwn(hints,name) || value.length > 120 || !noControls.test(value)
        || (name === 'year' && !/^(?:18|19|20|21)\d{2}$/.test(value))) return null;
    hints[name] = value;
  }
  return {target,hints};
}

function providerList(env) {
  const rows = env.PROVIDERS;
  if (!Array.isArray(rows) || !rows.length || rows.length > 6) throw Error('Invalid providers');
  const ids = new Set();
  return rows.map(row => {
    if (!/^[a-zA-Z0-9_-]{1,32}$/.test(row.id) || ids.has(row.id)) throw Error('Invalid provider identifier');
    ids.add(row.id);
    if (row.adapter === 'archive') {
      if (!Array.isArray(row.collections) || !row.collections.length || row.collections.length > 8
          || row.collections.some(value => typeof value !== 'string' || !ID.test(value))) throw Error('Invalid collections');
      return row;
    }
    const url = new URL(row.url);
    const key = /^[A-Z][A-Z0-9_]{0,63}$/.test(row.keyEnv) ? env[row.keyEnv] : undefined;
    if ((row.adapter ?? 'torznab') !== 'torznab' || url.protocol !== 'https:' || url.username || url.password
        || url.search || url.hash || url.port || !/^[a-z0-9][a-z0-9.-]*\.[a-z][a-z0-9-]*$/.test(url.hostname)
        || /\.(localhost|local|internal|test|invalid)$/.test(url.hostname)
        || typeof key !== 'string' || !key || key.length > 256 || !Array.isArray(row.manifest ?? [])
        || (row.manifest?.length ?? 0) > 500) throw Error('Invalid index configuration');
    return {...row,url,key};
  });
}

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
  if (['http://creativecommons.org/licenses/publicdomain/','https://creativecommons.org/publicdomain/mark/1.0/'].includes(url)) return 'Public Domain';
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
  if (items.size !== 1) return [];
  const [id] = items;
  const {metadata:m,files} = await get(ARCHIVE+id);
  const rights = archiveRights(m?.licenseurl);
  const collections = typeof m?.collection === 'string' ? [m.collection] : m?.collection;
  if (m?.identifier !== id || m.mediatype !== 'movies' || !rights || typeof m.title !== 'string' || !m.title.trim()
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

function parseTorznab(text) {
  const rows = [], caps = Object.create(null);
  const parser = new SaxesParser({xmlns:true});
  let row, field, level=0;
  parser.on('doctype',()=>{throw Error('Document type is prohibited')});
  parser.on('opentag',tag=>{
    if (++level > 30 || tag.local==='error') throw Error('Invalid feed');
    const attr = name => tag.attributes[name]?.value ?? '';
    if (tag.local==='item' && !row && rows.length<500) row={level,attrs:Object.create(null),title:'',size:'',link:'',enclosure:''};
    else if (row && level===row.level+1) {
      if (tag.local==='attr') {
        const name = attr('name').toLowerCase(), value = attr('value');
        if (/^[a-z][a-z0-9]{0,30}$/.test(name) && Object.hasOwn(row.attrs,name) && row.attrs[name]!==value) row.conflicting=true;
        else if (/^[a-z][a-z0-9]{0,30}$/.test(name)) row.attrs[name]=value;
      } else if (tag.local==='enclosure') {
        row.enclosure=attr('url');
        if (!row.size) row.size=attr('length');
      } else if (['title','link','size'].includes(tag.local)) field=tag.local;
    } else if (['movie-search','tv-search'].includes(tag.local) && attr('available')==='yes') {
      caps[tag.local]=attr('supportedParams').toLowerCase().split(',').map(p=>p.trim());
    }
  });
  const capture = text => { if (row && field && level===row.level+1) row[field]=(row[field]+text).slice(0,8193) };
  parser.on('text',capture);parser.on('cdata',capture);
  parser.on('closetag',()=>{
    if (row && level===row.level) { if (!row.conflicting) rows.push(row);row=null }
    if (row && level===row.level+1) field=null;
    level--;
  });
  parser.write(text).close();
  return {rows,caps};
}

function magnetHash(value) {
  if (typeof value !== 'string' || !value.startsWith('magnet:?') || value.length>8192) return '';
  const link = new URL(value), keys = link.searchParams.getAll('xt');
  if (link.hash || link.host || link.pathname || keys.length!==1 || !/^urn:btih:/i.test(keys[0])) return '';
  const hash = keys[0].slice(9).toLowerCase();
  if (HASH.test(hash)) return hash;
  if (!/^[a-z2-7]{32}$/.test(hash)) return '';
  let bits=0, valueBits=0, output='';
  for (const char of hash) {
    valueBits=(valueBits<<5)|'abcdefghijklmnopqrstuvwxyz234567'.indexOf(char);bits+=5;
    if(bits>=8){bits-=8;output+=((valueBits>>bits)&255).toString(16).padStart(2,'0')}
  }
  return output;
}

const safeInt = (value,min=1) => Number.isSafeInteger(value)&&value>=min;
function labels(value) {
  const {size,quality,audio,codec,hdr} = value, out={};
  if (safeInt(size)) out.releaseBytes=size;
  if ([360,480,720,1080,1440,2160].includes(quality)) out.quality=quality;
  if (typeof audio==='string'&&audio.length<=80&&noControls.test(audio)) out.audio=audio;
  const codecs={avc:'H.264',h264:'H.264',x264:'H.264',hevc:'HEVC',h265:'HEVC',x265:'HEVC',av1:'AV1',vp9:'VP9',mpeg2:'MPEG-2'};
  const ranges={sdr:'SDR',hdr:'HDR',hdr10:'HDR10','hdr10+':'HDR10+',hlg:'HLG','dolby vision':'Dolby Vision'};
  const code=typeof codec==='string'?codec.trim().toLowerCase().replace(/[.-]/g,''):'';
  const range=typeof hdr==='string'?hdr.trim().toLowerCase():'';
  if (Object.hasOwn(codecs,code)) out.codec=codecs[code];
  if (Object.hasOwn(ranges,range)) out.hdr=ranges[range];
  return out;
}

function exactTarget(value,t) {
  return value?.mediaType===t.mediaType&&value.kind===t.kind&&value.tmdbId===t.tmdbId
    &&value.seasonNumber===t.seasonNumber&&value.episodeNumber===t.episodeNumber;
}
function findReleases(rows,provider,target,approved,hints) {
  const observed=new Map(), pending=new Map();
  for (const {attrs,title,link,enclosure,size} of rows) {
    if (attrs.infohash&&!HASH.test(attrs.infohash)) continue;
    const hashes=new Set([attrs.infohash?.toLowerCase(),...[attrs.magneturl,attrs.magnet,link,enclosure].map(magnetHash)].filter(Boolean));
    if (hashes.size!==1) continue;
    const [hash]=hashes, seeds=/^\d{1,9}$/.test(attrs.seeders)?Number(attrs.seeders):-1;
    observed.set(hash,Math.max(observed.get(hash)??-1,seeds));
    if (provider.openDiscovery !== true || attrs.tmdbid!==String(target.tmdbId) || attrs.mediatype?.toLowerCase()!==target.mediaType
        || !RIGHTS.test(attrs.license?.trim()??'')) continue;
    if (target.kind==='episode') {
      if (attrs.season!==String(target.seasonNumber)||(attrs.episode??attrs.ep)!==String(target.episodeNumber)) continue;
    } else if (['season','episode','ep'].some(key=>Object.hasOwn(attrs,key))||(hints.year&&attrs.year&&attrs.year!==hints.year)) continue;
    const quality=String(attrs.resolution??attrs.quality??'').replace(/p$/i,'');
    if (!pending.has(hash)) pending.set(hash,{target,hash,title:title.slice(0,160)||'Open release',rights:attrs.license.trim(),
      metadataPending:true,...labels({size:Number(attrs.size??size),quality:Number(quality),audio:attrs.audio,codec:attrs.codec,hdr:attrs.hdr})});
  }
  const exact=[];
  for (const item of approved) {
    const hash=String(item.hash).toLowerCase(), name=item.fileName;
    if (!observed.has(hash)||!safeInt(item.fileId)||item.fileId>2147483647||typeof name!=='string'||name.length>240
        || /[\\/]/.test(name)||!noControls.test(name)||!FILE.test(name)||typeof item.rights!=='string'||!item.rights.trim()) continue;
    exact.push({target,hash,fileId:item.fileId,fileName:name,title:String(item.title??name).slice(0,160),
      rights:item.rights.trim().slice(0,200),...(safeInt(item.length)?{length:item.length}:{}),...labels(item)});
    pending.delete(hash);
  }
  return [...exact,...pending.values()].map(row=>{
    const seed=observed.get(row.hash);
    return seed>=0 ? {...row,seeds:seed} : row;
  });
}

async function torznab(provider,params,fetcher,signal) {
  const url = new URL(provider.url);
  url.search = new URLSearchParams({...params,apikey:provider.key});
  return parseTorznab(await upstream(fetcher,url,'application/xml',MAX,signal));
}

async function torznabLookup(provider,target,hints,fetcher,signal) {
  const approved=(provider.manifest??[]).filter(row=>exactTarget(row?.target,target));
  if (!approved.length&&provider.openDiscovery!==true) return {entries:[],partial:false};
  const params=target.kind==='movie'?{t:'movie',limit:100}:{t:'tvsearch',limit:100,season:target.seasonNumber,ep:target.episodeNumber};
  const names=provider.nameSearch===true?[...new Set([hints.originalTitle,hints.title].filter(Boolean))]:[];
  let successful=false,partial=false;
  for (const query of [{tmdbid:target.tmdbId},...names.map(q=>({q}))]) {
    try {
      const {rows}=await torznab(provider,{...params,...query},fetcher,AbortSignal.any([signal,AbortSignal.timeout(names.length?2000:5500)]));
      successful=true;
      const entries=findReleases(rows,provider,target,approved,hints);
      if (entries.length) return {entries,partial};
    } catch { partial=true }
  }
  if (!successful) throw Error('Provider unavailable');
  return {entries:[],partial};
}

async function lookup(providers,request,fetcher) {
  const signal=AbortSignal.timeout(6500);
  const hits=await Promise.all(providers.map(async provider=>{
    try {
      if (request) {
        const {target,hints}=request;
        const result=provider.adapter==='archive'
          ? {entries:await archiveLookup(provider,target,fetcher,signal)}
          : await torznabLookup(provider,target,hints,fetcher,signal);
        return {id:provider.id,status:result.partial?'partial':'ok',entries:result.entries};
      }
      const caps=provider.adapter==='archive'?{'movie-search':['tmdbid']}:(await torznab(provider,{t:'caps'},fetcher,signal)).caps;
      const movie=caps['movie-search']?.includes('tmdbid')??false;
      const episode=['tmdbid','season','ep'].every(p=>caps['tv-search']?.includes(p));
      return {id:provider.id,status:movie||episode?'ready':'unsupported',movie,episode};
    } catch {return {id:provider.id,status:'unavailable'} }
  }));
  if (!request) return {version:1,entries:[],diagnostics:hits};
  if (hits.every(hit=>hit.status==='unavailable')) throw Error('Providers unavailable');
  const rows=new Map();
  for (const hit of hits) for (const row of hit.entries??[]) {
    const key=JSON.stringify([row.hash,row.fileId,row.fileName]);
    const old=rows.get(key);
    if (!old) rows.set(key,{...row,providers:[hit.id]});
    else if (!old.providers.includes(hit.id)) {
      old.providers.push(hit.id);
      if ((row.seeds??-1)>(old.seeds??-1)) old.seeds=row.seeds;
    }
  }
  const exact=new Set([...rows.values()].filter(row=>!row.metadataPending).map(row=>row.hash));
  const entries=[...rows.values()].filter(row=>!row.metadataPending||!exact.has(row.hash))
    .sort((a,b)=>Number(!!a.metadataPending)-Number(!!b.metadataPending)||(b.seeds??-1)-(a.seeds??-1)).slice(0,200);
  return {version:1,entries,diagnostics:hits.map(({id,status,entries})=>({id,status,count:entries?.length??0}))};
}

export async function handle(request,env,fetcher=(...args)=>globalThis.fetch(...args)) {
  const respond=(payload,status=200,cache='no-store')=>new Response(JSON.stringify(payload),{status,headers:{
    'Content-Type':'application/json','Cache-Control':cache,'X-Content-Type-Options':'nosniff',
    'Access-Control-Allow-Origin':env.APP_ORIGIN,'Vary':'Origin'
  }});
  const ip=request.headers.get('CF-Connecting-IP');
  const origin=request.headers.get('Origin');
  const allow=(env.ALLOWED_CLIENT_IPS??'').split(/[\s,]+/).filter(Boolean);
  if (!ip||!allow.includes(ip)||(origin!==null&&origin!==env.APP_ORIGIN)) return respond({error:'Forbidden'},403);
  if (request.method!=='GET') return respond({error:'Method not allowed'},405);
  const url=new URL(request.url);
  if (url.pathname==='/registry.json'&&!url.search) {
    try {
      const asset=await env.REGISTRY_ASSETS.fetch(new Request(url));
      const raw=await body(asset,MAX_REGISTRY);
      const envelope=JSON.parse(raw);
      if (envelope?.alg!=='ES256'||!envelope.keyId||!envelope.payload||!envelope.signature) throw Error('Invalid registry');
      return new Response(raw,{headers:{'Content-Type':'application/json','Cache-Control':'private, max-age=60',
        'X-Content-Type-Options':'nosniff','Access-Control-Allow-Origin':env.APP_ORIGIN,'Vary':'Origin'}});
    } catch {return respond({error:'Registry unavailable'},503)}
  }
  if (url.pathname==='/readyz'&&!url.search) return respond({ready:true});
  const health=url.pathname==='/torznab/v1/health.json'&&!url.search;
  const target=health?null:input(url);
  if (!health&&!target) return respond({error:'Not found'},404);
  try {
    const data=await lookup(providerList(env),target,fetcher);
    let bytes=JSON.stringify(data);
    while(new TextEncoder().encode(bytes).byteLength>MAX&&data.entries.length) {
      data.entries.splice(Math.max(0,data.entries.length-10));bytes=JSON.stringify(data);
    }
    return respond(data);
  } catch {return respond({error:'Provider unavailable'},502)}
}
export default { fetch(request,env){return handle(request,env)} };
