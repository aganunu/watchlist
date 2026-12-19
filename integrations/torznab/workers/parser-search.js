// Read-only JSON search contracts. No scripts, trackers or arbitrary download URLs from a parser.
const parserPaths=Object.freeze({
  jackett:'/api/v2.0/indexers/all/results',
  prowlarr:'/api/v1/search',
  torsearch:'/torznab/search/',
  search:'/search/'
});
const parserNames={jackett:'Jackett',prowlarr:'Prowlarr',torsearch:'TorrServer · Torznab',search:'TorrServer · Поиск'};
function parserAddress(value,kind){
  const u=new URL(String(value).trim());
  const loopback=u.protocol==='http:'&&u.hostname==='127.0.0.1'&&
    (kind==='jackett'?u.port==='9117':kind==='prowlarr'?u.port==='9696':u.port==='8090');
  if(!Object.hasOwn(parserPaths,kind)||u.username||u.password||u.search||u.hash||
     !(loopback||u.protocol==='https:'&&/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)&&!/\.(local|internal|localhost)$/.test(u.hostname)))throw Error('Parser address');
  const path=parserPaths[kind];
  if(u.pathname!=='/'&&u.pathname.replace(/\/$/,'')!==path.replace(/\/$/,''))throw Error('Parser path');
  return u.origin+path;
}
function parserPhrase(value){
  if(typeof value!=='string'||/https?:|magnet:|blob:|file:|[\u0000-\u001f]|(?:api_?key|token|password)=/i.test(value))return '';
  return value.trim().replace(/\s+/g,' ').slice(0,120);
}
function parserQueries(p,t){
  const series=t.kind==='episode',year=/^(?:18|19|20)\d{2}$/.test(String(t.year))?String(t.year):'';
  const names=[...new Set([t.originalTitle,t.title].map(parserPhrase).filter(Boolean))];
  const queries=[];
  for(const name of names){
    const q=new URLSearchParams();
    if(p.parser==='jackett'){
      q.set('Query',name);q.set('Category[]',series?'5000':'2000');
      q.set('title',parserPhrase(t.title)||name);q.set('title_original',names[0]);
      q.set('is_serial',series?'2':'1');if(year)q.set('year',year);
    }else{
      q.set('query',name);
      if(p.parser==='prowlarr'){
        q.set('type',series?'tvsearch':'search');q.set('categories',series?'5000':'2000');q.set('limit','80');
      }
    }
    queries.push(p.url+'?'+q);
  }
  return queries;
}
function parserRows(data,parser){
  const items=parser==='jackett'?data?.Results:data;
  if(!Array.isArray(items))throw Error('Expected search results');
  return items.slice(0,400).map(x=>{
    if(!x||typeof x!=='object'||x.protocol&&x.protocol!=='torrent')return null;
    return {
      title:x.Title||x.title||x.Name,hash:x.InfoHash||x.infoHash||x.Hash,
      magnets:[x.MagnetUri,x.magnetUrl,x.Magnet,x.Link,x.downloadUrl],
      size:x.Size||x.size,seeds:x.Seeders??x.seeders??x.Seed,
      tracker:x.Tracker||x.indexer,tmdb:x.TMDb||x.Tmdb||x.tmdbId,imdb:x.Imdb||x.IMDBID||x.imdbId,year:x.Year||x.year,
      languages:x.languages,voices:x.info?.voices,quality:x.info?.quality
    };
  }).filter(Boolean);
}
function parserAudio(title,...fields){
  const words=fields.flatMap(f=>Array.isArray(f)?f.slice(0,8):[f]).filter(x=>typeof x==='string'&&/^[\p{L}\p{N} ._-]{1,25}$/u.test(x));
  const langs=title.match(/\b(?:rus|eng|ukr|jpn|dub|mvo|dvo|original|multi)\b|🇷🇺|🇬🇧|🇺🇸|🇯🇵|🇫🇷|🇪🇸|🇩🇪|🇮🇹|🇰🇷/gi)||[];
  const flags={'🇷🇺':'RUS','🇬🇧':'ENG','🇺🇸':'ENG','🇯🇵':'JPN','🇫🇷':'FRA','🇪🇸':'SPA','🇩🇪':'DEU','🇮🇹':'ITA','🇰🇷':'KOR'};
  return [...new Set([...words,...langs].map(x=>Object.hasOwn(flags,x)?flags[x]:x.toUpperCase()))].slice(0,4).join(' · ').slice(0,80);
}
function parserRelease(r,t,explicitImdb){
  if(!r||typeof r.title!=='string'||r.title.length>800||!noControls.test(r.title)||/https?:|magnet:|[?&](?:api)?key=/i.test(r.title))return;
  const title=r.title.trim(),fold=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const series=t.kind==='episode';
  if(!title||!Number.isSafeInteger(Number(t.tmdbId))||Number(t.tmdbId)<1||
    (series?t.mediaType!=='tv'||![t.seasonNumber,t.episodeNumber].every(n=>Number.isSafeInteger(n)&&n>0):t.mediaType!=='movie'||t.kind!=='movie'))return;
  const hashes=new Set();
  if(r.hash){
    if(typeof r.hash!=='string'||!HASH.test(r.hash))return;
    hashes.add(r.hash.toLowerCase());
  }
  for(const magnet of r.magnets||[]){
    if(typeof magnet!=='string'||!/^magnet:/i.test(magnet))continue;
    const h=magnetHash('magnet:'+magnet.slice(7));
    if(!h)return;
    hashes.add(h);
  }
  if(hashes.size!==1)return;
  const imdb=String(r.imdb||'').replace(/^tt/,'').replace(/^0+/,''),expected=String(explicitImdb||t.imdbId||'').replace(/^tt0*/,'');
  if(Number(r.tmdb)>0&&Number(r.tmdb)!==Number(t.tmdbId)||imdb&&expected&&imdb!==expected)return;
  const idMatch=Number(r.tmdb)===Number(t.tmdbId)||!!(imdb&&imdb===expected);
  const names=[...new Set([t.title,t.originalTitle].map(fold).filter(Boolean))];
  const base=' '+fold(title)+' ';
  if(!idMatch&&!names.some(name=>base.includes(' '+name+' ')))return;
  // Reject obvious extras and series masquerading as a movie of the same name.
  if(!idMatch&&/ (?:trailer|teaser|трейлер|трейлеры|саундтрек|soundtrack|ost|review|обзор) /.test(base)&&
      !names.some(n=>base.trim()===n))return;
  const releaseYear=Number(r.year)||Number(title.match(/(?:^|[ .([/-])((?:18|19|20)\d{2})(?=$|[\s.)\]/-])/)?.[1]);
  if(!series&&t.year&&releaseYear&&Number(t.year)!==releaseYear&&!names.some(n=>n.includes(String(releaseYear))))return;
  const episode=title.match(/(?:^|[^a-z0-9])(?:S(\d{1,2})[ ._-]*E|(\d{1,2})x)(\d{1,3})(?!\d)/i);
  const season=title.match(/(?:^|[^a-z0-9])(?:S|сезон[ .:]*|season[ .:]*)(\d{1,2})(?!\d)/i);
  if(!series&&(episode||season))return;
  if(series&&episode){
    const end=Number(title.slice(episode.index+episode[0].length).match(/^\s*[-–]\s*E?(\d{1,3})/i)?.[1]||episode[3]);
    if(Number(episode[1]||episode[2])!==t.seasonNumber||t.episodeNumber<Number(episode[3])||t.episodeNumber>end)return;
  }else if(series&&season){
    const last=Number(title.slice(season.index+season[0].length).match(/^\s*[-–]\s*S?(\d{1,2})/i)?.[1]||season[1]);
    if(t.seasonNumber<Number(season[1])||t.seasonNumber>last)return;
  }
  const quality=[360,480,720,1080,1440,2160].includes(Number(r.quality))?Number(r.quality):Number(title.match(/(?:^|\D)(2160|1440|1080|720|480|360)[pi]?\b/i)?.[1])||(/\b(?:4k|uhd)\b/i.test(title)?2160:null);
  const audio=parserAudio(title,r.languages,r.voices);
  const size=String(r.size||'').replace(',','.').match(/^(\d+(?:\.\d+)?)\s*([KMGТTКМГ]?)i?[BbБб]?$/i);
  const bytes=size?Math.round(Number(size[1])*1024**Math.max(0,' KMGТ'.indexOf(size[2].toUpperCase().replace('T','Т').replace('К','K').replace('М','M').replace('Г','G')))):0;
  const tracker=typeof r.tracker==='string'&&/^[\p{L}\p{N} ._-]{1,48}$/u.test(r.tracker)?r.tracker:'';
  const seeds=Number(r.seeds);
  return {target:t,hash:[...hashes][0],metadataPending:true,title:title.slice(0,160),manualMatch:true,
    rights:idMatch?'По идентификатору · проверьте файл':'По названию · проверьте файл',tracker,
    ...(r.seeds!=null&&Number.isSafeInteger(seeds)&&seeds>=0?{seeds}:{}),
    ...labels({size:bytes,quality,audio,codec:title.match(/HEVC|H\.?26[45]|AV1|VP9|x26[45]/i)?.[0],hdr:title.match(/HDR10\+?|HDR|Dolby Vision/i)?.[0]})};
}
async function searchParser(p,t,signal,request,imdb){
  const urls=parserQueries(p,t);
  if(!urls.length)return [];
  const unique=new Map();
  let succeeded=false;
  for(const url of urls){
    if(signal?.aborted)throw Error('Cancelled');
    try{
      const data=await request(url);
      const items=parserRows(data,p.parser);
      succeeded=true;
      for(const row of items){
        const hit=parserRelease(row,t,imdb);
        if(!hit)continue;
        const old=unique.get(hit.hash);
        if(!old||(hit.seeds??-1)>(old.seeds??-1))unique.set(hit.hash,hit);
      }
    }catch{if(signal?.aborted)throw Error('Cancelled')}
    if(unique.size>=20||unique.size&&new URL(p.url).hostname==='jacred.su')break;
  }
  if(!succeeded)throw Error('Search unavailable');
  return [...unique.values()].sort((a,b)=>(b.seeds??-1)-(a.seeds??-1)).slice(0,80);
}
