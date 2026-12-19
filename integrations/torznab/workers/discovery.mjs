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
  if (/^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/$/.test(url)) return 'CC0 1.0';
  if (typeof url !== 'string') return '';
  const match = /^https?:\/\/creativecommons\.org\/licenses\/(by|by-sa)\/([1-4]\.0)(?:\/[a-z]{2})?\/?$/.exec(url);
  return match ? 'CC '+match[1].toUpperCase()+' '+match[2] : '';
}

async function archiveLookup(provider,target,fetcher,signal) {
  if (target.kind !== 'movie') return [];
  const tmdb = String(target.tmdbId);
  const get=api(fetcher,signal);
  const linked=provider.index?.films?.[tmdb];
  if(linked?.length)return archiveItems(provider,target,get,linked);
  const search = await get(WIKIDATA,{format:'json',action:'query',list:'search',srnamespace:'0',srlimit:'4',srsearch:'haswbstatement:P4947='+tmdb});
  if(!search.query?.search)throw Error('Missing Wikidata search');
  const ids = search.query.search.slice(0,4).map(row=>row.title).filter(id=>/^Q[1-9]\d{0,15}$/.test(id));
  if (!ids.length) return [];
  const found = await get(WIKIDATA,{format:'json',action:'wbgetentities',ids:ids.join('|'),props:'claims'});
  const exact = Object.entries(found.entities).filter(([id,row])=>ids.includes(id)&&row.id===id&&statements(row,'P4947').includes(tmdb));
  if (exact.length !== 1) return [];
  return archiveItems(provider,target,get,statements(exact[0][1],'P724'));
}

async function archiveItems(provider,target,get,links) {
  const items=new Set(links.filter(id=>ID.test(id)));
  const multiple=items.size>1;
  const title=String(provider.originalTitle||'').trim().toLowerCase();
  const alias=provider.index?.aliases?.[target.tmdbId];
  const names=new Set([title,alias?.[0]].filter(x=>typeof x==='string'&&x.trim().length>=3).map(x=>x.trim().toLowerCase()));
  const year=String(provider.year||'');
  // Different editions on the same entity require an independent title/year check.
  // Never send the device's title or year to either service.
  const slug=value=>value.toLowerCase().replace(/[^a-z0-9]/g,'');
  const fits=id=>[...names].some(name=>slug(name)&&slug(id).includes(slug(name)));
  const candidates=multiple?[...items].filter(id=>names.size&&/^(18|19|20|21)\d{2}$/.test(year)
    &&!/(trailer|preview|sample|extract|clip|part\d)/i.test(id)).sort((a,b)=>Number(fits(b))-Number(fits(a))).slice(0,3):[...items];
  const releases=await Promise.allSettled(candidates.map(async id=>{
    const doc=await get(ARCHIVE+id),{metadata:m,files}=doc;
    const label=typeof m?.title==='string'?m.title.trim().toLowerCase():'';
    const yearLabel=label.match(/\s*\((\d{4})\)$/);
    if(yearLabel&&yearLabel[1]!==year&&multiple)return [];
    const base=yearLabel?label.slice(0,yearLabel.index):label;
    const imdb=String(m?.imdb||m?.imdb_id||'').match(/\btt\d{6,10}\b/)?.[0];
    if(alias&&imdb&&imdb!==alias[1])return [];
    const alternatives=[label,base,base.replace(/\s*\(complete(?: & clearer)?\)\s*$/,'')];
    const bilingual=base.match(/^([^()]+)\s*\(\s*([^()]+?)\s*\)$/);
    if(bilingual&&!/trailer|preview|snippet|excerpt|remix|sample|clip/i.test(label))alternatives.push(bilingual[2]);
    const matched=alternatives.find(x=>names.has(x));
    const published=String(m?.date||(Array.isArray(m?.year)?m.year[0]:m?.year)||'').match(/^(\d{4})(?:-|$)/)?.[1];
    if(multiple&&(!matched||(published||yearLabel?.[1])!==year))return [];
    const rows=archiveRelease(id,m,files,provider,target,null,matched);
    for(const row of rows)attachMirror(row,doc,id);
    if(multiple)for(const row of rows)row.title=(row.title+' · '+id).slice(0,160);
    return rows;
  }));
  if(releases.length&&releases.every(r=>r.status==='rejected'))throw Error('Archive unavailable');
  return releases.flatMap(r=>r.status==='fulfilled'?r.value:[]);
}

// Only a directly verified public item may supply an alternative. Never follow
// arbitrary links from a tracker, imported catalogue or item description.
function attachMirror(row,doc,id){
  if(!['Public Domain','CC0 1.0'].includes(row.rights)||doc.is_dark||doc.metadata['access-restricted-item']||
     !ID.test(id)||typeof doc.d1!=='string'||!/^(dn|ia)\d{5,9}\.(us|ca)\.archive\.org$/.test(doc.d1)||
     typeof doc.dir!=='string'||!/^\/\d{1,3}\/items\//.test(doc.dir)||doc.dir.split('/').length!==4||doc.dir.split('/')[3]!==id)return;
  const files=row.verifiedFiles?.filter(name=>/^[a-z0-9(][a-z0-9 _.,()'-]{1,230}\.mp4$/i.test(name));
  if(!files?.length)return;
  const file=files.find(v=>/_512kb\.mp4$/i.test(v))||files[0];
  row.archiveMirror='https://'+doc.d1+doc.dir+'/'+encodeURIComponent(file);
}

function archiveRelease(id,m,files,provider,target,verified=null,alias='') {
  const rights = archiveRights(m?.licenseurl);
  const collections = typeof m?.collection === 'string' ? [m.collection] : m?.collection;
  if (/\bpart\s+(?:[ivxl]+|\d+)\b/i.test(m?.title)||m?.identifier !== id || m.mediatype !== 'movies' || !rights || typeof m.title !== 'string' || !m.title.trim()
      || !Array.isArray(collections) || !collections.some(c=>provider.collections.includes(c)) || !Array.isArray(files)) return [];
  const hashes = new Set(files.filter(f=>f?.source==='metadata'&&f.format==='Archive BitTorrent'&&f.name===id+'_archive.torrent'
    && typeof f.btih==='string'&&HASH.test(f.btih)).map(f=>f.btih.toLowerCase()));
  const slug=v=>v.toLowerCase().replace(/[^a-z0-9]/g,'');
  const title=slug(m.title);
  const playable = verified || files.filter(f=>{
    if (!f || [true,'true'].includes(f.private) || !['original','derivative'].includes(f.source)
        || typeof f.name !== 'string' || !FILE.test(f.name)) return false;
    if(f.name.length>240||/[\\/\x00-\x1f]/.test(f.name)||/(trailer|preview|sample|excerpt|outtakes)/i.test(f.name))return false;
    const stem=f.name.slice(0,f.name.lastIndexOf('.'));
    const normalized=slug(stem.replace(/(?:[._ -](?:512kb|1080p|720p|ia))$/i,''));
    return [id,id+'.ia',id+'_512kb'].includes(stem)||
      slug(alias).length>=6&&normalized===slug(alias)||title.length>=6&&(normalized===title||normalized==='moviepowderpresents'+title);
  });
  return hashes.size === 1 && playable.length ? [
    {target,...(provider.id==='archive-direct'?{verifiedFiles:playable.map(f=>f.name).slice(0,20)}:{}),hash:[...hashes][0],title:m.title.slice(0,160),rights,metadataPending:true,publicTracker:'internet-archive'}
  ] : [];
}



// Resolve the series by database IDs first. Localized titles are never sent as queries.
function api(fetcher,signal) {
  return async function get(base,params) {
    const url=new URL(base);
    if(params)url.search=new URLSearchParams(params);
    return JSON.parse(await upstream(fetcher,url,'application/json',1024*1024,signal));
  }
}
async function classicTV(provider,target,fetcher,signal) {
  const get=api(fetcher,signal);
  const show=provider.index?.series?.[target.tmdbId];
  const entry=show?.episodes[target.seasonNumber+'x'+target.episodeNumber];
  if(entry&&(!provider.airDate||entry[1]===provider.airDate)){
    return classicRelease(provider,target,get,show,{season:target.seasonNumber,number:target.episodeNumber,name:entry[0],airdate:entry[1]});
  }
  const cached=provider.series.get(target.tmdbId);
  if(cached?.until>Date.now())return classicItems(provider,target,get,cached.name,cached.imdb);
  const tv=String(target.tmdbId);
  const search=await get(WIKIDATA,{format:'json',action:'query',list:'search',srnamespace:'0',srlimit:'4',srsearch:'haswbstatement:P4983='+tv});
  const ids=(search.query?.search||[]).map(x=>x.title).filter(id=>/^Q[1-9]\d{0,15}$/.test(id)).slice(0,4);
  if(!ids.length)return [];
  const data=await get(WIKIDATA,{format:'json',action:'wbgetentities',ids:ids.join('|'),props:'claims|labels',languages:'en'});
  const matches=Object.values(data.entities).filter(row=>ids.includes(row.id)&&statements(row,'P4983').includes(tv));
  if(matches.length!==1)return [];
  const name=matches[0].labels?.en?.value,imdb=statements(matches[0],'P345');
  if(!name||name.length>100||imdb.length!==1||!/^tt\d{6,10}$/.test(imdb[0]))return [];
  if(provider.series.size>=16)provider.series.delete(provider.series.keys().next().value);
  provider.series.set(target.tmdbId,{name,imdb,until:Date.now()+600000});
  return classicItems(provider,target,get,name,imdb);
}
async function classicItems(provider,target,get,name,imdb){
  if(!name||name.length>100||imdb.length!==1||!/^tt\d{6,10}$/.test(imdb[0]))return [];
  const s=target.seasonNumber,e=target.episodeNumber;
  const maze='https://api.tvmaze.com';
  const shows=(await get(maze+'/search/shows',{q:name})).map(x=>x.show).filter(x=>x?.externals?.imdb===imdb[0]&&Number.isSafeInteger(x.id));
  if(shows.length!==1)return [];
  const show=shows[0];
  const ep=await get(maze+'/shows/'+show.id+'/episodebynumber',{season:s,number:e});
  return classicRelease(provider,target,get,show,ep);
}
async function classicRelease(provider,target,get,show,ep){
  const s=target.seasonNumber,e=target.episodeNumber;
  const clean=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const series=clean(show.name).replace(/^the /,'');
  if(series.length<3||!/[a-z]/.test(series))return [];
  if(ep.season!==s||ep.number!==e||!ep.name||!ep.airdate||provider.airDate&&ep.airdate!==provider.airDate)return [];
  const episode=clean(ep.name);
  if(!episode||/^(episode|part) \d+$/.test(episode))return [];
  // A year-prefixed absolute number is safe only in season one, with a matching
  // series premiere year, first-season episode date and independently named file.
  const premiere=show.episodes?.['1x1']?.[1]?.slice(0,4);
  const numbered=s===1&&/^\d{4}$/.test(premiere)&&ep.airdate.slice(0,4)===premiere;
  const byNumber=value=>numbered&&[premiere+' '+series+' ep '+e,premiere+' '+series+' episode '+e].includes(clean(value));
  function exact(m){
    if(byNumber(m.title))return !m.date||String(m.date).slice(0,4)===premiere;
    const title=clean(m.title).replace(/^the /,'');
    if(!title.startsWith(series+' '))return false;
    const tail=title.slice(series.length+1).replace(/^hq | hq$/g,'');
    const code=tail.match(/^(?:s0*(\d+) *e|ep(?:isode)? *)0*(\d+) (.+)$/);
    if(code)return Number(code[1]||1)===s&&Number(code[2])===e&&code[3]===episode&&
      (!m.date||String(m.date).slice(0,10)===ep.airdate||String(m.date).slice(0,10)===ep.airdate.slice(0,4)+'-01-01'||(Number(String(m.date).slice(0,4))>=2000&&Number(ep.airdate.slice(0,4))<1970&&typeof m.publicdate==='string'&&m.publicdate.slice(0,7)===String(m.date).slice(0,7)));
    return tail===episode&&String(m.date||'').slice(0,10)===ep.airdate;
  }
  const list=await get('https://archive.org/advancedsearch.php',{q:'collection:classic_tv AND title:"'+series+'" AND (title:"'+episode+'"'+(numbered?' OR title:"'+premiere+' '+series+' ep '+e+'" OR title:"'+premiere+' '+series+' episode '+e+'"':'')+')','fl[]':'identifier,title,date',rows:25,output:'json'});
  const hits=list.response.docs.filter(x=>ID.test(x.identifier)&&(exact({...x,date:null})||exact(x))).slice(0,3);
  const responses=await Promise.allSettled(hits.map(async ({identifier:id})=>{
    const doc=await get(ARCHIVE+id),{metadata:m,files}=doc;
    if(!m||!exact(m)||!Array.isArray(files))return [];
    const episodeFiles=files.filter(f=>f&&typeof f.name==='string'&&f.name.length<=240&&FILE.test(f.name)&&!/[\\/\x00-\x1f]/.test(f.name)&&
      ['original','derivative'].includes(f.source)&&![true,'true'].includes(f.private)&&!/\b(sample|trailer|preview)\b/.test(clean(f.name))&&
      (byNumber(m.title)?byNumber(f.name.replace(/\.[^.]+$/,'')):(' '+clean(f.name)+' ').includes(' '+episode+' '))&&!/(?:s\d+e\d+|ep\s*\d+)\s*[-+–]\s*e?\d+/i.test(f.name)&&
      !Array.from(clean(f.name).matchAll(/\bep(?:isode)? *(\d+)\b/g)).some(x=>Number(x[1])!==e)&&!Array.from(f.name.matchAll(/s(\d+)e(\d+)/gi)).some(x=>Number(x[1])!==s||Number(x[2])!==e));
    if(!episodeFiles.length)return [];
    return archiveRelease(id,m,files,provider,target,episodeFiles).map(row=>{
      row.verifiedFiles=episodeFiles.map(f=>f.name).slice(0,20);
      attachMirror(row,doc,id);
      return row;
    });
  }));
  if(responses.length&&responses.every(r=>r.status==='rejected'))throw Error('Episode metadata unavailable');
  return responses.flatMap(r=>r.status==='fulfilled'?r.value:[]);
}

// APK adapters are compiled in. No executable code, credentials or URLs from a catalogue.
// Official PeerTube channel only. Never pass provider-supplied trackers, web seeds
// or arbitrary magnet parameters to the embedded process.
async function peerHash(file,fetcher,signal,parse){
  if(typeof file.magnetUri==='string'){
    if(!file.magnetUri.startsWith('magnet:?')||file.magnetUri.length>8192)return;
    const params=new URLSearchParams(file.magnetUri.slice(8));
    if(params.getAll('xt').length!==1||params.get('ws')!==file.fileUrl)return;
    return params.get('xt')?.match(/^urn:btih:([0-9a-f]{40})$/i)?.[1];
  }
  if(!parse||!/^https:\/\/video\.blender\.org\/lazy-static\/torrents\/[a-f0-9-]{36}-\d{2,4}\.torrent$/.test(file.torrentUrl))return;
  const r=await fetcher(file.torrentUrl,{signal});
  if(!r.ok||!r.body)return;
  const reader=r.body.getReader(),data=new Uint8Array(512*1024);
  let length=0;
  try{
    while(true){
      const part=await reader.read();
      if(part.done)break;
      if(length+part.value.byteLength>data.length)return;
      data.set(part.value,length);length+=part.value.byteLength;
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const bytes=data.subarray(0,length),text=new TextDecoder('latin1').decode(bytes);
  if(!text.includes('6:lengthi'+file.size+'e')||!text.includes('/'+file.fileUrl.split('/').pop())||text.includes('5:filesl'))return;
  return (await parse(bytes)).match(/^magnet:\?xt=urn:btih:([0-9a-f]{40})$/)?.[1];
}
async function blenderLookup(provider,target,fetcher,signal){
  const name=provider.index?.blender?.[target.tmdbId];
  if(!name)return [];
  const base='https://video.blender.org/api/v1/',channel='blender_open_movies';
  const get=api(fetcher,signal);
  const title=v=>String(v||'').split(/\s+[-–]\s+/)[0].replace(/\s+\d+fps \d+k$/i,'').trim().toLowerCase();
  const candidates=[];
  for(let start=0;start<500;start+=100){
    const page=await get(base+'video-channels/'+channel+'/videos',{count:100,start});
    if(!Array.isArray(page.data)||!Number.isSafeInteger(page.total)||page.total>500)throw Error('Channel unavailable');
    for(const video of page.data)if(title(video.name)===name.toLowerCase()&&/^[a-f0-9-]{36}$/.test(video.uuid)&&
      !/\b(trailer|teaser|preview|making of)\b/i.test(video.name)&&[1,2].includes(video.licence?.id))candidates.push(video.uuid);
    if(start+100>=page.total)break;
  }
  const rows=[];
  for(const uuid of candidates.slice(0,3)){
    const v=await get(base+'videos/'+uuid);
    if(v.uuid!==uuid||v.channel?.name!==channel||v.channel.host!=='video.blender.org'||!v.isLocal||
      v.state?.id!==1||v.privacy?.id!==1||v.nsfw||v.isLive||title(v.name)!==name.toLowerCase()||
      /\b(trailer|teaser|preview|making of)\b/i.test(v.name)||![1,2].includes(v.licence?.id)||!Array.isArray(v.files))continue;
    const outputs=await Promise.allSettled(v.files.slice(0,8).map(async file=>{
      const quality=Number(file.resolution?.label?.match(/^(360|480|720|1080)p$/)?.[1]);
      if(!quality||!Number.isSafeInteger(file.size)||file.size<=0||
        !/^https:\/\/video\.blender\.org\/object-storage\/web_videos\/[a-f0-9-]{36}-\d{2,4}\.mp4$/.test(file.fileUrl))return;
      const hash=await peerHash(file,fetcher,signal,provider.parse);
      if(!hash)return;
      return {target,title:v.name.slice(0,135)+' · Blender Studio',hash:hash.toLowerCase(),quality,
        releaseBytes:file.size,rights:v.licence.id===1?'CC BY':'CC BY-SA',metadataPending:true,
        archiveMirror:file.fileUrl,attributionUrl:'https://video.blender.org/videos/watch/'+uuid};
    }));
    for(const result of outputs)if(result.value)rows.push(result.value);
  }
  return rows;
}
function discoverySpecs(){return [{id:'archive-direct',name:'Internet Archive',adapter:'archive',collections:['prelinger','feature_films','silent_films','Film_Noir','animationandcartoons','classic_cartoons','short_films','educationalfilms']},
    {id:'classic-direct',name:'Classic TV · TVmaze',adapter:'classic',episodes:true,collections:['classic_tv']},
    {id:'blender-direct',name:'Blender Open Movies',adapter:'blender'}];}
function nativeProviders(index=null,parse=null) {
  const cooldown=new Map(),series=new Map();
  const adapters = new Map([['archive',archiveLookup],['classic',classicTV],['blender',blenderLookup]]);
  const specs=discoverySpecs();
  return Object.freeze(specs.map(spec=>Object.freeze({
    id:spec.id,name:spec.name,episodes:!!spec.episodes,adapter:'direct',endpoint:'direct:'+spec.id,
    async lookup(target,signal,fetcher=globalThis.fetch) {
      if(!/^[1-9]\d{0,8}$/.test(String(target.tmdbId)))return [];
      const safe={kind:target.kind,mediaType:target.mediaType,tmdbId:Number(target.tmdbId)};
      if(spec.episodes){
        if(target.kind!=='episode'||target.mediaType!=='tv'||![target.seasonNumber,target.episodeNumber].every(n=>Number.isSafeInteger(n)&&n>0&&n<=9999))return [];
        Object.assign(safe,{seasonNumber:target.seasonNumber,episodeNumber:target.episodeNumber});
      }else if(target.kind!=='movie'||target.mediaType!=='movie')return [];
      const request=(endpoint,options)=>{
        const url=new URL(endpoint);
        if(spec.adapter==='blender'){
          if(url.origin!=='https://video.blender.org'||!(url.pathname.startsWith('/api/v1/')||url.pathname.startsWith('/lazy-static/torrents/')))throw Error('Unknown channel');
        }else if(url.origin==='https://www.wikidata.org'&&url.pathname==='/w/api.php')url.searchParams.set('origin','*');
        else if(!(spec.episodes&&url.origin==='https://api.tvmaze.com')&&!(url.origin==='https://archive.org'&&(url.pathname.startsWith('/metadata/')||spec.episodes&&url.pathname==='/advancedsearch.php')))throw Error('Unknown origin');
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
      return adapters.get(spec.adapter)({...spec,series,index,parse,airDate:target.episodeAirDate,originalTitle:target.originalTitle||target.title,year:target.year},safe,request,signal);
    }
  })));
}

const RIGHTS = /^(?:CC0 1\.0|CC BY(?:-SA)? [1-4]\.0|Public Domain)$/i;
const noControls = /^[^\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+$/u;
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
  const observed=provider.observations||new Map(), pending=new Map();
  for (const {attrs,title,link,enclosure,size} of rows) {
    if (attrs.infohash&&!HASH.test(attrs.infohash)) continue;
    const hashes=new Set([attrs.infohash?.toLowerCase(),...[attrs.magneturl,attrs.magnet,link,enclosure].map(magnetHash)].filter(Boolean));
    if (hashes.size!==1) continue;
    const [hash]=hashes, seeds=/^\d{1,9}$/.test(attrs.seeders)?Number(attrs.seeders):-1;
    observed.set(hash,Math.max(observed.get(hash)??-1,seeds));
    if (provider.openDiscovery !== true || attrs.tmdbid!==String(target.tmdbId) || attrs.mediatype?.toLowerCase()!==target.mediaType
        || !RIGHTS.test(attrs.license?.trim()??'')) continue;
    if (target.kind==='episode') {
      if (attrs.ep&&attrs.episode&&attrs.ep!==attrs.episode)continue;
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


// Built-in XML parser only in the APK. Neither links nor remote XML resources
// are loaded. Share the gateway's identity, rights and BTIH checks.
function nativeFeedRows(xml){
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Unsupported XML');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.documentElement.localName!=='rss'||doc.querySelector('parsererror,error'))throw Error('Invalid RSS');
  const items=doc.querySelectorAll('rss > channel > item');
  if(items.length>500)throw Error('Too many releases');
  const rows=[];
  for(const item of items){
    const row={attrs:Object.create(null),title:'',link:'',size:'',enclosure:''};
    let ambiguous=false;
    for(const element of item.children){
      const key=element.localName;
      if(element.childElementCount)continue;
      if(key==='attr'){
        const name=(element.getAttribute('name')||'').toLowerCase(),value=element.getAttribute('value')||'';
        // Jackett and Prowlarr repeat facets. They are never identity or rights evidence.
        if(!/^[a-z][a-z0-9]{0,30}$/.test(name)||['category','genre','tag'].includes(name))continue;
        if(Object.hasOwn(row.attrs,name)&&row.attrs[name]!==value)ambiguous=true;
        row.attrs[name]=value;
      }else if(['title','link','size','enclosure'].includes(key)){
        if(row[key])ambiguous=true;
        row[key]=key==='enclosure'?element.getAttribute('url')||'':element.textContent;
      }
    }
    if(!ambiguous)rows.push(row);
  }
  const response=doc.getElementsByTagNameNS('*','response')[0];
  const offset=Number(response?.getAttribute('offset')),total=Number(response?.getAttribute('total'));
  if(response&&Number.isSafeInteger(offset)&&Number.isSafeInteger(total)&&items.length&&total>offset+items.length)
    rows.nextOffset=offset+items.length;
  return rows;
}
async function nativeFeed(entry,t,signal,fetcher=globalThis.fetch){
  const url=new URL(entry.endpoint),ep=t.kind==='episode',id=Number(t.tmdbId);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('/api')||
    !Number.isSafeInteger(id)||id<=0||(ep?t.mediaType!=='tv'||![t.seasonNumber,t.episodeNumber].every(n=>Number.isSafeInteger(n)&&n>0):
    t.kind!=='movie'||t.mediaType!=='movie'))throw Error('Invalid feed request');
  const target={kind:t.kind,mediaType:t.mediaType,tmdbId:id,...(ep?{seasonNumber:t.seasonNumber,episodeNumber:t.episodeNumber}:{})};
  const query=/^tt\d{5,10}$/.test(entry.imdb)?{imdbid:entry.imdb}:entry.queryOnly?{q:String(t.originalTitle||t.title||'').trim().slice(0,120)}:{tmdbid:id};
  if(entry.queryOnly&&!query.q&&!query.imdbid)return [];
  url.search=new URLSearchParams({t:ep?'tvsearch':'movie',...query,limit:100,...(ep?{season:t.seasonNumber,ep:t.episodeNumber}:{})});
  const rows=[];
  let offset=0;
  for(let page=0;page<3;page++){
    if(offset)url.searchParams.set('offset',offset);
    const response=await fetcher(url.href,{signal,redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'application/xml'}});
    const batch=nativeFeedRows(await body(response,256*1024));
    rows.push(...batch.slice(0,500-rows.length));
    if(!(batch.nextOffset>offset)||rows.length>=500)break;
    offset=batch.nextOffset;
  }
  const observations=new Map();
  const results=findReleases(rows,{openDiscovery:true,observations},target,[],{year:t.year?String(t.year):''});
  // Signed feeds stay strict. Only a user-configured client can request a
  // separate manually reviewed list. Never infer rights from the title.
  if(typeof entry.matchListing==='function'){
    const seen=new Set(results.map(r=>r.hash));
    for(const {attrs:a,title,link,enclosure,size} of rows){
      if(a.mediatype&&a.mediatype!==t.mediaType||a.season&&Number(a.season)!==t.seasonNumber||
        [a.ep,a.episode].some(n=>n&&Number(n)!==t.episodeNumber))continue;
      const hit=entry.matchListing({title,hash:a.infohash,magnets:[a.magneturl,a.magnet,link,enclosure],
        size:a.size||size,seeds:a.seeders,tmdb:a.tmdbid,imdb:a.imdbid,year:a.year},t,entry.imdb);
      if(!hit||seen.has(hit.hash))continue;
      seen.add(hit.hash);results.push(hit);
      if(results.length>=500)break;
    }
  }
  Object.defineProperty(results,'observations',{value:observations});
  return results;
}

export {findReleases,exactTarget,noControls,nativeFeed,discoverySpecs,api,archiveItems,classicItems,HASH,FILE,ID,body,upstream,archiveLookup,nativeProviders};
