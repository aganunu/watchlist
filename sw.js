const CACHE = 'watchlist-beta108-media-integration-3';
const CACHE_PREFIX = 'watchlist-';
const BUILD_MARKER = 'beta108-media-integration-3';
const BUILD_META_PATTERN = /<meta\b(?=[^>]*\bname\s*=\s*["']watchlist-build["'])(?=[^>]*\bcontent\s*=\s*["']beta108-media-integration-3["'])[^>]*>/i;
const ROOT_URL = new URL('./', self.location.href).href;
const INDEX_URL = new URL('./index.html', self.location.href).href;
const ROOT_PATH = new URL(ROOT_URL).pathname;
const INDEX_PATH = new URL(INDEX_URL).pathname;
const CORE_URLS = [
  INDEX_URL,
  new URL('./manifest.webmanifest', self.location.href).href,
  new URL('./icon-180.png', self.location.href).href,
  new URL('./icon-512.png', self.location.href).href,
];
const STATIC_PATHS = new Set(CORE_URLS.map(url => new URL(url).pathname));
const BASE_URLS = new Set([
  'https://raw.githubusercontent.com/aganunu/watchlist/60a72abc567dd3b95c4cbd21d5b960a78e2b6c5f/index.html',
  'https://cdn.jsdelivr.net/gh/aganunu/watchlist@60a72abc567dd3b95c4cbd21d5b960a78e2b6c5f/index.html',
]);

// Beta 24 artwork: only public TMDB raster images, not arbitrary cross-origin URLs.
const B24_ART_CACHE = CACHE_PREFIX+'artwork-v2';
const B103_ART_TTL = 7*24*60*60*1000;
const B24_ART_LIMIT = 48, B24_ART_BYTES = 1024*1024;
function b24ArtworkRequest(request){
  if(request.method!=='GET'||request.destination!=='image')return false;
  const u=new URL(request.url);
  return u.origin==='https://image.tmdb.org'&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/t\/p\/(?:w92|w154|w185|w342|w500|w780|w1280)\/[A-Za-z0-9_-]{1,100}\.(?:jpg|jpeg|png|webp)$/i.test(u.pathname);
}
async function b24ArtworkBody(response){
  const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(!response.ok||/\b(?:no-store|private)\b/i.test(response.headers.get('cache-control')||'')||!['image/jpeg','image/png','image/webp'].includes(type)||!response.body||Number(response.headers.get('content-length'))>B24_ART_BYTES)return null;
  const reader=response.body.getReader(),chunks=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>B24_ART_BYTES){await reader.cancel();return null}chunks.push(value)}
    if(total<12)return null;
    const blob=new Blob(chunks,{type});
    const header=new Uint8Array(await blob.slice(0,12).arrayBuffer());
    const starts=(bytes,offset=0)=>bytes.every((byte,index)=>header[offset+index]===byte);
    const valid=type==='image/jpeg'?starts([255,216,255]):type==='image/png'?starts([137,80,78,71,13,10,26,10]):
      starts([82,73,70,70])&&starts([87,69,66,80],8);
    if(!valid)return null;
    return new Response(blob,{headers:{'Content-Type':type,'X-Watchlist-Cached-At':String(Date.now())}});
  }finally{reader.releaseLock()}
}
let b24ArtWrite=Promise.resolve();
async function b24RememberArt(request,response){
  // Serialize writes so simultaneous artwork loads cannot exceed the bound.
  const job=b24ArtWrite.catch(()=>{}).then(async()=>{const cache=await caches.open(B24_ART_CACHE);await cache.put(request.url,response);const keys=await cache.keys();for(const key of keys.slice(0,Math.max(0,keys.length-B24_ART_LIMIT)))await cache.delete(key)});
  b24ArtWrite=job;return job;
}
async function b24ServeArtwork(request){
  // Cache only verified readable bytes. Opaque responses are never stored.
  try{
    if((await caches.keys()).includes(B24_ART_CACHE)){
      const hit=await (await caches.open(B24_ART_CACHE)).match(request.url);
      const time=Number(hit?.headers.get('X-Watchlist-Cached-At'));
      if(hit&&time>0&&time<=Date.now()&&Date.now()-time<B103_ART_TTL)return hit;
    }
  }catch(_){}
  try{
    const response=await fetch(request.url,{mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6000)});
    if(response.ok){let verified=null;try{verified=await b24ArtworkBody(response.clone())}catch(_){}if(verified)try{await b24RememberArt(request,verified)}catch(_){}return response}
    return response;
  }catch(_){
    // CORS may not be enabled. Preserve ordinary image behavior, do not cache it.
    return fetch(request);
  }
}

async function fetchFresh(url) {
  const response = await fetch(new Request(url, {cache: 'reload'}));
  if (!response.ok) throw new Error(`Failed to cache ${new URL(url).pathname}: ${response.status}`);
  return response;
}

async function responseHasCurrentBuild(response) {
  try {
    return BUILD_META_PATTERN.test(await response.clone().text());
  } catch (error) {
    return false;
  }
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const canonical = await fetchFresh(INDEX_URL);
    if (!(await responseHasCurrentBuild(canonical))) {
      throw new Error(`Canonical shell is missing build marker ${BUILD_MARKER}`);
    }
    const cache = await caches.open(CACHE);
    await cache.put(INDEX_URL, canonical);
    await Promise.all(CORE_URLS
      .filter(url => url !== INDEX_URL)
      .map(async url => cache.put(url, await fetchFresh(url))));
    await Promise.allSettled([...BASE_URLS].map(async url => {
      const response = await fetchFresh(url);
      await cache.put(url, response);
    }));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE && key !== B24_ART_CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, {cache: 'no-store'});
        const isCanonical = url.pathname === ROOT_PATH || url.pathname === INDEX_PATH;
        if (response.ok && isCanonical && await responseHasCurrentBuild(response)) {
          const cache = await caches.open(CACHE);
          await cache.put(INDEX_URL, response.clone());
        }
        return response;
      } catch (error) {
        return (await (await caches.open(CACHE)).match(INDEX_URL)) || Response.error();
      }
    })());
    return;
  }

  if (BASE_URLS.has(url.href)) {
    event.respondWith((async () => {
      const cached = await (await caches.open(CACHE)).match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    })());
    return;
  }

  if (b24ArtworkRequest(request)) {
    event.respondWith(b24ServeArtwork(request));
    return;
  }

  if (url.origin !== self.location.origin || !STATIC_PATHS.has(url.pathname)) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request, {cache: 'no-store'});
      if (response.ok) {
        const cache = await caches.open(CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      return (await (await caches.open(CACHE)).match(request)) || Response.error();
    }
  })());
});
