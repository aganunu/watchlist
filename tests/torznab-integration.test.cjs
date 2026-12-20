'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8');
const core=html.slice(html.indexOf('const B25Catalog=(()=>{'),html.indexOf('// Beta25 B/C: device-local connection'));
const endpoints=html.slice(html.indexOf('const b109TorrentCache=new Map();'),html.indexOf('function b108DetailProviderJobs'));
const ctx=vm.createContext({URL,TextEncoder,TextDecoder,AbortController,DOMException,setTimeout,clearTimeout,fetch,Response,b25Owner:()=> 'account-A',b80CatalogSetting:()=> 'https://catalog.example/torznab/v1/catalog.json'});
vm.runInContext(core+endpoints+'\nthis.C=B25Catalog;',ctx);
const C=ctx.C, target={kind:'movie',mediaType:'movie',tmdbId:42},tv={kind:'episode',mediaType:'tv',tmdbId:42,seasonNumber:2,episodeNumber:3},h='a'.repeat(40),url='https://catalog.example/torznab/v1/catalog.json';
const pending={target,hash:h,title:'Open fixture',rights:'CC BY 4.0',metadataPending:true,seeds:4};
const rows=()=>C.parse({version:1,entries:[pending]});
test('actual app maps movie and episode to dynamic route; static remains static',()=>{a.equal(ctx.b110TorrentEndpoint(url,target),'https://catalog.example/torznab/v1/movie/42.json');a.equal(ctx.b110TorrentEndpoint(url,tv),'https://catalog.example/torznab/v1/tv/42/2/3.json');a.equal(ctx.b110TorrentEndpoint('https://catalog.example/list.json',target),'https://catalog.example/list.json');a.throws(()=>ctx.b110TorrentEndpoint(url,{}));a.throws(()=>ctx.b110TorrentEndpoint(url+'?key=x',target));});
test('pending discovery is never an exact ready file or autoplay',()=>{const r=C.candidates(target,rows(),[])[0];a.equal(r.ready,false);a.equal(r.chooseFile,false);a.equal(C.uniqueReady([r]),null);a.equal(r.seedEstimate,4);a.equal(r.fileId,null);a.equal(C.candidates(tv,rows(),[]).length,0);});
test('actual metadata unlocks explicit file selection, never exact ready',()=>{const t={hash:h,seeds:1,files:[{id:7,name:'Open.mp4',ext:'mp4',length:42}]};const r=C.candidates(target,rows(),[t])[0];a.equal(r.chooseFile,true);a.equal(r.ready,false);a.equal(C.uniqueReady([r]),null);a.equal(r.seeds,1);a.equal(C.candidates(target,rows(),[{...t,files:[{id:2,name:'Open.mkv',ext:'mkv'}]}])[0].chooseFile,false);});
test('invalid discovery records rejected; exact file legacy preserved',()=>{a.equal(C.parse({version:1,entries:[{...pending,rights:''},{...pending,hash:'invalid'},{...pending,fileId:1}]}).length,0);const e={target,hash:h,rights:'Open',fileId:2,fileName:'Open.mp4'};a.equal(C.candidates(target,C.parse({version:1,entries:[e]}),[{hash:h,files:[{id:2,name:'Open.mp4',length:4}]}])[0].ready,true);});
test('release metadata stays separate from verified file identity and size',()=>{
  const parsed=C.parse({version:1,entries:[{...pending,releaseBytes:50000000,codec:'HEVC',hdr:'HDR10+',providers:['open-publisher','https://untrusted.invalid','open-publisher']}]});
  const row=parsed[0];
  a.equal(row.releaseBytes,50000000);a.equal(row.length,null);a.equal(row.codec,'HEVC');a.equal(row.hdr,'HDR10+');
  a.deepEqual([...row.providers],['open-publisher']);
  const invalid=C.parse({version:1,entries:[{...pending,releaseBytes:Infinity,codec:'https://untrusted.invalid',hdr:'unspecified'}]})[0];
  a.equal(invalid.releaseBytes,null);a.equal(invalid.codec,'');a.equal(invalid.hdr,'');
});
test('only signed discovery can use the fixed Archive public trackers',()=>{
  const entry=C.parse({version:1,entries:[{...pending,publicTracker:'internet-archive'}]})[0];
  const hash='magnet:?xt=urn:btih:'+h;
  a.equal(C.magnet(entry),hash);
  a.deepEqual(new URL(C.magnet({...entry,managedGateway:'signed'})).searchParams.getAll('tr'),
    ['http://bt1.archive.org:6969/announce','http://bt2.archive.org:6969/announce']);
  a.equal(C.magnet({...entry,managedGateway:'signed',publicTracker:'http://192.168.0.1/'}),hash);
});
test('catalogue seed estimates sort without claiming live seeds',()=>{const other={...pending,hash:'b'.repeat(40),seeds:12};const r=C.candidates(target,C.parse({version:1,entries:[pending,other]}),[],{sort:'seeds'});a.equal(r[0].hash,other.hash);a.equal(r[0].seeds,null);});
test('actual cached catalogue remains isolated by target and account',async()=>{const calls=[];ctx.fetch=async(u)=>{calls.push(u);return new Response(JSON.stringify({version:1,entries:[pending]}),{headers:{'content-type':'application/json'}})};const s=new AbortController().signal;await ctx.b109TorrentCatalogue(url,{target,signal:s});await ctx.b109TorrentCatalogue(url,{target,signal:s});await ctx.b109TorrentCatalogue(url,{target:tv,signal:s});ctx.b25Owner=()=> 'account-B';await ctx.b109TorrentCatalogue(url,{target,signal:s});a.equal(calls.length,3);});
test('provider diagnostics are bounded, sanitized and independent of playback rows',()=>{const r=C.diagnostics({diagnostics:[{id:'one',status:'ok',count:2},{id:'two',status:'unavailable',count:500},{id:'one',status:'ok',count:9},{id:'<script>',status:'ok',count:1},{id:'three',status:'ok',count:-1}]});a.equal(r.length,3);a.equal(r[0].status,'found');a.equal(r[1].count,0);a.equal(r[2].status,'partial');a.match(C.diagnosticText(r[1]),/недоступен/);});
test('HTTP catalogue diagnostics survive cache without changing array serialization',async()=>{ctx.b25Owner=()=> 'diag-account';ctx.fetch=async()=>new Response(JSON.stringify({version:1,entries:[pending],diagnostics:[{id:'one',status:'ok',count:1},{id:'two',status:'unavailable',count:0}]}),{headers:{'content-type':'application/json'}});const r=await ctx.b109TorrentCatalogue(url,{target,signal:new AbortController().signal});a.equal(r.diagnostics.length,2);a.equal(r.length,1);a.equal(JSON.parse(JSON.stringify(r)).length,1);a.equal((await ctx.b109TorrentCatalogue(url,{target})).diagnostics[1].status,'failed');});
test('health endpoint is explicit and capabilities do not imply playback',()=>{a.equal(ctx.b110HealthEndpoint(url),'https://catalog.example/torznab/v1/health.json');a.throws(()=>ctx.b110HealthEndpoint('https://catalog.example/list.json'));const r=C.diagnostics({diagnostics:[{id:'one',status:'ready',movie:true,episode:false},{id:'two',status:'unsupported'}]});a.equal(r[0].movie,true);a.equal(r[0].episode,false);a.match(C.diagnosticText(r[0]),/фильмы/);a.match(C.diagnosticText(r[1]),/TMDB/);});

test('partial Torznab responses are not cached; explicit refresh bypasses a healthy cache',async()=>{ctx.b25Owner=()=> 'retry-account';let calls=0,partial=true;ctx.fetch=async()=>{calls++;return new Response(JSON.stringify({version:1,entries:[pending],diagnostics:[{id:'one',status:'ok',count:1},...(partial?[{id:'two',status:'unavailable',count:0}]:[])]}),{headers:{'content-type':'application/json'}})};await ctx.b109TorrentCatalogue(url,{target});await ctx.b109TorrentCatalogue(url,{target});a.equal(calls,2);partial=false;await ctx.b109TorrentCatalogue(url,{target});await ctx.b109TorrentCatalogue(url,{target});a.equal(calls,3);await ctx.b109TorrentCatalogue(url,{target,fresh:true});a.equal(calls,4);});

test('failed explicit refresh invalidates prior healthy torrent cache',async()=>{ctx.b25Owner=()=> 'retry-fail-account';let calls=0,partial=false;ctx.fetch=async()=>{calls++;return new Response(JSON.stringify({version:1,entries:[pending],diagnostics:[{id:'one',status:partial?'unavailable':'ok',count:1}]}),{headers:{'content-type':'application/json'}})};await ctx.b109TorrentCatalogue(url,{target});partial=true;await ctx.b109TorrentCatalogue(url,{target,fresh:true});await ctx.b109TorrentCatalogue(url,{target});a.equal(calls,3);});

test('a late Torznab response cannot overwrite a newer catalogue',async()=>{
  ctx.b25Owner=()=> 'race-account';
  const response=title=>new Response(JSON.stringify({version:1,entries:[{...pending,title}]}),{headers:{'content-type':'application/json'}});
  let finishOld;
  ctx.fetch=()=>new Promise(resolve=>{finishOld=()=>resolve(response('Old fixture'))});
  const pendingLookup=ctx.b109TorrentCatalogue(url,{target});
  ctx.fetch=async()=>response('Fresh fixture');
  await ctx.b109TorrentCatalogue(url,{target,fresh:true});
  finishOld();
  a.equal((await pendingLookup)[0].title,'Old fixture');
  ctx.fetch=async()=>{a.fail('Expected the refreshed catalogue in cache')};
  a.equal((await ctx.b109TorrentCatalogue(url,{target}))[0].title,'Fresh fixture');
});

test('signed gateways stream results, preserve one valid release and reject wrong identity or rights',async()=>{
  ctx.b25Owner=()=> 'signed-account';ctx.b109ProviderRevision=1;
  const signed=[{id:'one',name:'One',adapter:'torznab',endpoint:'https://one.example/torznab/v1/catalog.json'},
    {id:'two',name:'Two',adapter:'torznab',endpoint:'https://two.example/torznab/v1/catalog.json'}];
  ctx.b141Connections=()=>signed;
  let release;
  const slow=new Promise(resolve=>{release=resolve});
  ctx.fetch=async value=>{
    if(value.includes('two.example')){await slow;return new Response('',{status:503});}
    return new Response(JSON.stringify({version:1,entries:[pending,{...pending,target:tv},{...pending,hash:'b'.repeat(40),rights:'Unknown'}]}),{headers:{'content-type':'application/json'}});
  };
  const snapshots=[];const rows=await ctx.b141TorrentLookup('',signed,target,{onProgress:r=>{snapshots.push(r);release()}});
  a.equal(snapshots[0].length,1);a.equal(snapshots[0].diagnostics[1].status,'pending');
  a.equal(rows.length,1);a.equal(rows[0].managedGateway,'one');a.equal(rows.diagnostics[1].status,'failed');
});

test('another release keeps recent manual episode matches only during an outage of the same connected parser',async()=>{
  const env=vm.createContext({URL,TextEncoder,TextDecoder,AbortController,DOMException,setTimeout,clearTimeout,Response});
  vm.runInContext(core+endpoints,env);
  let broken=false,empty=false,owner='test-user';
  const provider={adapter:'extension',id:'extension-0',manual:true,name:'Fixture',endpoint:'https://media.example/manifest.json',
    async lookup(t){if(broken)throw Error('offline');return empty?[]:[{...pending,target:t,manualMatch:true,rights:'Check file'}]}};
  const profiles=[provider];
  Object.assign(env,{b109ProviderRevision:1,b25Owner:()=>owner,b141Connections:()=>profiles,b161Manager:{active:()=>profiles}});
  const lookup=(retryMemory,work=tv)=>env.b141TorrentLookup('',profiles,work,{fresh:true,retryMemory});
  const rows=await lookup(),memory={rows,owner,signature:env.b141TorrentSignature('',profiles)};
  a.equal(rows.length,1);
  broken=true;
  const retained=await lookup(memory);
  a.equal(retained.length,1);a.equal(retained[0].hash,h);
  a.equal(retained[0].previousSearch,true);a.equal(retained[0].manualMatch,true);a.equal(retained[0].seedEstimate,null);
  a.equal(retained.diagnostics[0].status,'failed');
  a.equal(C.uniqueReady(C.candidates(tv,retained,[])),null);
  a.equal((await lookup()).length,0);
  a.equal((await lookup(memory,{...tv,episodeNumber:4})).length,0);
  owner='other';a.equal((await lookup(memory)).length,0);owner=memory.owner;
  env.b109ProviderRevision++;a.equal((await lookup(memory)).length,0);env.b109ProviderRevision--;
  a.equal((await lookup({...memory,rows:[{...rows[0],foundAt:Date.now()-600001}]})).length,0);
  broken=false;empty=true;
  a.equal((await lookup(memory)).length,0);
  empty=false;const fresh=await lookup(memory);
  a.equal(fresh.length,1);a.equal(fresh[0].previousSearch,undefined);
});

test('suggested file requires signed discovery and exactly one unambiguous episode',()=>{
  const helpers=html.slice(html.indexOf('function torrentFileMatchesEpisode'),html.indexOf('function openAdjacentEpisodeSource'));
  const pick=vm.runInNewContext(helpers+'\nb141SuggestedTorrentFile');
  const file={id:1,name:'Series.S02E03.mkv',ext:'mkv'},range={id:2,name:'Series.S02E03-04.mp4',ext:'mp4'};
  const candidate={managedGateway:'one',chooseFile:true,torrent:{files:[file,range,{id:3,name:'Sample.S02E03.mp4',ext:'mp4'}]}};
  a.equal(pick(candidate,tv,true),file);a.equal(pick(candidate,tv,false),null);
  a.equal(pick({...candidate,managedGateway:null},tv,true),null);
  a.equal(pick({...candidate,torrent:{files:[file,{...file,id:4,name:'Another.S02E03.mp4'}]}},tv,true),null);
});

test('local .torrent computes only BTIH over the original info bytes',async()=>{
  const {createHash,webcrypto}=require('node:crypto');
  const start=html.indexOf('const B25Torr=(()=>{'),end=html.indexOf('const B25Profiles=(()=>{',start);
  const torrent=vm.runInNewContext(html.slice(start,end)+'\nB25Torr',{Uint8Array});
  const info='d6:lengthi8e4:name8:open.mp412:piece lengthi16384e6:pieces20:'+'a'.repeat(20)+'e';
  const fixture=Buffer.from('d8:announce27:https://tracker.example/abc4:info'+info+'e');
  const expected=createHash('sha1').update(info).digest('hex');
  a.equal(await torrent.torrentMagnet(fixture,webcrypto.subtle),'magnet:?xt=urn:btih:'+expected);
  for(const payload of ['d4:infod4:name8:open.mp4ee','d4:info'+info+'4:info'+info+'e',fixture.toString()+'x','d4:info99999999999:x']){
    await a.rejects(torrent.torrentMagnet(Buffer.from(payload),webcrypto.subtle),/\.torrent/);
  }
});

test('APK can discover without registry and while a remote gateway fails',async()=>{
  const direct={id:'direct',adapter:'direct',endpoint:'direct:catalog',name:'Direct',lookup:async()=>[pending,{...pending,target:tv}]};
  const gateway={id:'gateway',name:'Remote',adapter:'torznab',endpoint:url};
  const sandbox=vm.createContext({URL,TextEncoder,TextDecoder,AbortController,DOMException,setTimeout,clearTimeout,Response,
    b150DirectProviders:[direct],b109ProviderRevision:1,b25Owner:()=> 'isolated',b80CatalogSetting:()=>'',b120Registry:null,
    fetch:async()=>{throw Error('offline')}});
  vm.runInContext(core+endpoints+(html.match(/function b141Connections[^]*?\n}/)[0]),sandbox);
  const search=()=>sandbox.b141TorrentLookup('',sandbox.b141Connections('torznab'),target,{fresh:true});
  a.equal((await search())[0].hash,h);
  sandbox.b120Registry={expiresAt:Date.now()+10000,connections:[gateway]};
  const rows=await search();a.equal(rows.length,1);a.equal(rows[0].managedGateway,'direct');
  a.equal(rows.diagnostics[0].status,'failed');
  sandbox.fetch=async()=>Response.json({version:1,entries:[pending]});
  a.equal((await search()).length,1);
});

test('torrent continuation accepts only an unambiguous sibling in an approved pack',()=>{
  const helpers=html.slice(html.indexOf('function torrentFileMatchesEpisode'),html.indexOf('function openAdjacentEpisodeSource'));
  const file={id:1,name:'Series.S01E01.mp4'},next={...tv,seasonNumber:1,episodeNumber:2};
  const sibling={id:2,name:'Series.S01E02.mp4'},torrent={files:[file,sibling]};
  const pick=vm.runInNewContext(helpers+'\nb151PackFile',{activePlaybackTarget:{...next,episodeNumber:1}});
  a.equal(pick({file,torrent},next),sibling);
  torrent.files.push({...sibling,id:3});a.equal(pick({file,torrent},next),null);
  torrent.files.pop();
  for(const name of ['Series.S01E02-03.mp4','Other.S01E02.mp4','Series.S01E02E03.mp4','Series.S01E02.sample.mp4']){
    sibling.name=name;a.equal(pick({file,torrent},next),null);
  }
});

test('TV pack 1x02 resolves exactly, including late seasons, without matching ranges or other numbering',()=>{
  const helpers=html.slice(html.indexOf('function torrentFileMatchesEpisode'),html.indexOf('function openAdjacentEpisodeSource'));
  const next={...tv,seasonNumber:1,episodeNumber:2};
  const ctx={activePlaybackTarget:{...next,episodeNumber:1}};
  const {pick,follow}=vm.runInNewContext(helpers+'\n({pick:b141SuggestedTorrentFile,follow:b151PackFile})',ctx);
  const file={id:1,name:'Series - 1x01 - Pilot.avi',ext:'avi'};
  const episode={id:2,name:'Series - 1x02 - Getting Settled.avi',ext:'avi'};
  const torrent={files:[file,episode]};
  const candidate={manualMatch:true,chooseFile:true,torrent};
  a.equal(pick(candidate,next,false),episode);
  a.equal(follow({file,torrent},next),episode);
  for(const name of ['1x02-03','1x02x03','1x02 S01E03','1x02.sample','1x02+03','11x02','1920x1080']){
    episode.name='Series - '+name+'.avi';
    a.equal(pick(candidate,next,false),null,name);
    a.equal(follow({file,torrent},next),null,name);
  }
  episode.name='Series - S01E02.avi';
  a.equal(follow({file,torrent},next),null);
  episode.name='Series - 11x02.avi';
  a.equal(pick(candidate,{...next,seasonNumber:11},false),episode);
});

test('archive continuation is opt-in and rejects changed ownership, stale sessions and ambiguous sources',async()=>{
  const fragment=html.slice(html.indexOf('const b152EpisodeMirrors='),html.indexOf('function openAdjacentEpisodeSource'));
  const next={...tv,identityKey:'series'},source={archiveMirror:'https://example.invalid/first.mp4',managedGateway:'classic-direct'};
  const direct={id:'classic-direct'},attempt={phase:'ended'},calls=[];
  let enabled=true,owner='one',resume=false,responses;
  const ctx=vm.createContext({b25Refs:new WeakMap(),playbackSafeUrl:x=>x,b25Owner:()=>owner,
    activePlaybackTarget:{...next,episodeNumber:2},playerAttempt:attempt,modalRevision:1,playerRequestToken:1,
    b23AutoNextEnabled:()=>enabled,document:{hidden:false,createElement:()=>({remove(){},setAttribute(){}})},
    tvfixModalOpen:()=>false,currentView:'player',resumablePlaybackProgress:()=>resume,playbackProgressForTarget:()=>null,
    b17TargetItem:()=>null,b141Connections:()=>[direct],b150DirectProviders:[direct],B25Catalog:C,
    b141TorrentLookup:()=>responses(),startPlayer:(t,ref)=>calls.push([t,ref.url]),AbortController,clearTimeout,setTimeout});
  vm.runInContext(fragment,ctx);
  const ref=ctx.activePlaybackSourceRef=ctx.b152MirrorRef(source);
  const row={...source,key:C.identity(next),archiveMirror:'https://example.invalid/next.mp4'};
  const run=async fn=>{responses=fn;ctx.b151ScheduleTorrentNext({isConnected:true,append(){}},next,attempt,1,0);await new Promise(r=>setImmediate(r))};
  enabled=false;await run(()=>[row]);enabled=true;
  resume=true;await run(()=>[row]);resume=false;
  await run(()=>[row,row]);await run(()=>[{...row,key:'tv:42:2:1'}]);
  await run(()=>{owner='two';return [row]});owner='one';
  await run(()=>{ctx.activePlaybackSourceRef=null;return [row]});ctx.activePlaybackSourceRef=ref;
  a.equal(calls.length,0);
  await run(()=>[row]);a.deepEqual(calls,[[next,row.archiveMirror]]);
});

test('multi-stage episode discovery gets its own bounded deadline and honours immediate cancellation',async()=>{
  const prior=ctx.setTimeout, delays=[];
  ctx.setTimeout=(fn,ms)=>{delays.push(ms);return prior(fn,ms)};
  try{
    for(const episodes of [false,true]){
      const controller=new AbortController();
      const direct={episodes,endpoint:'direct:test',lookup:async(_,signal)=>{
        controller.abort();
        a.equal(signal.aborted,true);
        return [];
      }};
      await a.rejects(ctx.b109TorrentCatalogue('',{direct,target:episodes?tv:target,signal:controller.signal,fresh:true}),/Discovery cancelled/);
    }
    a.deepEqual(delays,[7500,16000]);
  }finally{ctx.setTimeout=prior}
});

test('torrent recommendation accounts for decoder, readiness, peers and backup without changing manual order',()=>{
  const rank=vm.runInNewContext(html.slice(html.indexOf('function b155OrderReleases'),html.indexOf('function b65TorrentAudioOptions'))+';b155OrderReleases');
  const base={compatible:true,quality:720,codec:'H.265',seeds:2};
  const rows=[{hash:'failed',ready:true},{hash:'4k',quality:2160},{hash:'dead',seeds:0},{hash:'slow',discoveryMs:7000},
    {hash:'ok'},{hash:'backup',archiveMirror:'https://example.invalid/v'},{hash:'ready',ready:true}].map(x=>({...base,...x}));
  const ids=a=>a.map(x=>x.hash);
  a.deepEqual(ids(rank([...rows],'failed','',true,{heights:{hevc:1080}})),['ready','backup','ok','slow','dead','4k','failed']);
  a.deepEqual(ids(rank([...rows],null,'',false)),ids(rows));
});

test('archive prefetch uses only next episode metadata and rejects stale or resumed targets',async()=>{
  const fragment=html.slice(html.indexOf('function b157PrefetchMirror'),html.indexOf('async function b152NextMirrors'));
  const next={...tv,identityKey:'series'},source={},calls=[];
  const attempt={request:7,next:Promise.resolve(next)};
  const x=vm.createContext({b25Owner:()=>1,b109ProviderRevision:2,activePlaybackSourceRef:source,playerAttempt:attempt,
    playerRequestToken:7,activePlaybackTarget:next,currentView:'player',document:{hidden:false},b23AutoNextEnabled:()=>true,
    playbackProgressForTarget:()=>null,resumablePlaybackProgress:()=>null,b17TargetItem:()=>null,B25Catalog:C,AbortController,
    b152NextMirrors:async(t,s)=>calls.push([t,s])});
  vm.runInContext(fragment,x);
  x.b157PrefetchMirror(attempt,source);x.b109ProviderRevision++;await Promise.resolve();
  x.resumablePlaybackProgress=()=>true;x.b157PrefetchMirror(attempt,source);await Promise.resolve();
  a.equal(calls.length,0);
  x.resumablePlaybackProgress=()=>null;x.b157PrefetchMirror(attempt,source);await new Promise(r=>setImmediate(r));
  a.equal(calls.length,1);a.equal(calls[0][0],next);
  attempt.nextPrefetch.controller.abort();a.equal(calls[0][1].aborted,true);
});

// Execute the exact scripts composed by the native build, with no external network.
const parserCode=file=>fs.readFileSync(require('node:path').join(__dirname,'../integrations/torznab/workers',file),'utf8');
const parserApi=new Function(parserCode('discovery.mjs').replace(/\nexport \{[^}]+\};\s*$/,'')+'\n'+parserCode('parser-search.js')+
  '\nreturn {parserAddress,parserQueries,parserRows,parserRelease,searchParser}')();
test('native parser URLs constrain loopback, forbid embedded keys and encode the full title',()=>{
  const {parserAddress,parserQueries}=parserApi;
  for(const [kind,port,path] of [['jackett',9117,'/api/v2.0/indexers/all/results'],['prowlarr',9696,'/api/v1/search'],['search',8090,'/search/'],['torsearch',8090,'/torznab/search/']]){
    const url='http://127.0.0.1:'+port;
    a.equal(parserAddress(url,kind),url+path);
    for(const bad of [url+'/settings','http://example.com','https://example.org/?key=x','https://u:p@example.org','http://127.0.0.1:5432','https://example.org/admin'])a.throws(()=>parserAddress(bad,kind));
    const [query]=parserQueries({parser:kind,url:url+path},{...tv,title:'Tom & Jerry #1'});
    a.equal(new URL(query).searchParams.get(kind==='jackett'?'Query':'query'),'Tom & Jerry #1');
    a.deepEqual(parserQueries({parser:kind,url},{...target,title:'https://private.test/?token=value'}),[]);
  }
});
test('Prowlarr and MatriX results match packs, exclude wrong episodes, ignore download URLs',()=>{
  const {parserRows,parserRelease}=parserApi;
  const work={...tv,title:'Сериал',originalTitle:'Example',imdbId:'tt0123456'};
  const [row]=parserRows([{title:'Example.S02E02-E06.1080p.DUB.x265',infoHash:h,seeders:5,imdbId:123456,protocol:'torrent'}],'prowlarr');
  const hit=parserRelease(row,work);
  a.deepEqual([hit.hash,hit.manualMatch,hit.seeds,hit.quality,hit.codec],[h,true,5,1080,'HEVC']);
  for(const patch of [{title:'Example S02E04'},{title:'Example S01E03'},{title:'Example 2x12'},{title:'Example S03-S05'},{title:'Example S02E01-02'},{imdb:99999},{tmdb:99999},{hash:null,magnets:['https://private.test/dl']},{magnets:['magnet:?xt=urn:btih:'+'b'.repeat(40)]}])a.equal(parserRelease({...row,...patch},work),undefined);
  const [matrix]=parserRows([{Title:'Сериал сезон 2',Magnet:'magnet:?xt=urn:btih:'+h,Size:'1.5 GB',Seed:0,IMDBID:'tt0123456'}],'search');
  a.equal(parserRelease(matrix,work).releaseBytes,1610612736);
  a.equal(parserRelease({...matrix,imdb:'tt0123457'},work),undefined);
});
test('parser lookup retains best seed report per swarm, falls back to second title and respects cancellation',async()=>{
  const {searchParser}=parserApi;
  const work={...target,title:'Фильм',originalTitle:'Film',year:1960};
  const p={url:'https://example.org/api/v2.0/indexers/all/results',parser:'jackett'};
  let calls=0;
  const rows=await searchParser(p,work,null,async()=>{
    if(!calls++)throw Error('timeout');
    return {Results:[{Title:'Фильм (1960)',InfoHash:h,Seeders:1},{Title:'Film (1960)',InfoHash:h,Seeders:15},{Title:'Film (2011)',InfoHash:'e'.repeat(40)}]};
  });
  a.equal(calls,2);a.equal(rows.length,1);a.equal(rows[0].seeds,15);
  await a.rejects(searchParser(p,work,AbortSignal.abort(),()=>{calls++}));a.equal(calls,2);
});
