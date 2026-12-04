const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path'),shell=path.join(__dirname,'../index.html');
const code=fs.existsSync(shell)?fs.readFileSync(shell,'utf8').match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0]:fs.readFileSync(path.join(__dirname,'online-core.js'),'utf8');
const B=vm.runInNewContext(code+'\nB24Online',{URL,AbortController,TextDecoder,fetch,setTimeout,clearTimeout});
const movie={kind:'movie',mediaType:'movie',tmdbId:10378},episode={kind:'episode',mediaType:'tv',tmdbId:1396,seasonNumber:1,episodeNumber:3};
const json=v=>JSON.parse(JSON.stringify(v));const src={url:'https://video.example/movie.mp4',format:'mp4',label:'Film',quality:'1080p',audio:'Русский'};
const envelope=(t,rows=[src])=>({version:1,target:json(B.identity(t)),sources:rows});
const response=v=>new Response(JSON.stringify(v),{headers:{'content-type':'application/json'}});
test('exact film identity and open film',()=>{assert.deepEqual(json(B.identity(movie)),{media:'movie',tmdbId:10378});assert.deepEqual(Array.from(B.openFilms(movie), x=>x.format),['mp4','webm']);assert.equal(B.openFilms(movie)[0].url,'https://media.w3.org/2010/05/bunny/movie.mp4');assert.match(B.openFilms(movie)[0].attribution,/CC BY/)});
test('series, film collision and invalid IDs cannot match open film',()=>{assert.equal(B.openFilms({...episode,tmdbId:10378}).length,0);assert.equal(B.identity({...movie,tmdbId:'010378'}),null);assert.equal(B.identity({...episode,episodeNumber:0}),null)});
test('exact episode identity',()=>assert.deepEqual(json(B.identity(episode)),{media:'tv',tmdbId:1396,season:1,episode:3}));
test('HTTPS endpoint rejects credentials, tokens, HTTP and fragments',()=>{for(const x of ['http://a.example/','https://u:p@a.example/','https://a.example/?token=x','https://a.example/#x','javascript:alert(1)'])assert.throws(()=>B.endpoint(x));assert.equal(B.endpoint('https://a.example/api'),'https://a.example/api')});
test('formats, expiry and malformed URLs',()=>{for(const raw of [{...src,format:'iframe'},{...src,url:'http://a.example/'},{...src,url:'https://u:p@a.example/'},{...src,expiresAt:10},{...src,expiresAt:'9999999999999'}])assert.equal(B.row(raw,'test',20),null);assert.equal(B.row({...src,format:'hls',expiresAt:100},'test',20).format,'hls')});
test('quality and audio variants preserved, duplicate exact variants removed',()=>{const rows=[B.row(src,'a'),B.row(src,'b'),B.row({...src,audio:'Оригинал'},'a')];assert.equal(B.merge(rows).length,2)});
test('reject mismatched film, episode and response version',()=>{for(const x of [envelope(movie),{...envelope(episode),target:{...B.identity(episode),episode:4}},{...envelope(episode),version:2}])assert.throws(()=>B.normalize(x,B.identity(episode),'test'))});
test('bound rows and metadata, preserve signed media URL',()=>{assert.throws(()=>B.normalize(envelope(movie,Array(31).fill(src)),B.identity(movie),'test'));const r=B.row({...src,url:'https://a.example/v?signature=x',label:'a'.repeat(500)},'test');assert.equal(r.label.length,100);assert.match(r.url,/signature=x/)});
test('remote lookup only sends exact target, no session credentials or redirect',async()=>{let options;const rows=await B.lookup('https://api.example/sources',{...episode,title:'PRIVATE',libraryId:'PRIVATE'},async(u,o)=>{options=o;assert.equal(u,'https://api.example/sources?media=tv&tmdbId=1396&season=1&episode=3');return response(envelope(episode))});assert.equal(rows.length,1);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');assert.equal(options.referrerPolicy,'no-referrer');assert.equal(options.headers.Authorization,undefined)});
test('provider errors and wrong MIME do not become playable',async()=>{await assert.rejects(B.lookup('https://api.example/',movie,async()=>new Response('no',{status:403})));await assert.rejects(B.lookup('https://api.example/',movie,async()=>new Response('<html>')))});
test('response size is enforced during stream consumption',async()=>{await assert.rejects(B.lookup('https://api.example/',movie,async()=>new Response('a'.repeat(132000),{headers:{'content-type':'application/json'}})),/слишком большой/)});
test('no lookup without valid identity',async()=>assert.equal((await B.lookup('https://api.example/',{kind:'movie'},()=>{throw Error('must not fetch')})).length,0));
test('external cancellation propagated',async()=>{const c=new AbortController();const p=B.lookup('https://api.example/',movie,async(_u,o)=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})),c.signal);c.abort();await assert.rejects(p,/aborted/)});
test('up to three distinct endpoints, legacy single string accepted',()=>{assert.equal(B.endpoints('https://a.example/\nhttps://a.example/\nhttps://b.example/').length,2);assert.throws(()=>B.endpoints(['https://a.example/','https://b.example/','https://c.example/','https://d.example/']));assert.throws(()=>B.endpoints('https://a.example/?token=x'))});
test('parallel providers isolate failure and preserve successful source',async()=>{const r=await B.lookupAll(['https://a.example/','https://b.example/'],movie,async u=>u.includes('a.example')?new Response('no',{status:503}):response(envelope(movie)));assert.equal(r.failed,1);assert.equal(r.total,2);assert.equal(r.rows.length,1);assert.equal(r.rows[0].provider,'b.example')});
test('format preference changes order without losing alternatives',()=>{const r=[B.row(src,'a'),B.row({...src,format:'hls'},'b')];assert.equal(B.ordered(r,'hls')[0].format,'hls');assert.equal(r[0].format,'mp4');assert.equal(B.ordered(r,'hls').length,2)});
const prev={format:'mp4',audio:'Русский',quality:'1080p',providerEndpoint:'https://a.example/'};
const nextRow={...src,provider:'a.example',providerEndpoint:prev.providerEndpoint,expiresAt:null};
const result=(rows,failed=0)=>({rows,total:1,failed});
test('online next requires one exact variant from same endpoint',()=>{assert.equal(B.autoCandidate(result([nextRow]),prev),nextRow);for(const r of [result([]),result([nextRow,nextRow]),result([nextRow],1),result([{...nextRow,providerEndpoint:'https://b.example/'}]),result([{...nextRow,audio:'Other'}]),result([{...nextRow,quality:'720p'}]),result([{...nextRow,format:'hls'}])])assert.equal(B.autoCandidate(r,prev),null)});
test('online next refuses soon-expiring or invalid links',()=>{assert.equal(B.autoCandidate(result([{...nextRow,expiresAt:11000}]),prev,1000),null);assert.equal(B.autoCandidate(result([{...nextRow,url:'http://unsafe.example/'}]),prev),null)});
test('provider endpoint identity survives lookup even for equal host paths',async()=>{const r=await B.lookupAll(['https://a.example/one','https://a.example/two'],movie,async u=>response(envelope(movie,[{...src,url:u.includes('/one')?'https://v.example/one.mp4':'https://v.example/two.mp4'}])));assert.equal(r.rows.length,2);assert.notEqual(r.rows[0].providerEndpoint,r.rows[1].providerEndpoint)});

test('expanded open films match exact movie IDs and use credited Wikimedia variants',()=>{
 for(const [id,file] of [[45745,'Sintel_movie_4K.webm'],[133701,'Tears_of_Steel_1080p.webm']]){
  const rows=B.openFilms({...movie,tmdbId:id});assert.equal(rows.length,1);
  assert.equal(new URL(rows[0].url).hostname,'upload.wikimedia.org');
  assert.ok(rows[0].url.endsWith('/'+file+'.480p.vp9.webm'));
  assert.equal(rows[0].format,'webm');assert.match(rows[0].attribution,/CC BY 3.0/);
  assert.equal(B.openFilms({...episode,tmdbId:id}).length,0);
 }
 assert.equal(B.openFilms({...movie,tmdbId:999}).length,0);
});

test('public domain Wikimedia films use exact movie identities and known VP9 metadata',()=>{
  for(const tmdbId of [775,234]){
    const movie={kind:'movie',mediaType:'movie',tmdbId};
    const [source]=B.openFilms(movie);
    assert.equal(source.technical.videoCodec,'VP9');
    assert.equal(source.technical.height,480);
    assert.match(source.attribution,/Общественное достояние.*commons.wikimedia.org/);
    assert.equal(B.openFilms({...movie,kind:'episode',mediaType:'tv',seasonNumber:1,episodeNumber:1}).length,0);
  }
});

test('canonical decimal TMDB IDs from saved progress normalize without losing identity',()=>{assert.deepEqual(json(B.identity({...movie,tmdbId:'10378'})),json(B.identity(movie)));assert.deepEqual(json(B.identity({...episode,tmdbId:'1396'})),json(B.identity(episode)));for(const id of [' 10378','+10378','10378.0','1e4','9007199254740992','0','',true])assert.equal(B.identity({...movie,tmdbId:id}),null);assert.deepEqual(json(B.openFilms({...movie,tmdbId:'10378'})),json(B.openFilms(movie)))});
test('provider progress yields a usable variant before the last catalogue returns',async()=>{
  let release;
  const slow=new Promise(resolve=>{release=resolve});
  let first;
  const progress=new Promise(resolve=>{first=resolve});
  const all=B.lookupAll(['https://fast.example/','https://slow.example/'],movie,async u=>{
    if(u.includes('slow.example'))await slow;
    return response(envelope(movie,[{...src,url:u.includes('slow.example')?'https://v.example/slow.mp4':'https://v.example/fast.mp4'}]));
  },undefined,(snapshot,count)=>{if(count===1)first(snapshot)});
  const observed=await progress;
  assert.equal(observed.rows.length,1);
  assert.equal(observed.rows[0].provider,'fast.example');
  release();
  assert.equal((await all).rows.length,2);
});

test('duplicate signed URL keeps the shortest explicitly declared lifetime',()=>{
  const rows=[{...src,expiresAt:null},{...src,expiresAt:500},{...src,expiresAt:200}];
  for(const order of [rows,[...rows].reverse()])assert.equal(B.merge(order,100)[0].expiresAt,200);
});
test('refresh accepts one current copy of the exact variant and refuses ambiguity',()=>{
  const previous={...src,provider:'test',expiresAt:100};
  const renewed={...src,url:'https://video.example/new.mp4?expires=2000',expiresAt:2000};
  assert.equal(B.replacement([previous,renewed],previous,101)?.url,renewed.url);
  assert.equal(B.replacement([{...renewed,audio:'Другой'}],previous,101),null);
  assert.equal(B.replacement([renewed,{...renewed,url:'https://video.example/other.mp4'}],previous,101),null);
});

test('shared URL constrains every variant without changing its provider',()=>{
  const variants=[{...src,provider:'Dub',expiresAt:500},{...src,audio:'Оригинал',provider:'Original',expiresAt:200}];
  const rows=B.merge(variants,100);
  assert.deepEqual(json(rows.map(r=>[r.provider,r.expiresAt,r.audio])),[['Dub',200,'Русский'],['Original',200,'Оригинал']]);
  assert.equal(B.merge(variants,200).length,0);
  assert.equal(B.replacement(variants,{...variants[0]},200),null);
});
test('expired duplicate can restrict a sibling reported by another provider',async()=>{
  const expired=Date.now()-1;
  const rows=await B.lookupAll(['https://a.example/','https://b.example/'],movie,async u=>response(envelope(movie,[u.includes('a.example')?{...src,expiresAt:expired}:{...src,audio:'Original'}])));
  assert.equal(rows.failed,0);
  assert.equal(rows.rows.length,0);
});

test('version technical metadata is allowlisted, bounded and never inferred from title',()=>{
 const r=B.row({...src,technical:{width:1920,height:1080,hdr:'HDR10',bitrateBps:68e5,sizeBytes:1e9,videoCodec:'H.265',audioCodec:'AAC',
   audioChannels:6,subtitleLanguages:['ru','en-US','ru','https://invalid'],secret:'drop'}},'fixture');
 const info=json(r.technical);
 assert.deepEqual(info,{width:1920,height:1080,bitrateBps:68e5,sizeBytes:1e9,audioChannels:6,hdr:'HDR10',videoCodec:'H.265',audioCodec:'AAC',subtitleLanguages:['ru','en-US']});
 assert.equal(B.row({...src,label:'HDR 4K',technical:{width:1920,height:20000,hdr:'invented',sizeBytes:'300',videoCodec:'https://invalid'}},'fixture').technical,undefined);
 assert.deepEqual(json(B.row(r,'fixture').technical),info);
});

test('provider declaration is versioned, bounded and cannot import scripts or auth parameters',()=>{
  const base={version:1,id:'home-catalogue',name:'Home Catalogue',adapter:'snapshot',endpoint:'https://owner.example/catalog.json'};
  assert.deepEqual(json(B.declaration(base)),{...base,description:''});
  for(const payload of [{...base,version:2},{...base,script:'fetch()'},{...base,id:'__proto__'},
    {...base,endpoint:'https://owner.example/catalog.json?key=private'},{...base,name:'a'.repeat(81)}])
    assert.throws(()=>B.declaration(payload));
});

test('static snapshots preserve exact episode identity and reject duplicates and unbounded rows',()=>{
  const target=B.identity(episode),one={target,title:'One',sources:[src]};
  const extra={...one,target:{...target,episode:4},title:'Two'};
  const index=B.parseSnapshot({version:1,items:[one,extra]},'fixture');
  assert.equal(index.get(JSON.stringify(target)).title,'One');
  assert.equal(index.get(JSON.stringify({...target,episode:4})).title,'Two');
  assert.throws(()=>B.parseSnapshot({version:1,items:[one,one]},'fixture'));
  assert.throws(()=>B.parseSnapshot({version:1,items:Array(301).fill(one)},'fixture'));
  assert.throws(()=>B.parseSnapshot({version:1,items:[{...one,target:{...target,season:0}}]},'fixture'));
});

test('static catalogue requests send no identity, cookies or referrer and refuse redirects',async()=>{
  const endpoint='https://owner.example/catalog.json';
  await B.snapshot(endpoint,async (url,options)=>{
    assert.equal(url,endpoint);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.equal(options.referrerPolicy,'no-referrer');
    return response({version:1,items:[]});
  });
});

test('unverified HDR and UHD remain manual choices',()=>{
  assert.equal(B.safeAutomaticVersion({quality:'4K UHD'}),false);
  assert.equal(B.safeAutomaticVersion({technical:{hdr:'Dolby Vision'}}),false);
  assert.equal(B.safeAutomaticVersion({technical:{width:3840,height:1600}}),false);
  assert.equal(B.safeAutomaticVersion({quality:'1080p',technical:{hdr:'SDR'}}),true);
});

test('seek previews only accept bounded PNG atlases on the selected media origin',()=>{
  const preview={url:'https://video.example/sprite.png?grant=preview',interval:5,width:90,height:90,columns:2,rows:2,count:4};
  assert.deepEqual(json(B.row({...src,seekPreview:preview},'fixture').seekPreview),preview);
  for(const bad of [{...preview,url:'https://other.example/sprite.png'},{...preview,url:'https://video.example/sprite.svg'},
    {...preview,columns:21},{...preview,width:501,columns:5},{...preview,count:5},{...preview,interval:0}])
    assert.equal(B.row({...src,seekPreview:bad},'fixture').seekPreview,undefined);
});

test('verified CC0 version of Nosferatu advertises its real 240p VP9 and Opus',()=>{
  const [film]=B.openFilms({kind:'movie',mediaType:'movie',tmdbId:653});
  assert.equal(film.quality,'240p');
  assert.equal(film.technical.width,322);
  assert.equal(film.technical.audioCodec,'Opus');
  assert.match(film.attribution,/CC0.*Wikimedia Commons/);
});
