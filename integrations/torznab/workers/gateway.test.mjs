import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {handle} from './gateway.mjs';

const origin='https://aganunu.github.io', ip='203.0.113.8', hash='a'.repeat(40);
const env={APP_ORIGIN:origin,ALLOWED_CLIENT_IPS:ip,PROVIDERS:[{adapter:'archive',id:'prelinger',collections:['prelinger']}]};
const root='https://gateway.example.org', movie='/torznab/v1/movie/52230.json';
const req=(path,headers={},method='GET')=>new Request(root+path,{method,headers:{Origin:origin,'CF-Connecting-IP':ip,...headers}});
const deny=()=>assert.fail('Denied request must not reach an upstream');
const claim=value=>({mainsnak:{datavalue:{value}}});

function archiveFetch({collection='prelinger',license='http://creativecommons.org/licenses/publicdomain/',ids=['DuckandC1951'],video='DuckandC1951.ia.mp4'}={}) {
  const calls=[];
  const fetcher=async (url,options)=>{
    calls.push(url.href);
    assert.equal(options.redirect,'manual');
    assert.ok(options.signal);
    if(url.hostname==='www.wikidata.org'){
      if(url.searchParams.get('action')==='query'){
        assert.equal(url.searchParams.get('srsearch'),'haswbstatement:P4947=52230');
        return Response.json({query:{search:[{title:'Q42'}]}});
      }
      return Response.json({entities:{Q42:{id:'Q42',claims:{P4947:[claim('52230')],P724:ids.map(claim)}}}});
    }
    assert.equal(url.href,'https://archive.org/metadata/DuckandC1951');
    return Response.json({metadata:{identifier:'DuckandC1951',title:'Duck and Cover',mediatype:'movies',collection,licenseurl:license},
      files:[{source:'metadata',format:'Archive BitTorrent',name:'DuckandC1951_archive.torrent',btih:hash},
        {source:'derivative',name:video}]});
  };
  return {calls,fetcher};
}

test('ACL defaults closed, precedes both asset and upstream routes and ignores forwarded IPs',async()=>{
  for (const path of [movie,'/registry.json','/readyz']) {
    assert.equal((await handle(req(path),{...env,ALLOWED_CLIENT_IPS:''},deny)).status,403);
    assert.equal((await handle(req(path,{'CF-Connecting-IP':'203.0.113.9','X-Forwarded-For':ip}),env,deny)).status,403);
    assert.equal((await handle(req(path,{Origin:'https://foreign.example'}),env,deny)).status,403);
  }
  assert.equal((await handle(req(movie,{},'POST'),env,deny)).status,405);
  const config=JSON.parse(readFileSync(new URL('./wrangler.jsonc',import.meta.url)));
  assert.equal(config.assets.run_worker_first,true);
  assert.equal(config.preview_urls,false);
  assert.equal(config.vars.ALLOWED_CLIENT_IPS,undefined);
});

test('API uses exact bounded paths and query allowlist',async()=>{
  for(const path of ['/registry-v1.json','/providers.json','/torznab/v1/catalog.json',
    '/torznab/v1/movie/0.json','/torznab/v1/tv/5/1/0.json',
    movie+'?url=https://another.example',movie+'?title=a&title=b',movie+'?year=23',movie+'?title=%00','/registry.json?version=1']){
    assert.equal((await handle(req(path),env,deny)).status,404,path);
  }
  const health=await handle(req('/torznab/v1/health.json'),env,deny);
  assert.deepEqual((await health.json()).diagnostics,[{id:'prelinger',status:'ready',movie:true,episode:false}]);
});

test('exact discovery finds Archive metadata via live route contract',async()=>{
  const {calls,fetcher}=archiveFetch();
  const response=await handle(req(movie),env,fetcher);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('access-control-allow-origin'),origin);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(calls.length,3);
  assert.deepEqual((await response.json()).entries,[
    {target:{kind:'movie',mediaType:'movie',tmdbId:52230},hash,title:'Duck and Cover',rights:'Public Domain',
      metadataPending:true,publicTracker:'internet-archive',providers:['prelinger']}
  ]);
});

test('Archive refuses unapproved collection, incomplete files, unrecognized licence or a conflicting item',async()=>{
  for (const options of [{collection:'unapproved'},{video:'DuckandC1951_trailer.mp4'},{ids:['DuckandC1951','Another']},{license:'https://creativecommons.org/licenses/by-nc/3.0/'}]) {
    const {fetcher}=archiveFetch(options);
    assert.deepEqual((await (await handle(req(movie),env,fetcher)).json()).entries,[]);
  }
});

test('serves the pre-signed envelope verbatim only at registry.json',async()=>{
  const raw='{"alg":"ES256","keyId":"staging-01","payload":"AAAA","signature":"AAAA"}\n';
  const envWithRegistry={...env,REGISTRY_ASSETS:{fetch:async request=>{
    assert.equal(request.url,root+'/registry.json');
    assert.equal(request.headers.get('Origin'),null);
    return new Response(raw);
  }}};
  const response=await handle(req('/registry.json'),envWithRegistry,deny);
  assert.equal(await response.text(),raw);
  assert.equal(response.headers.get('cache-control'),'private, max-age=60');
  assert.equal((await handle(req('/registry.json'),env,deny)).status,503);
});

const torznabEnv={...env,PROVIDERS:[{id:'authorized',adapter:'torznab',url:'https://index.example.org/api',keyEnv:'INDEX_KEY',openDiscovery:true,nameSearch:true}],INDEX_KEY:'fixture-secret'};
const episode='/torznab/v1/tv/42/2/3.json';
const attr=(key,value)=>'<t:attr name="'+key+'" value="'+value+'"/>';
const xml=attributes=>'<rss xmlns:t="http://torznab.com/schemas/2015/feed"><channel><item><title>Licensed episode</title>'
  +Object.entries(attributes).map(([k,v])=>attr(k,v)).join('')+'</item></channel></rss>';
const authorized={infohash:hash,tmdbid:'42',mediatype:'tv',season:'2',ep:'3',license:'CC BY 4.0',seeders:'7',
  resolution:'1080p',codec:'x265',hdr:'HDR10+',size:'4000000',magneturl:'magnet:?xt=urn:btih:'+hash+'&amp;tr=http://private.example'};
test('Torznab supports exact episode plus title fallback, with no upstream link or secret in payload',async()=>{
  const queries=[];
  const response=await handle(req(episode+'?originalTitle=Real+title'),torznabEnv,async (url,options)=>{
    assert.equal(options.redirect,'manual');
    assert.equal(url.searchParams.get('apikey'),'fixture-secret');
    assert.equal(url.searchParams.get('season'),'2');
    assert.equal(url.searchParams.get('ep'),'3');
    queries.push(url.searchParams.get('q'));
    return new Response(xml(url.searchParams.has('q')?authorized:{...authorized,ep:'4'}));
  });
  assert.equal(response.status,200);
  assert.deepEqual(queries,[null,'Real title']);
  const data=await response.text();
  assert.doesNotMatch(data,/fixture-secret|magnet:|private\.example/);
  const [row]=JSON.parse(data).entries;
  assert.equal(row.hash,hash);
  assert.equal(row.quality,1080);
  assert.equal(row.codec,'HEVC');
  assert.equal(row.hdr,'HDR10+');
  assert.equal(row.releaseBytes,4000000);
});

test('preserves partial results and deduplicates with max seeds; invalid XML and oversized data fail closed',async()=>{
  const upstreams=[...torznabEnv.PROVIDERS,...['second','bad'].map(id=>({...torznabEnv.PROVIDERS[0],id,url:'https://'+id+'.example.org/api'}))];
  const response=await handle(req(episode),{...torznabEnv,PROVIDERS:upstreams},async url=>{
    if(url.hostname.startsWith('bad.'))return new Response('<!DOCTYPE rss SYSTEM "https://evil.example/"><rss/>');
    return new Response(xml({...authorized,seeders:url.hostname.startsWith('second.')?'9':'3'}));
  });
  const result=await response.json();
  assert.equal(result.entries.length,1);
  assert.equal(result.entries[0].seeds,9);
  assert.deepEqual(result.entries[0].providers,['authorized','second']);
  assert.equal(result.diagnostics[2].status,'unavailable');
  assert.equal((await handle(req(episode),torznabEnv,async()=>new Response('x'.repeat(256*1024+1)))).status,502);
});

test('configured verified files remain compatible without enabling open discovery',async()=>{
  const target={kind:'episode',mediaType:'tv',tmdbId:42,seasonNumber:2,episodeNumber:3};
  const manifest=[{target,hash,fileId:2,fileName:'Licensed.mp4',rights:'Authorized',length:2000}];
  const response=await handle(req(episode),{...torznabEnv,PROVIDERS:[{...torznabEnv.PROVIDERS[0],openDiscovery:false,manifest}]},
    async()=>new Response(xml({infohash:hash,seeders:'1'})));
  const [row]=(await response.json()).entries;
  assert.deepEqual(row,{target,hash,fileId:2,fileName:'Licensed.mp4',title:'Licensed.mp4',rights:'Authorized',length:2000,
    seeds:1,providers:['authorized']});
});

test('upstream redirects are errors and never forward query credentials',async()=>{
  let requests=0;
  const response=await handle(req(episode),torznabEnv,async (url,options)=>{
    requests++;
    assert.equal(url.origin,'https://index.example.org');
    assert.equal(options.redirect,'manual');
    return Response.redirect('https://unapproved.example.org/',302);
  });
  assert.equal(response.status,502);
  assert.equal(requests,1);
  assert.doesNotMatch(await response.text(),/unapproved|fixture-secret/);
});
import {nativeProviders} from './discovery.mjs';
test('APK adapter enforces exact identity, rights, collections and credential-free HTTPS',async()=>{
  const [direct]=nativeProviders(),target={kind:'movie',mediaType:'movie',tmdbId:52230};
  for(const [options,count] of [[{},1],[{collection:'feature_films'},1],[{license:'unknown'},0],[{collection:'community'},0],[{ids:['one','two']},0]]){
    const fixture=archiveFetch(options);
    const rows=await direct.lookup(target,new AbortController().signal,(href,opts)=>{
      const url=new URL(href);
      assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
      assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(url.protocol,'https:');
      if(url.hostname==='www.wikidata.org')assert.equal(url.searchParams.get('origin'),'*');
      return fixture.fetcher(url,{...opts,redirect:'manual'});
    });
    assert.equal(rows.length,count);
  }
  assert.deepEqual(await direct.lookup({...target,kind:'episode'},null,deny),[]);
});

test('multiple editions require linked archive id, original title and year without transmitting hints',async()=>{
  const [direct]=nativeProviders(),target={kind:'movie',mediaType:'movie',tmdbId:42,originalTitle:'Open Film',year:1954};
  let requests=0;
  const fetcher=async href=>{
    const url=new URL(href);
    if(url.hostname==='www.wikidata.org'){
      assert.ok(!href.includes('Open'));
      if(url.searchParams.get('action')==='query')return Response.json({query:{search:[{title:'Q42'}]}});
      return Response.json({entities:{Q42:{id:'Q42',claims:{P4947:[claim('42')],P724:['Open_Film','Open_Film_1954','Open_Film_trailer'].map(claim)}}}});
    }
    const id=url.pathname.split('/').pop();requests++;
    assert.ok(!id.includes('trailer'));
    return Response.json({metadata:{identifier:id,title:'Open Film',year:id.endsWith('1954')?'1954':'2001',mediatype:'movies',collection:'feature_films',licenseurl:'http://creativecommons.org/publicdomain/mark/1.0/'},
      files:[{source:'metadata',format:'Archive BitTorrent',name:id+'_archive.torrent',btih:hash},{source:'original',name:id+'.mp4'}]});
  };
  const rows=await direct.lookup(target,null,fetcher);
  assert.equal(rows.length,1);assert.equal(requests,2);assert.match(rows[0].title,/Open_Film_1954/);
  assert.deepEqual(await direct.lookup({...target,year:''},null,fetcher),[]);
  assert.equal(requests,2);
});
test('native adapter honours server backoff across searches',async()=>{
  const [direct]=nativeProviders();let n=0;
  const lookup=()=>direct.lookup({kind:'movie',mediaType:'movie',tmdbId:42},null,async()=>{
    n++;return new Response('',{status:429,headers:{'Retry-After':'60'}});
  });
  await assert.rejects(lookup);await assert.rejects(lookup);assert.equal(n,1);
});

test('Classic TV requires series crosswalk, episode and authorized matching files',async()=>{
  const direct=nativeProviders().find(x=>x.episodes);
  const target={kind:'episode',mediaType:'tv',tmdbId:123,seasonNumber:1,episodeNumber:2,episodeAirDate:'1950-01-03'};
  const title='The Test Show Ep02 The Wind',date=target.episodeAirDate;
  let imdb='tt1234567',name='Test S01E02 The Wind.mp4',licenseurl='http://creativecommons.org/licenses/publicdomain/';
  const mock=async (href,options)=>{
    assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    const url=new URL(href);
    if(url.hostname==='www.wikidata.org')return Response.json(url.searchParams.get('action')==='query'?{query:{search:[{title:'Q7'}]}}:
      {entities:{Q7:{id:'Q7',claims:{P4983:[claim('123')],P345:[claim('tt1234567')]},labels:{en:{value:'Test Show'}}}}});
    if(url.pathname==='/search/shows')return Response.json([{show:{id:5,name:'Test Show',externals:{imdb}}}]);
    if(url.pathname==='/shows/5/episodebynumber')return Response.json({season:1,number:2,airdate:date,name:'The Wind'});
    if(url.pathname==='/advancedsearch.php')return Response.json({response:{docs:[{identifier:'Show02',title,date}]}});
    assert.equal(url.pathname,'/metadata/Show02');
    return Response.json({metadata:{identifier:'Show02',mediatype:'movies',title,date,licenseurl,collection:'classic_tv'},
      files:[{name,source:'original'},{name:'sample The Wind.mp4',source:'original'},{name:'Show02_archive.torrent',source:'metadata',format:'Archive BitTorrent',btih:hash}]});
  };
  const lookup=(diff={})=>direct.lookup({...target,...diff},null,mock);
  assert.deepEqual((await lookup())[0].verifiedFiles,[name]);
  for(const diff of [{seasonNumber:2},{episodeNumber:1},{episodeAirDate:'1950-10-10'}])assert.deepEqual(await lookup(diff),[]);
  name='S02E02 The Wind.mp4';assert.deepEqual(await lookup(),[]);
  name='The Wind.mp4';licenseurl='';assert.deepEqual(await lookup(),[]);
  imdb='tt9999999';licenseurl='http://creativecommons.org/licenses/publicdomain/';assert.deepEqual(await lookup(),[]);
});

test('offline identity map skips third-party lookup but still checks live torrent metadata',async()=>{
  const [movie,series]=nativeProviders({films:{42:['OpenFilm']},series:{123:{name:'Example',episodes:{'1x1':['Pilot','1951-01-02']}}}});
  let n=0;
  const get=async href=>{
    const url=new URL(href);
    assert.equal(url.hostname,'archive.org');n++;
    if(url.pathname==='/advancedsearch.php')return Response.json({response:{docs:[]}});
    return Response.json({metadata:{title:'Open Film',identifier:'OpenFilm',mediatype:'movies',collection:'silent_films',licenseurl:'http://creativecommons.org/licenses/publicdomain/'},
      files:[{name:'Open Film_512kb.mp4',source:'derivative'},{name:'OpenFilm_archive.torrent',source:'metadata',format:'Archive BitTorrent',btih:hash}]});
  };
  const rows=await movie.lookup({kind:'movie',mediaType:'movie',tmdbId:42},null,get);
  assert.deepEqual(rows[0].verifiedFiles,['Open Film_512kb.mp4']);
  assert.deepEqual(await series.lookup({kind:'episode',mediaType:'tv',tmdbId:123,seasonNumber:1,episodeNumber:1},null,get),[]);
  assert.equal(n,2);
});

test('HTTPS fallback requires an exact IA host, item directory, license and verified video',async()=>{
  const [movie]=nativeProviders({films:{42:['OpenFilm']}});
  const lookup=async diff=>(await movie.lookup({kind:'movie',mediaType:'movie',tmdbId:42},null,async()=>Response.json({
    metadata:{title:'Open Film',identifier:'OpenFilm',mediatype:'movies',collection:'silent_films',licenseurl:'http://creativecommons.org/licenses/publicdomain/'},
    files:[{name:'Open Film.mp4',source:'derivative'},{name:'OpenFilm_archive.torrent',source:'metadata',format:'Archive BitTorrent',btih:hash}],
    d1:'dn601201.us.archive.org',dir:'/0/items/OpenFilm',...diff})))[0];
  assert.equal((await lookup({})).archiveMirror,'https://dn601201.us.archive.org/0/items/OpenFilm/Open%20Film.mp4');
  for(const diff of [{is_dark:true},{d1:'dn601201.us.archive.org.example.org'},{dir:'/0/items/Other'},{dir:'/0/items/../OpenFilm'}])
    assert.equal((await lookup(diff)).archiveMirror,undefined);
});

test('Blender PeerTube scope, attribution, hash and exact web seed are mandatory',async()=>{
  const direct=nativeProviders({blender:{42:'Example'}}).find(r=>r.id==='blender-direct');
  const uuid='a'.repeat(36),fileUrl='https://video.blender.org/object-storage/web_videos/'+uuid+'-480.mp4';
  const video={uuid,name:'Example - Blender Open Movie',channel:{name:'blender_open_movies',host:'video.blender.org'},
    isLocal:true,state:{id:1},privacy:{id:1},licence:{id:1},files:[{size:1024,resolution:{label:'480p'},fileUrl,magnetUri:'magnet:?xt=urn:btih:'+hash+'&ws='+encodeURIComponent(fileUrl)+'&tr=https://other.invalid'}]};
  const run=(diff={},tmdbId=42)=>direct.lookup({kind:'movie',mediaType:'movie',tmdbId},null,async (href,options)=>{
    assert.equal(new URL(href).origin,'https://video.blender.org');
    assert.equal(options.credentials,'omit');
    return Response.json(href.includes('/video-channels/')?{total:1,data:[video]}:{...video,...diff});
  });
  const result=await run();
  assert.equal(result.length,1);assert.equal(result[0].archiveMirror,fileUrl);assert.equal(result[0].hash,hash);
  assert.ok(!JSON.stringify(result).includes('other.invalid'));
  for(const diff of [{isLocal:false},{name:'Example - Teaser'},{licence:null},{channel:{}},{files:[{...video.files[0],fileUrl:'https://other.invalid/v.mp4'}]}])assert.deepEqual(await run(diff),[]);
  assert.deepEqual(await run({},43),[]);
});

test('linked bilingual editions require full filename, non-conflicting year and IMDb',async()=>{
  const direct=nativeProviders({films:{42:['Silent','Other']},aliases:{42:['Silent Movie','tt1234567']}})[0];
  const target={kind:'movie',mediaType:'movie',tmdbId:42,originalTitle:'Film muet',year:1925};
  const m={identifier:'Silent',title:'Film muet (Silent Movie)',year:'1925',mediatype:'movies',collection:'silent_films',licenseurl:'http://creativecommons.org/licenses/publicdomain/'};
  const lookup=()=>direct.lookup(target,null,async href=>Response.json(href.endsWith('/Silent')?{metadata:m,files:[
    {name:'Silent_Movie_512kb.mp4',source:'derivative'},{name:'Silent_archive.torrent',source:'metadata',format:'Archive BitTorrent',btih:hash}]}:{}));
  assert.equal((await lookup()).length,1);
  m.imdb='tt9999999';assert.deepEqual(await lookup(),[]);
  m.imdb='tt1234567';m.year='1926';assert.deepEqual(await lookup(),[]);
  m.year='1925';m.title='Trailer (Silent Movie)';assert.deepEqual(await lookup(),[]);
});
test('absolute first-season label requires premiere year and matching filename',async()=>{
  const direct=nativeProviders({series:{42:{name:'Example',episodes:{'1x1':['Pilot','1954-01-01'],'1x2':['Two','1954-02-01'],'2x2':['Two','1955-02-01']}}}})[1];
  const target={kind:'episode',mediaType:'tv',tmdbId:42,seasonNumber:1,episodeNumber:2};
  let name='(1954)-Example Ep 2.mp4';
  const m={identifier:'Show',title:'(1954) Example Ep 2',mediatype:'movies',collection:'classic_tv',licenseurl:'http://creativecommons.org/licenses/publicdomain/'};
  const lookup=()=>direct.lookup(target,null,async href=>Response.json(href.includes('advancedsearch')?{response:{docs:[m]}}:{metadata:m,files:[
    {name,source:'original'},{name:'Show_archive.torrent',source:'metadata',format:'Archive BitTorrent',btih:hash}]}));
  assert.equal((await lookup()).length,1);
  name='(1954)-Example Ep 3.mp4';assert.deepEqual(await lookup(),[]);
  name='(1954)-Example Ep 2.mp4';target.seasonNumber=2;assert.deepEqual(await lookup(),[]);
});
