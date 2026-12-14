import { SaxesParser } from 'saxes';

const MAX = 256 * 1024;
const MAX_REGISTRY = 530 * 1024;
import {findReleases,exactTarget,noControls,ID,body,upstream,archiveLookup} from './discovery.mjs';
const PATH = /^\/torznab\/v1\/(?:(movie)\/([1-9]\d{0,8})|(tv)\/([1-9]\d{0,8})\/([1-9]\d{0,3})\/([1-9]\d{0,3}))\.json$/;

const HINTS = new Set(['title', 'originalTitle', 'episodeTitle', 'year']);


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
