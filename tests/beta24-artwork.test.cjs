const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const worker=path.join(__dirname,'../sw.js');const code=fs.existsSync(worker)?fs.readFileSync(worker,'utf8').match(/\/\/ Beta 24 artwork:[\s\S]*?(?=\nasync function fetchFresh)/)[0]:fs.readFileSync(path.join(__dirname,'artwork-worker.js'),'utf8');
const jpeg=Uint8Array.from([255,216,255,224,0,9,74,70,73,70,0,0]);
const image=()=>new Response(jpeg,{headers:{'content-type':'image/jpeg'}});
function setup(fetcher=async()=>image()){
 const store=new Map();const caches={keys:async()=>store.size?['staging-watchlist-beta15-artwork-v2']:[],open:async()=>({match:async k=>store.get(k)?.clone(),put:async(k,v)=>store.set(k,v.clone()),keys:async()=>[...store.keys()],delete:async k=>store.delete(k)})};
 const api=vm.runInNewContext("const CACHE_PREFIX='staging-watchlist-beta15-';\n"+code+'\n({b24ArtworkRequest,b24ArtworkBody,b24ServeArtwork,b24RememberArt,B24_ART_CACHE})',{URL,Response,Blob,AbortSignal,fetch:fetcher,caches});return {api,store};
}
const req=(url='https://image.tmdb.org/t/p/w500/abc.jpg',destination='image',method='GET')=>({url,destination,method});
test('only exact public image host, path, size and image GET',()=>{const {api}=setup();assert.ok(api.b24ArtworkRequest(req()));for(const u of ['https://image.tmdb.org.evil.test/t/p/w500/a.jpg','http://image.tmdb.org/t/p/w500/a.jpg','https://image.tmdb.org/t/p/original/a.jpg','https://image.tmdb.org/t/p/w500/a.jpg?token=x','https://image.tmdb.org/t/p/w500/a.svg'])assert.equal(api.b24ArtworkRequest(req(u)),false);assert.equal(api.b24ArtworkRequest(req(undefined,'video')),false);assert.equal(api.b24ArtworkRequest(req(undefined,'image','POST')),false)});
test('cache key uses staging prefix',()=>assert.equal(setup().api.B24_ART_CACHE,'staging-watchlist-beta15-artwork-v2'));
test('verified image cached and returned during outage',async()=>{let calls=0;const {api,store}=setup(async()=>{calls++;return image()});assert.equal((await api.b24ServeArtwork(req())).status,200);assert.equal(store.size,1);assert.deepEqual(new Uint8Array(await (await api.b24ServeArtwork(req())).arrayBuffer()),jpeg);assert.equal(calls,1)});
test('403 never stored',async()=>{const {api,store}=setup(async()=>new Response('denied',{status:403}));assert.equal((await api.b24ServeArtwork(req())).status,403);assert.equal(store.size,0)});
test('no CORS falls back without caching',async()=>{let calls=0;const {api,store}=setup(async()=>{if(++calls===1)throw Error('cors');return new Response('ordinary')});assert.equal(await (await api.b24ServeArtwork(req())).text(),'ordinary');assert.equal(store.size,0)});
test('html, SVG, oversized and empty bodies not cached',async()=>{const {api}=setup();for(const r of [new Response('<html>',{headers:{'content-type':'text/html'}}),new Response('svg',{headers:{'content-type':'image/svg+xml'}}),new Response('x'.repeat(1048577),{headers:{'content-type':'image/jpeg'}}),new Response('',{headers:{'content-type':'image/png'}})])assert.equal(await api.b24ArtworkBody(r),null)});
test('parallel writes bounded at 48',async()=>{const {api,store}=setup();await Promise.all(Array.from({length:60},(_,i)=>api.b24RememberArt(req(`https://image.tmdb.org/t/p/w500/p${i}.jpg`),new Response('a'))));assert.equal(store.size,48);assert.equal(store.has('https://image.tmdb.org/t/p/w500/p0.jpg'),false)});

test('respect no-store and private upstream cache policy',async()=>{const {api,store}=setup(async()=>new Response('image',{headers:{'content-type':'image/jpeg','cache-control':'private, no-store'}}));assert.equal((await api.b24ServeArtwork(req())).status,200);assert.equal(store.size,0)});

test('expired artwork is revalidated and a transient HTTP failure is not cached',async()=>{
 let calls=0;
 const {api,store}=setup(async()=>++calls===1?new Response('temporarily unavailable',{status:503}):image());
 const key=req().url;
 store.set(key,new Response(jpeg,{headers:{'content-type':'image/jpeg','X-Watchlist-Cached-At':'1'}}));
 assert.equal((await api.b24ServeArtwork(req())).status,503);
 assert.equal(store.get(key).headers.get('X-Watchlist-Cached-At'),'1');
 assert.equal((await api.b24ServeArtwork(req())).status,200);
 assert.ok(Number(store.get(key).headers.get('X-Watchlist-Cached-At'))>1);
 assert.equal(calls,2);
});
test('MIME-valid HTTP response with non-image bytes never enters the artwork cache',async()=>{
 const {api,store}=setup(async()=>new Response('upstream error page',{headers:{'content-type':'image/jpeg'}}));
 assert.equal((await api.b24ServeArtwork(req())).status,200);
 assert.equal(store.size,0);
});
