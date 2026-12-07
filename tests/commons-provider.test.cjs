'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const code=html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0];
const B=vm.runInNewContext(code+'\nB24Online',{URL,AbortController,DOMException,TextDecoder,fetch,setTimeout,clearTimeout});
const movie={kind:'movie',mediaType:'movie',tmdbId:123456,title:'PRIVATE'},episode={kind:'episode',mediaType:'tv',tmdbId:123456,seasonNumber:1,episodeNumber:1};
const binding=name=>({video:{value:'http://commons.wikimedia.org/wiki/Special:FilePath/'+encodeURIComponent(name)}});
const json=(value,type='application/json')=>new Response(JSON.stringify(value),{headers:{'content-type':type}});
const info=(overrides={})=>({url:'https://upload.wikimedia.org/wikipedia/commons/a/a0/Example.webm',mime:'video/webm',width:640,height:480,size:10000,extmetadata:{LicenseShortName:{value:'CC BY-SA 4.0'},Artist:{value:'<b>Author</b>'}},...overrides});
const page=(overrides={})=>({ns:6,title:'File:Example.webm',imageinfo:[info()],...overrides});
function fixture({bindings=[binding('Example.webm')],pages=[page()],firstError=false}={}){const calls=[];return {calls,fetcher:async(url,options)=>{calls.push({url,options});const u=new URL(url);if(u.hostname==='query.wikidata.org'){if(firstError)return new Response('unavailable',{status:503});return json({results:{bindings}},'application/sparql-results+json; charset=UTF-8')}if(u.hostname==='commons.wikimedia.org')return json({query:{pages}});if(u.hostname==='www.wikidata.org'&&!firstError)return json({query:{search:[]}});throw Error('unexpected host')}}}
test('discover exact full movie by TMDB ID, then use returned licensed original',async()=>{const f=fixture(),rows=await B.commonsLookup(movie,f.fetcher);assert.equal(rows.length,1);assert.equal(rows[0].format,'webm');assert.equal(rows[0].quality,'480p');assert.match(rows[0].attribution,/CC BY-SA 4.0.*Author.*commons.wikimedia.org/);assert.equal(rows[0].providerEndpoint,undefined);const query=new URL(f.calls[0].url).searchParams.get('query');assert.match(query,/P4947 "123456"/);assert.match(query,/Q89347362/);assert.match(query,/FILTER NOT EXISTS.*Q622550/);assert.match(query,/DeprecatedRank/);assert.equal(new URL(f.calls[1].url).searchParams.get('titles'),'File:Example.webm');for(const c of f.calls){assert.equal(c.options.credentials,'omit');assert.equal(c.options.redirect,'error');assert.equal(c.options.headers.Authorization,undefined);assert.ok(!c.url.includes('PRIVATE'))}});
test('no network for episode, missing or invalid identifier',async()=>{const f=fixture();for(const t of [episode,null,{...movie,tmdbId:'1 OR 1'}])assert.equal((await B.commonsLookup(t,f.fetcher)).length,0);assert.equal(f.calls.length,0)});
test('empty exact lookup is not a failure and skips Commons metadata',async()=>{const f=fixture({bindings:[]});assert.equal((await B.commonsLookup(movie,f.fetcher)).length,0);assert.equal(f.calls.length,2)});
test('reject untrusted and malformed file identifiers, do not request arbitrary hosts',async()=>{const f=fixture({bindings:[{video:{value:'https://evil.example/wiki/Special:FilePath/A.webm'}},binding('A|B.webm'),binding('A.jpg'),binding('../A.webm'),binding('A#B.webm')]});assert.equal((await B.commonsLookup(movie,f.fetcher)).length,0);assert.equal(f.calls.length,2)});
test('unknown license, wrong host, wrong MIME, and nonmatching title are rejected',async()=>{for(const p of [page({title:'File:Different.webm'}),page({imageinfo:[info({mime:'text/html'})]}),page({imageinfo:[info({url:'https://evil.example/A.webm'})]}),page({imageinfo:[info({url:'https://upload.wikimedia.org/wikipedia/commons/a/a0/Example.webm?token=x'})]}),page({imageinfo:[info({extmetadata:{LicenseShortName:{value:'All rights reserved'}}})]})]){const f=fixture({pages:[p]});assert.equal((await B.commonsLookup(movie,f.fetcher)).length,0)}});
test('duplicate file claims only request one file and preserve direct URL',async()=>{const f=fixture({bindings:[binding('Example.webm'),binding('Example.webm')]});assert.equal((await B.commonsLookup(movie,f.fetcher)).length,1);assert.equal(new URL(f.calls[1].url).searchParams.get('titles'),'File:Example.webm')});
test('built-in provider works with zero configured catalogs',async()=>{const f=fixture();const r=await B.lookupAll([],movie,f.fetcher,undefined,null,{commons:true});assert.equal(r.total,1);assert.equal(r.rows.length,1);assert.equal(r.reports[0].status,'found');assert.equal(r.failed,0)});
test('Commons failure does not hide a successful external provider',async()=>{const f=fixture({firstError:true});const r=await B.lookupAll(['https://external.example/'],movie,f.fetcher,undefined,null,{commons:true,load:async()=>[{url:'https://media.example/movie.mp4',format:'mp4',label:'Test',provider:'External'}]});assert.equal(r.total,2);assert.equal(r.rows.length,1);assert.equal(r.failed,1);assert.equal(r.reports[1].status,'failed')});
test('disabled built-in provider does not make a network request',async()=>{const f=fixture();const r=await B.lookupAll([],movie,f.fetcher,undefined,null,{commons:false});assert.equal(r.total,0);assert.equal(f.calls.length,0)});
test('already cancelled request sends no network traffic',async()=>{const f=fixture(),ctl=new AbortController();ctl.abort();await assert.rejects(B.commonsLookup(movie,f.fetcher,ctl.signal),{name:'AbortError'});assert.equal(f.calls.length,0)});
const role=id=>({datavalue:{value:{id}}});
const claim=(value,roles=['Q89347362'],rank='normal')=>({rank,mainsnak:{datavalue:{value}},qualifiers:{P3831:roles.map(role)}});
function fallbackFixture(claims){const calls=[];return {calls,fetcher:async(url,options)=>{const u=new URL(url);calls.push({u,options});if(u.hostname==='query.wikidata.org')return new Response('unavailable',{status:503});if(u.hostname==='www.wikidata.org'){if(u.searchParams.get('action')==='query')return json({query:{search:[{title:'Q42'},{title:'NotQ'}]}});return json({entities:{Q42:{id:'Q42',claims}}})}if(u.hostname==='commons.wikimedia.org')return json({query:{pages:[page()]}});throw Error('unexpected host')}}}
test('fallback uses separate Wikidata API and checks exact TMDB claim and qualified full video',async()=>{const f=fallbackFixture({P4947:[claim('123456')],P10:[claim('Example.webm'),claim('Trailer.webm',['Q89347362','Q622550']),claim('Old.webm',['Q89347362'],'deprecated')]});const r=await B.commonsLookup(movie,f.fetcher);assert.equal(r.length,1);assert.equal(f.calls[1].u.searchParams.get('srsearch'),'haswbstatement:P4947=123456');assert.equal(f.calls[2].u.searchParams.get('ids'),'Q42');assert.equal(f.calls[3].u.searchParams.get('titles'),'File:Example.webm');assert.ok(f.calls.every(c=>c.options.credentials==='omit'))});
test('fallback rejects mismatched identifier and trailer-only claims',async()=>{for(const claims of [{P4947:[claim('999')],P10:[claim('Example.webm')]},{P4947:[claim('123456')],P10:[claim('Example.webm',['Q622550'])]},{P4947:[claim('123456',[],'deprecated')],P10:[claim('Example.webm')]}]){const f=fallbackFixture(claims);assert.equal((await B.commonsLookup(movie,f.fetcher)).length,0);assert.equal(f.calls.length,3)}});
const derivative=(overrides={})=>({src:'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a0/Example.webm/Example.webm.480p.vp9.webm',type:'video/webm; codecs="vp9, opus"',width:640,height:480,...overrides});
test('real Commons imageinfo tracking metadata is stripped before matching the original and transcodes',async()=>{
  const decorated=info().url+'?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=original';
  const fixtureFor=url=>fixture({pages:[page({imageinfo:[info({url})],videoinfo:[{derivatives:[derivative()]}]})]});
  const r=await B.commonsLookup(movie,fixtureFor(decorated).fetcher);
  assert.equal(r.length,2);assert.equal(r.at(-1).url,info().url);
  assert.equal((await B.commonsLookup(movie,fixtureFor(decorated+'&token=x').fetcher)).length,0);
});
test('only exact advertised VP9 derivatives offered; preserve original and attribution',async()=>{const f=fixture({pages:[page({videoinfo:[{derivatives:[derivative(),derivative({src:'https://evil.example/Example.webm'}),derivative({src:'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a0/Other.webm/Other.webm.480p.vp9.webm'}),derivative({width:4000}),derivative({type:'text/html'})]}]})]});const r=await B.commonsLookup(movie,f.fetcher);assert.equal(r.length,2);assert.equal(r[0].technical.videoCodec,'VP9');assert.match(r[0].url,/480p.vp9.webm$/);assert.equal(r[1].url,info().url);assert.equal(r[0].attribution,r[1].attribution);assert.equal(new URL(f.calls[1].url).searchParams.get('viprop'),'derivatives')});
test('browse normalizes exact IDs, skips invalid labels, limits pages and deduplicates',async()=>{const calls=[];const fetcher=async(url,o)=>{calls.push({url,o});return json({results:{bindings:[{id:{value:'42'},filmLabel:{value:'Classic'}},{id:{value:'42'},filmLabel:{value:'Classic'}},{id:{value:'-1'},filmLabel:{value:'Wrong'}},{id:{value:'43'},filmLabel:{value:'Q43'}}]}},'application/sparql-results+json')};const r=await B.commonsBrowse(fetcher,undefined,{page:2});assert.equal(r.length,1);assert.equal(r[0].id,42);assert.match(new URL(calls[0].url).searchParams.get('query'),/LIMIT 24 OFFSET 48/);assert.equal(calls[0].o.credentials,'omit');await assert.rejects(B.commonsBrowse(fetcher,undefined,{page:10}));assert.equal(calls.length,1)});
test('browse aborted before request does not contact external API',async()=>{const ctl=new AbortController();ctl.abort();await assert.rejects(B.commonsBrowse(()=>{throw Error('unexpected request')},ctl.signal),{name:'AbortError'})});

test('legacy Ogg and MPEG films only expose advertised matching WebM derivatives',async()=>{
 for(const [ext,mime] of [['ogv','video/ogg'],['mpeg','video/mpeg'],['mpg','video/mpeg']]){
  const name='Example.'+ext,original='https://upload.wikimedia.org/wikipedia/commons/a/a0/'+name;
  const d=derivative({src:'https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a0/'+name+'/'+name+'.480p.webm',type:'video/webm; codecs="vp8, vorbis"'});
  const f=fixture({bindings:[binding(name)],pages:[page({title:'File:'+name,imageinfo:[info({url:original,mime})],videoinfo:[{derivatives:[d,d,derivative()]}]})]});
  const r=await B.commonsLookup(movie,f.fetcher);assert.equal(r.length,1);assert.equal(r[0].url,d.src);assert.equal(r[0].technical.videoCodec,'VP8');assert.equal(r[0].technical.audioCodec,'Vorbis');assert.equal(r[0].format,'webm');
  const missing=fixture({bindings:[binding(name)],pages:[page({title:'File:'+name,imageinfo:[info({url:original,mime})]})]});assert.equal((await B.commonsLookup(movie,missing.fetcher)).length,0);
 }
});
test('original filename must match file claim; an unrelated media URL is rejected',async()=>{const f=fixture({pages:[page({imageinfo:[info({url:'https://upload.wikimedia.org/wikipedia/commons/a/a0/Wrong.webm'})]})]});assert.equal((await B.commonsLookup(movie,f.fetcher)).length,0)});
const ref={provider:'Wikimedia Commons',format:'webm',url:info().url};
const header=new Uint8Array([26,69,223,163,1,2,3,4,5,6,7,8]);
const bytes=(body=header,status=206,headers={})=>new Response(body,{status,headers:{'content-type':'video/webm','content-range':'bytes 0-63/800',...headers}});
test('open-video probe verifies binary signature and range without credentials or redirects',async()=>{let response;const r=await B.commonsProbe(ref,async(u,o)=>{assert.equal(u,ref.url);assert.equal(o.headers.Range,'bytes=0-63');assert.equal(o.credentials,'omit');assert.equal(o.redirect,'error');assert.equal(o.referrerPolicy,'no-referrer');response=bytes();return response});assert.equal(r.kind,'verified');assert.equal(r.range,true);assert.equal(response.bodyUsed,true);assert.match(B.commonsProbeMessage(r),/Декодирование проверяется/)});
test('open-video probe rejects fake MIME, incorrect signatures and HTTP errors',async()=>{for(const [response,kind] of [[bytes(new Uint8Array(12)),'signature'],[bytes(header,200,{'content-type':'text/html'}),'type'],[bytes(header,403),'http']])assert.equal((await B.commonsProbe(ref,async()=>response)).kind,kind)});
test('no range claim for full response or impossible range',async()=>{for(const response of [bytes(header,200),bytes(header,206,{'content-range':'bytes 0-80/80'}),bytes(header,206,{'content-range':'bytes 0-2/800'})]){const r=await B.commonsProbe(ref,async()=>response);assert.equal(r.kind,'verified');assert.equal(r.range,false)}});
test('probe rejects external providers, wrong host, token URLs and already cancelled work',async()=>{const fetcher=()=>{throw Error('must not fetch')};for(const r of [{...ref,provider:'Other'},{...ref,providerEndpoint:'https://other.example/'},{...ref,url:'https://other.example/film.webm'},{...ref,url:ref.url+'?token=a'}])assert.equal((await B.commonsProbe(r,fetcher)).kind,'invalid');const ctl=new AbortController();ctl.abort();assert.equal((await B.commonsProbe(ref,fetcher,ctl.signal)).kind,'cancelled')});
test('active cancellation exits probe and an ordinary network failure is not claimed to be CORS',async()=>{const ctl=new AbortController(),pending=B.commonsProbe(ref,async(_u,o)=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})),ctl.signal);ctl.abort();assert.equal((await pending).kind,'cancelled');assert.equal((await B.commonsProbe(ref,async()=>{throw Error('network')})).kind,'network')});
test('MP4 signature is supported only with matching media MIME',async()=>{const r=await B.commonsProbe({...ref,format:'mp4',url:ref.url.replace('.webm','.mp4')},async()=>bytes(new Uint8Array([0,0,0,24,102,116,121,112,105,115,111,109]),206,{'content-type':'video/mp4'}));assert.equal(r.kind,'verified')});

test('two independently published full films have three known 360/480/720p variants without API access',()=>{
 for(const [id,file,hash] of [[891761,'Sprite_Fright_-_Blender_Open_Movie-full_movie.webm','7/76'],[1062079,'Charge_-_Blender_Open_Movie-full_movie.webm','7/7a']]){
  const rows=B.openFilms({...movie,tmdbId:id});assert.equal(rows.length,3);assert.deepEqual(Array.from(rows,r=>r.quality),['360p','480p','720p']);
  for(const [i,r] of rows.entries()){assert.equal(r.url,`https://upload.wikimedia.org/wikipedia/commons/transcoded/${hash}/${file}/${file}.${[360,480,720][i]}p.vp9.webm`);assert.equal(r.provider,'Wikimedia Commons');assert.match(r.attribution,/CC BY 4\.0.*Blender|Blender.*CC BY 4\.0/);assert.equal(r.technical.videoCodec,'VP9');assert.equal(r.providerEndpoint,undefined);}
  assert.equal(B.openFilms({...episode,tmdbId:id}).length,0);
 }
});
test('real network checker separates failed discovery from playable prefix of independently published video',async()=>{
 const {checkMovie}=require('../tools/check_commons_live.cjs'),rows=B.openFilms({...movie,tmdbId:891761});
 const calls=[];const r=await checkMovie(891761,{engine:{openFilms:()=>rows,commonsLookup:async()=>{throw Error('DNS')},commonsProbe:async(row)=>{calls.push(row.quality);return {kind:'verified',range:true}}},log:()=>{}});
 assert.equal(r.dynamic.status,'network_or_api_error');assert.equal(r.published.verified,1);assert.equal(r.playbackPrefixVerified,true);assert.deepEqual(calls,['480p']);
});
test('live checker retries alternative qualities and avoids duplicate requests',async()=>{
 const {checkMovie}=require('../tools/check_commons_live.cjs'),rows=B.openFilms({...movie,tmdbId:1062079});const calls=[];
 const r=await checkMovie(1062079,{engine:{openFilms:()=>rows,commonsLookup:async()=>rows,commonsProbe:async(row)=>{calls.push(row.quality);return row.quality==='360p'?{kind:'verified',range:false}:{kind:'http',status:503}}},log:()=>{}});
 assert.deepEqual(calls,['480p','360p']);assert.equal(r.dynamic.verified,1);assert.equal(r.dynamic.range,0);assert.equal(r.published.verified,1);
});
test('live checker never claims video when discovery and published variants cannot be reached',async()=>{
 const {checkMovie}=require('../tools/check_commons_live.cjs'),rows=B.openFilms({...movie,tmdbId:891761});
 const r=await checkMovie(891761,{engine:{openFilms:()=>rows,commonsLookup:async()=>[],commonsProbe:async()=>({kind:'network'})},log:()=>{}});assert.equal(r.playbackPrefixVerified,false);assert.equal(r.dynamic.status,'empty');assert.equal(r.published.verified,0);
});


test('empty SPARQL result falls back to entity claims and reports stages without private text',async()=>{
 const f=fallbackFixture({P4947:[claim('123456')],P10:[claim('Example.webm')]});const stages=[];
 const rows=await B.commonsLookup(movie,(url,opts)=>new URL(url).hostname==='query.wikidata.org'?Promise.resolve(json({results:{bindings:[]}},'application/sparql-results+json')):f.fetcher(url,opts),undefined,{onStage:s=>stages.push(s)});
 assert.equal(rows.length,1);assert.deepEqual(Array.from(stages,x=>x.stage+':'+x.status),['sparql:empty','entity_search:found','entity_claims:found','metadata:found','result:found']);assert.ok(!JSON.stringify(stages).includes('PRIVATE'));
});
test('API errors are not mistaken for an empty catalogue and diagnostics exclude arbitrary error text',async()=>{
 const stages=[];await assert.rejects(B.commonsLookup(movie,async url=>new URL(url).hostname==='query.wikidata.org'?new Response('secret',{status:503}):json({error:{info:'SECRET'}}),undefined,{onStage:s=>stages.push(s)}));
 assert.deepEqual(Array.from(stages,x=>x.stage+':'+x.status),['sparql:http_503','fallback:api_error']);assert.ok(!JSON.stringify(stages).includes('SECRET'));
});
test('metadata rejected by license or format is distinguishable from no claims',async()=>{
 const f=fixture({pages:[page({imageinfo:[info({mime:'text/html'})]})]});const stages=[];assert.equal((await B.commonsLookup(movie,f.fetcher,undefined,{onStage:s=>stages.push(s)})).length,0);assert.equal(stages.at(-1).status,'no_eligible_video');
});
test('Wikimedia entity payload permits bounded larger claims but rejects over 512 KiB',async()=>{
 const f=fallbackFixture({P4947:[claim('123456')],P10:[claim('Example.webm')]});
 const oversized=async (url,opts)=>{if(new URL(url).searchParams.get('action')==='wbgetentities')return json({pad:'x'.repeat(530000)});return f.fetcher(url,opts)};
 const stages=[];await assert.rejects(B.commonsLookup(movie,oversized,undefined,{onStage:s=>stages.push(s)}));assert.equal(stages.at(-1).status,'payload_limit');
 const larger=async (url,opts)=>{if(new URL(url).searchParams.get('action')==='wbgetentities')return json({entities:{Q42:{id:'Q42',claims:{P4947:[claim('123456')],P10:[claim('Example.webm')]}}},pad:'x'.repeat(150000)});return f.fetcher(url,opts)};
 assert.equal((await B.commonsLookup(movie,larger)).length,1);
});
test('diagnostic observer exceptions cannot break lookup',async()=>{const f=fixture();assert.equal((await B.commonsLookup(movie,f.fetcher,undefined,{onStage:()=>{throw Error('observer')}})).length,1)});

const variant=(quality,extra={})=>({...ref,quality,url:ref.url.replace('Example.webm',quality+'.webm'),...extra});
test('quality probe ranks only safe Wikimedia variants, caps work at three and never queries external sources',async()=>{
 const rows=[variant('720p'),variant('1080p'),variant('360p'),variant('480p'),variant('2160p'),variant('480p'),variant('240p',{provider:'Other'}),variant('240p',{providerEndpoint:'https://example.com/'}),variant('240p',{url:'https://evil.example/240p.webm'})];
 const calls=[];const chosen=B.commonsProbeCandidates(rows);assert.deepEqual(Array.from(chosen,r=>r.quality),['480p','360p','720p']);
 const answer=await B.commonsProbeVariants(rows,async url=>{calls.push(url);return url.includes('480p')?bytes(header,503):bytes()});
 assert.equal(answer.kind,'verified');assert.equal(answer.source.quality,'360p');assert.equal(answer.attempts.length,2);assert.equal(calls.length,2);
});
test('quality probe prioritizes lower data use when the connection reports it',async()=>{
 const rows=['720p','480p','360p','240p'].map(q=>variant(q));
 const connection={saveData:true};const requests=[];
 const chosen=B.commonsProbeCandidates(rows,connection);
 assert.deepEqual(Array.from(chosen,r=>r.quality),['360p','240p','480p']);
 const answer=await B.commonsProbeVariants(rows,async url=>{requests.push(url);return bytes()},undefined,{connection});
 assert.equal(answer.source.quality,'360p');assert.equal(requests.length,1);
});
test('quality probe stops after three failures and does not claim playable video',async()=>{
 const rows=['240p','360p','480p','720p'].map(q=>variant(q));let calls=0;
 const result=await B.commonsProbeVariants(rows,async()=>{calls++;return bytes(header,503)});assert.equal(result.kind,'unavailable');assert.equal(result.attempts.length,3);assert.equal(calls,3);assert.equal(result.source,undefined);
});
test('quality probe stops on stale view or cancellation before a second request',async()=>{
 const rows=['480p','360p'].map(q=>variant(q));let valid=true,calls=0;
 const result=await B.commonsProbeVariants(rows,async()=>{calls++;valid=false;return bytes() },undefined,{valid:()=>valid});assert.equal(result.kind,'cancelled');assert.equal(calls,1);assert.equal(result.source,undefined);
 const ctl=new AbortController();ctl.abort();assert.equal((await B.commonsProbeVariants(rows,()=>{throw Error('must not fetch')},ctl.signal)).kind,'cancelled');
});

test('Wikimedia rate limit stops discovery fallback and throttles a second title',async()=>{
 const calls=[];const fetcher=async url=>{calls.push(url);return new Response('',{status:429,headers:{'Retry-After':'120'}})};
 const observer=[];
 await assert.rejects(B.commonsLookup(movie,fetcher,undefined,{onStage:s=>observer.push(s)}),{catalogCode:'http_429'});
 assert.deepEqual(observer.map(s=>s.status),['http_429']);
 await assert.rejects(B.commonsLookup({...movie,tmdbId:123457},fetcher),{catalogCode:'http_429'});
 assert.equal(calls.length,1);
});
test('quality probes respect HTTP 429 rather than probing another quality on the same host',async()=>{
 const variants=B.openFilms({...movie,tmdbId:891761});let calls=0;
 const result=await B.commonsProbeVariants(variants,async()=>{calls++;return new Response('',{status:429})});
 assert.equal(result.kind,'unavailable');assert.equal(calls,1);
});

test('Commons imageinfo attribution parameters are stripped before accepting the exact original and its derivative',async()=>{
 const online=vm.runInNewContext(code+'\nB24Online',{URL,AbortController,DOMException,TextDecoder,fetch,setTimeout,clearTimeout});
 const tag='?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=original';
 const url=info().url;
 const metadata=query=>page({imageinfo:[info({url:url+query})],videoinfo:[{derivatives:[derivative()]}]});
 const rows=await online.commonsLookup(movie,fixture({pages:[metadata(tag)]}).fetcher);
 assert.deepEqual(Array.from(rows,r=>r.url),[derivative().src,url]);
 for(const query of [tag+'&token=private',tag+'&utm_content=original',tag.replace('imageinfo','other'),'?utm_content=original']){
  assert.equal((await online.commonsLookup(movie,fixture({pages:[metadata(query)]}).fetcher)).length,0);
 }
});
