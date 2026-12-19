const {test}=require('node:test'),a=require('node:assert/strict'),t=require('./torr-core.cjs');
const b='http://127.0.0.1:8090',h='dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c',raw=[{hash:h,title:'Big Buck Bunny',active_peers:5,connected_seeders:2,file_stats:[{id:1,path:'Big Buck Bunny.en.srt',length:140},{id:2,path:'Big Buck Bunny/Big Buck Bunny.mp4',length:276134947},{id:3,path:'poster.jpg',length:310380}]}];
test('loopback only; no secrets or custom paths',()=>{a.equal(t.base(b),b);for(const v of ['http://example.com','https://8.8.8.8','http://user:pass@localhost:8090','http://localhost:8090/a','http://localhost:8090/?token=x'])a.throws(()=>t.base(v))});
test('actual file stats: select video, not subtitle or image',()=>{const r=t.normalize(raw);a.deepEqual(r[0].files.map(x=>x.id),[2]);a.equal(r[0].seeds,2)});
test('MP4 uses direct stream even when GST works',()=>{const r=t.source(b,t.normalize(raw),h,2,{gst:true}),u=new URL(r.url);a.equal(r.format,'mp4');a.equal(u.pathname,'/stream/Big%20Buck%20Bunny.mp4');a.equal(u.searchParams.get('link'),h);a.equal(u.searchParams.get('index'),'2');a.ok(u.searchParams.has('play'))});
test('no accidental wrong file or torrent',()=>{const r=t.normalize(raw);a.throws(()=>t.source(b,r,h,1));a.throws(()=>t.source(b,r,'a'.repeat(40),2))});
test('MKV requires GST, uses exact file index',()=>{const r=t.normalize([{hash:h,file_stats:[{id:4,path:'test.mkv'}]}]);a.throws(()=>t.source(b,r,h,4));const s=t.source(b,r,h,4,{gst:true});a.equal(s.format,'hls');a.equal(s.url,`${b}/gst/${h}/master.m3u8?index=4`)});
test('WebM direct; unsupported formats excluded',()=>{const r=t.normalize([{hash:h,file_stats:[{id:1,path:'x.webm'},{id:2,path:'x.avi'}]}]);a.equal(r[0].files.length,1);a.equal(t.source(b,r,h,1).format,'webm')});
test('AVI episode packs are native-only and retain their real file index',async()=>{
  const raw=[{hash:h,data:JSON.stringify({TorrServer:{Files:[
    {id:1,path:'Show/1x01.avi'},{id:2,path:'Show/1x02.AVI'},{id:3,path:'Show/List.torrent'}
  ]}})}];
  const fetcher=async()=>new Response(JSON.stringify(raw));
  const web=await t.awaitFiles(b,h,{fetcher,maxAttempts:3});
  a.equal(web.state,'unsupported');a.equal(web.attempts,1);
  globalThis.watchlistNativeOffer=()=>true;
  try{
    const {rows,state}=await t.awaitFiles(b,h,{fetcher});
    a.equal(state,'ready');a.equal(rows[0].files.length,2);
    const source=t.source(b,rows,h,2);
    a.equal(source.url,b+'/stream/1x02.AVI?link='+h+'&index=2&play');
    a.equal(source.format,'avi');a.throws(()=>t.source(b,rows,h,3));
  }finally{delete globalThis.watchlistNativeOffer}
});
test('duplicate and malformed rows ignored',()=>{a.equal(t.normalize([...raw,...raw,{hash:'bad'}]).length,1);a.throws(()=>t.normalize({}))});
test('API list is read-only and sends no account credentials',async()=>{const rows=await t.list(b,{fetcher:async(url,init)=>{a.equal(url,b+'/torrents');a.equal(init.credentials,'omit');a.equal(init.redirect,'error');a.deepEqual(JSON.parse(init.body),{action:'list'});return new Response(JSON.stringify(raw))}});a.equal(rows[0].files[0].id,2)});
test('actual echo schema',async()=>{const d=await t.diagnose(b,{fetcher:async url=>new Response(url.endsWith('/gst/echo')?JSON.stringify({gstreamer:{available:true,works:true,version:'1.28.3'}}):'MatriX.142.2')});a.deepEqual(d,{version:'MatriX.142.2',gst:true,gstVersion:'1.28.3'})});
test('optional GST absent does not block MP4',async()=>{const d=await t.diagnose(b,{fetcher:async url=>url.endsWith('/gst/echo')?new Response('',{status:404}):new Response('MatriX.142.2')});a.equal(d.gst,false)});
test('errors and aborted requests do not become empty success',async()=>{await a.rejects(t.list(b,{fetcher:async()=>new Response('',{status:502})}),/502/);const ctl=new AbortController();ctl.abort();await a.rejects(t.list(b,{signal:ctl.signal,fetcher:()=>a.fail('must not fetch')}))});
test('bounded response and invalid identity',async()=>{await a.rejects(t.list(b,{limit:8,fetcher:async()=>new Response(JSON.stringify(raw))}),/слишком большой/);await a.rejects(t.diagnose(b,{fetcher:async()=>new Response('other')}),/не идентифицирован/)});
test('open film matches exact TMDB identity, hash and file; never episode',()=>{const r=t.normalize(raw)[0],f=r.files[0],target={kind:'movie',mediaType:'movie',tmdbId:'10378'};a.equal(t.exactOpen(target,r,f),true);a.equal(t.exactOpen({...target,kind:'episode'},r,f),false);a.equal(t.exactOpen(target,{...r,hash:'a'.repeat(40)},f),false);a.equal(t.exactOpen(target,r,{...f,id:1}),false)});
test('magnet validation rejects arbitrary server-side URLs',()=>{const link='magnet:?xt=urn:btih:'+h;a.equal(t.magnet(link),link);for(const v of ['https://localhost/a.torrent','magnet:?xt=bad',link+'&xs=https://localhost/a',link+'&xt=urn:btih:'+h])a.throws(()=>t.magnet(v))});
test('explicit add uses official request and verifies returned hash',async()=>{a.equal(await t.add(b,t.OPEN_LINK,{fetcher:async(url,init)=>{a.equal(url,b+'/torrents');a.deepEqual(JSON.parse(init.body),{action:'add',link:t.OPEN_LINK,save_to_db:true});a.equal(init.credentials,'omit');return new Response(JSON.stringify({hash:h}))}}),h);await a.rejects(t.add(b,t.OPEN_LINK,{fetcher:async()=>new Response('{}')}),/не подтвердил/)});
test('invalid add never requests network',async()=>{await a.rejects(t.add(b,'https://example.test/a.torrent',{fetcher:()=>a.fail('must not fetch')}))});
test('idle torrent can use bounded stored TorrServer.Files metadata',()=>{const r=t.normalize([{...raw[0],file_stats:[],data:JSON.stringify({TorrServer:{Files:raw[0].file_stats}})}]);a.equal(r[0].files[0].id,2);a.equal(t.normalize([{hash:h,data:'bad'}])[0].files.length,0)});
