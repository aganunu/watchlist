const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {generateKeyPairSync,sign} = require('node:crypto');
const {chromium} = require('playwright-core');
const {buildStaging} = require('../tools/build_staging.cjs');

const ROOT = path.resolve(__dirname, '..');
const BUILD_MARKER = 'beta150-dynamic-discovery-1';
const PRODUCTION_BASELINE = '9d0134d24061d295f3d8adab850f8b856b2d8209';
const BETA20_BASELINE = 'c1b43878105144f5b564a8fc6acfa71ec744004f';
const RECOVERY_KEY = 'watchlist_supabase_recovery_session';
const SESSION_KEY = 'watchlist_supabase_session';
const STATE_KEY = 'watchlist_v3';
const TOKEN_KEY = 'watchlist_tmdb_key';
const SYNC_KEY = 'watchlist_supabase_sync';
const CONFLICT_KEY = 'watchlist_supabase_conflict';
const SUPABASE_HOST = 'owiqnzkavzjqbckstegc.supabase.co';
const BASE = {
  movies: [{title: 'Тестовый фильм', year: 2024, type: 'M', rating: 8.2, desc: 'Описание фильма', genres: ['Драма']}],
  series: [{title: 'Тестовый сериал', year: 2023, type: 'S', rating: 8.7, desc: 'Описание сериала', genres: ['Драма']}],
};
const BASE_DOCUMENT = `const DATA = ${JSON.stringify(BASE)};\nconst GENRE_COLORS = {};`;
const STATE_FIXTURE = {
  watched: [], pins: [], addedItems: [], tmdbMeta: {}, ratings: {}, notes: {},
  playbackProgress: {}, identities: {}, identityHistory: [], titleAliases: {},
};
const SYNC_STATE_FIXTURE = {
  watched: [], pins: [], addedItems: [], identityHistory: [], batchHistory: [], tmdbAuditLog: [], tmdbUpdateHistory: [], tmdbReviewSkipped: [], tmdbUnresolved: [],
  tmdbMeta: {}, ratings: {}, notes: {}, identities: {}, titleAliases: {}, playbackProgress: {},
  manualReviewQueue: {ids: [], total: 0, completed: 0, skipped: 0, createdAt: null}, lastBatchUndo: null,
};
const USERS = {
  recovered: {id: 'user-recovered', email: 'recovered@example.test'},
  existing: {id: 'user-existing', email: 'existing@example.test'},
  normal: {id: 'user-normal', email: 'normal@example.test'},
};

function browserExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const executable = candidates.find(candidate => fs.existsSync(candidate));
  if (!executable) throw new Error('Chromium/Chrome/Edge executable not found');
  return executable;
}

function contentType(file) {
  if (file.endsWith('.html')) return 'text/html; charset=utf-8';
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (file.endsWith('.webmanifest')) return 'application/manifest+json; charset=utf-8';
  if (file.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

function createServer({pwaGeneration=null,baseline=PRODUCTION_BASELINE}={}) {
  const allowed = new Set(['index.html', 'v6-beta15.html', 'manifest.webmanifest', 'sw.js', 'icon-180.png', 'icon-512.png', 'qrcode-generator-1.4.4.js']);
  const previous = pwaGeneration && Object.fromEntries(['index.html','sw.js'].map(name=>
    [name,execFileSync('git',['show',`${baseline}:${name}`],{cwd:ROOT,encoding:'utf8'})]));
  return http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const name = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    if(pwaGeneration&&name.startsWith('fixture-base-')){
      response.writeHead(200,{'Content-Type':'text/javascript'});response.end(BASE_DOCUMENT);return;
    }
    if (!allowed.has(name) || name.includes('/') || name.startsWith('.')) {
      response.writeHead(404, {'Cache-Control': 'no-store'});response.end('Not found');return;
    }
    const file = path.join(ROOT, name);
    if (!fs.existsSync(file)) {response.writeHead(404);response.end('Not found');return;}
    response.writeHead(200, {'Content-Type': contentType(file), 'Cache-Control': 'no-store'});
    if(pwaGeneration&&['index.html','sw.js'].includes(name)){
      const local='http://'+request.headers.host;
      const fixture=(pwaGeneration()===1?previous[name]:fs.readFileSync(file,'utf8'))
        .replace(/https:\/\/raw\.githubusercontent\.com\/aganunu\/watchlist\/[^'"]+/g,local+'/fixture-base-1.js')
        .replace(/https:\/\/cdn\.jsdelivr\.net\/gh\/aganunu\/watchlist@[^'"]+/g,local+'/fixture-base-2.js')
        .replace(/^.*https:\/\/cdn\.jsdelivr\.net\/npm\/vidstack@.*\r?\n/gm,'');
      const generation='pairing-fixture-'+pwaGeneration();
      response.end(name==='sw.js'?fixture+'\n// '+generation:fixture.replace(/sw\.js\?v=[a-z0-9-]+/g,'sw.js?v=fixture').replace('</head>',`<meta name="pairing-fixture" content="${generation}"></head>`));
    }else response.end(fs.readFileSync(file));
  });
}

function session(user, prefix = 'fresh') {
  return {access_token: `${prefix}-access`, refresh_token: `${prefix}-refresh`, expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user};
}

function stableSerialize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableSerialize(value[key])}`).join(',')}}`;
}

function digest(value) {
  const text = stableSerialize(value);let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function syncMeta(base, revision = 1, userId = USERS.normal.id) {
  const value = JSON.parse(JSON.stringify(base)), valueDigest = digest(value);
  return {version:2,userId,deviceId:'fixture-device',revision,baseRevision:revision,localDigest:valueDigest,baseDigest:valueDigest,cloudDigest:valueDigest,baseSnapshot:value,dirty:false,lastSyncedAt:new Date().toISOString()};
}

async function main() {
  const server = createServer();
  await new Promise((resolve, reject) => {server.once('error', reject);server.listen(0, '127.0.0.1', resolve)});
  const origin = `http://127.0.0.1:${server.address().port}`;
  // Playwright routes do not govern requests made by a service worker.
  const browser = await chromium.launch({headless: true, executablePath: browserExecutable(),
    args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
  let passed = 0;

  async function run(name, body) {
    try {await body();passed += 1;console.log(`PASS ${passed}: ${name}`)}
    catch (error) {error.message = `${name}: ${error.message}`;throw error}
  }

  async function playerApp(options={}){
    const app=await openApp(options);
    await app.page.evaluate(()=>{
      class FixturePlayer extends HTMLElement {
        currentTime=0;
        duration=120;
        paused=true;
        set src(value){this.fixtureSource=value}
        pause(){this.paused=true}
      }
      customElements.define('media-player',FixturePlayer);
      window.fixtureTarget={kind:'movie',identityKey:'tmdb:movie:7',tmdbId:'7',mediaType:'movie',title:'Fixture movie',year:2024};
      window.fixtureEpisode={kind:'episode',identityKey:'tmdb:tv:8',tmdbId:'8',mediaType:'tv',title:'Fixture series',seasonNumber:1,episodeNumber:1};
      window.fixtureSeed=(target,time=34,completed=false)=>{
        state.playbackProgress[playbackProgressKey(target)]=playbackProgressEntry(target,time,120,{completed});
        saveState({origin:SYNC_ORIGINS.PLAYBACK,reason:'playback-test'});renderContinueWatching();
      };
      addDetailsCache.set(tmdbDetailsCacheKey('tv',8),{id:8,name:'Fixture series',seasons:[{season_number:0},{season_number:1},{season_number:2}]});
      seasonDetailsCache.set('tv:8:season:1',{episodes:[{episode_number:1,name:'Pilot'},{episode_number:3,name:'Third'}]});
      seasonDetailsCache.set('tv:8:season:2',{episodes:[{episode_number:1,name:'Final'}]});
      window.fixtureSignal=(type,time)=>{
        const media=activePlayerElement();
        if(time!=null)media.currentTime=time;
        media.dispatchEvent(new Event(type));
      };
    });
    return app;
  }

  async function chooseUrl(page,url='https://media.example.test/private-stream.mp4?signature=fixture'){
    await selectSourceTab(page,'url');
    await page.locator('#playbackUrl').fill(url);
    await page.locator('#playbackOpenUrl').click();
  }
  const selectSourceTab=(page,mode)=>page.locator(`.b18-source-tabs [data-mode="${mode}"]`).click();

  async function capturePairingQr(page){
    await page.route('**/qrcode-generator-1.4.4.js',async route=>{
      const response=await route.fetch();
      const capture=`const generateFixtureQr=window.qrcode;
        window.qrcode=(...args)=>{
          const qr=generateFixtureQr(...args),addData=qr.addData;
          qr.addData=(value,...options)=>{window.fixtureQrPayload=value;return addData(value,...options)};
          return qr;
        };`;
      await route.fulfill({response,body:(await response.text())+'\n'+capture});
    });
  }

  async function openApp({pathName = '/', viewport = {width: 1280, height: 720}, stateRaw = JSON.stringify(STATE_FIXTURE), normalSession = null, recoverySession = null, backupValue = null, syncMetaValue = null, cloudRecord = null, sync = {}, auth = {}, autoSync = true, playbackSyncMs = null, retrySteps = null} = {}) {
    const counters = {recover: 0, signup: 0, update: 0, passwordGrant: 0, refresh: 0, rest: 0, rpc: 0, logout: 0, rpcBodies: []};
    const cloud = {record: cloudRecord ? JSON.parse(JSON.stringify(cloudRecord)) : null};
    const context = await browser.newContext({viewport, serviceWorkers: 'block'});
    await context.addInitScript(config => {
      if (location.origin !== config.origin || location.pathname.startsWith('/watchlist-staging/')) return;
      globalThis.__WATCHLIST_AUTO_SYNC_V1_ENABLED__ = config.autoSync;
      if (config.playbackSyncMs) globalThis.__WATCHLIST_AUTO_SYNC_PLAYBACK_MS__ = config.playbackSyncMs;
      if (config.retrySteps) globalThis.__WATCHLIST_AUTO_SYNC_RETRY_STEPS__ = config.retrySteps;
      if (config.stateRaw !== null) localStorage.setItem(config.stateKey, config.stateRaw);
      localStorage.setItem(config.tokenKey, 'fixture-tmdb-token');
      if (config.normalSession) localStorage.setItem(config.sessionKey, JSON.stringify(config.normalSession));
      if (config.recoverySession) sessionStorage.setItem(config.recoveryKey, JSON.stringify(config.recoverySession));
      if (config.syncMetaValue) localStorage.setItem(config.syncKey, JSON.stringify(config.syncMetaValue));
      if (config.backupValue !== null) localStorage.setItem('fixture_backup', config.backupValue);
      if (config.syncQuotaFail || config.conflictQuotaFail) {const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(config.syncQuotaFail&&key===config.syncKey||config.conflictQuotaFail&&key===config.conflictKey)throw new DOMException('quota','QuotaExceededError');return original.call(this,key,value)}}
    }, {origin, stateRaw, stateKey: STATE_KEY, tokenKey: TOKEN_KEY, sessionKey: SESSION_KEY, recoveryKey: RECOVERY_KEY, syncKey: SYNC_KEY, conflictKey: CONFLICT_KEY, normalSession, recoverySession, syncMetaValue, backupValue, syncQuotaFail:!!sync.quotaFail, conflictQuotaFail:!!sync.conflictQuotaFail, autoSync, playbackSyncMs, retrySteps});
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'raw.githubusercontent.com' || url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/aganunu/watchlist@')) {
        await route.fulfill({status: 200, contentType: 'text/plain', body: BASE_DOCUMENT});return;
      }
      if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/vidstack@1.15.6/')) {
        const css = url.pathname.endsWith('.css');await route.fulfill({status: 200, contentType: css ? 'text/css' : 'text/javascript', body: ''});return;
      }
      if (url.hostname==='query.wikidata.org'&&url.pathname==='/sparql'){
        await route.fulfill({contentType:'application/sparql-results+json',json:{results:{bindings:[]}}});return;
      }
      if (url.hostname==='www.wikidata.org'&&url.pathname==='/w/api.php'){
        await route.fulfill({json:{query:{search:[]}}});return;
      }
      if (url.hostname === SUPABASE_HOST) {
        const request = route.request(), method = request.method(), pathname = url.pathname;
        const json = (status, body) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
        if (pathname === '/auth/v1/recover') {counters.recover += 1;if (auth.recoverNetwork) {await route.abort();return;}await json(auth.recoverStatus || 200, auth.recoverStatus ? {message: 'mock failure'} : {});return;}
        if (pathname === '/auth/v1/signup') {counters.signup += 1;await json(auth.signupStatus || 200, auth.signupStatus ? {message: 'mock signup failure'} : session(USERS.normal, 'signup'));return;}
        if (pathname === '/auth/v1/user' && method === 'GET') {
          const token = (request.headers().authorization || '').replace(/^Bearer\s+/i, '');
          const user = token.startsWith('recovery-') ? USERS.recovered : USERS.normal;
          await json(auth.userStatus || 200, auth.userStatus ? {message: 'invalid token'} : user);return;
        }
        if (pathname === '/auth/v1/user' && method === 'PUT') {counters.update += 1;await json(auth.updateStatus || 200, auth.updateStatus ? {message: 'mock update failure'} : USERS.recovered);return;}
        if (pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
          counters.passwordGrant += 1;
          if (auth.passwordStatus) {await json(auth.passwordStatus, {message: auth.passwordMessage || 'Invalid login credentials'});return;}
          if (auth.freshLoginFails) {await json(503, {message: 'temporary sign-in failure'});return;}
          await json(200, session(USERS.recovered));return;
        }
        if (pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {counters.refresh += 1;if(auth.refreshDelay)await new Promise(resolve=>setTimeout(resolve,auth.refreshDelay));const body=request.postDataJSON(),user=String(body.refresh_token||'').startsWith('recovery-')?USERS.recovered:USERS.normal;await json(200, session(user, 'refreshed'));return;}
        if (pathname === '/auth/v1/logout') {counters.logout += 1;if(auth.logoutDelay)await new Promise(resolve=>setTimeout(resolve,auth.logoutDelay));if(auth.logoutNetwork){await route.abort();return;}await json(200, {});return;}
        if (pathname === '/rest/v1/watchlist_state') {counters.rest += 1;if(sync.restDelay)await new Promise(resolve=>setTimeout(resolve,sync.restDelay));if(sync.readFailures>0){sync.readFailures-=1;await json(503,{message:'temporary read failure'});return;}if(sync.networkFailure){await route.abort();return;}await json(200, cloud.record ? [cloud.record] : []);return;}
        if (pathname === '/rest/v1/rpc/save_watchlist_state') {
          counters.rest += 1;counters.rpc += 1;const body=request.postDataJSON();counters.rpcBodies.push(body);
          if(sync.networkFailure){await route.abort();return;}
          if(sync.rejectWrite){await json(409,{code:'23514',message:sync.rejectWrite});return;}
          if(sync.forceConflictOnce && counters.rpc===1){if(sync.conflictRecord)cloud.record=JSON.parse(JSON.stringify(sync.conflictRecord));await json(409,{message:'revision_conflict'});return;}
          const currentRevision=cloud.record ? Number(cloud.record.revision)||0 : 0;
          if(Number(body.p_expected_revision)!==currentRevision){await json(409,{message:'revision_conflict'});return;}
          cloud.record={state:body.p_state,revision:currentRevision+1,updated_at:new Date().toISOString(),updated_by:body.p_device_id||null};await json(200,cloud.record);return;
        }
        if (pathname.startsWith('/rest/v1/')) {counters.rest += 1;await json(200, []);return;}
        if (pathname === '/functions/v1/tmdb') {await json(200, {results: []});return;}
        await json(404, {message: 'unmocked Supabase endpoint'});return;
      }
      if (url.origin !== origin) {await route.abort();return;}
      await route.continue();
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if (message.type() === 'error') errors.push(message.text())});
    await page.goto(origin + pathName, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => typeof applyAppRoute === 'function' && typeof addDetailsCache !== 'undefined' && !!document.querySelector('#heroCount') && !document.querySelector('#heroCount').textContent.includes('Загрузка'), null, {timeout: 10000});
    const close = async ({expectedConsoleErrors = []} = {}) => {
      await page.waitForTimeout(0);
      const captured = [...errors];
      await context.close();
      const unexpected = captured.filter(message => !expectedConsoleErrors.some(pattern => pattern instanceof RegExp ? pattern.test(message) : message.includes(String(pattern))));
      if (unexpected.length) assert.fail(`Unexpected browser console/page errors:\n${unexpected.join('\n')}`);
      return captured;
    };
    return {context, page, errors, counters, cloud, close};
  }

  try {
    // Beta 24 integrated regression cases. All external traffic uses synthetic fixtures.

    await run('a signed online API plays an arbitrary exact episode without a saved provider or a catalog row',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
        const registry='https://registry.example.org/wl.json',endpoint='https://publisher.example.org/lookup';
        const trust={url:registry,publicKey:publicKey.export({format:'jwk'})};
        const now=Date.now(),payload=Buffer.from(JSON.stringify({schema:1,revision:1,issuedAt:now-60000,expiresAt:now+60000,commons:false,providers:[],connections:[{
          id:'publisher-api',name:'Publisher API',adapter:'lookup',endpoint,hints:true,mediaOrigins:['https://video.example.org'],evidenceOrigins:['https://publisher.example.org']
        }]}));
        const envelope={alg:'ES256',payload:payload.toString('base64url'),signature:sign('sha256',payload,{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')};
        const cors={'access-control-allow-origin':'*'};
        await page.route(registry,route=>route.fulfill({headers:cors,json:envelope}));
        await page.route(endpoint+'?**',route=>{
          const query=new URL(route.request().url()).searchParams;
          assert.equal(query.get('tmdbId'),'8');assert.equal(query.get('season'),'1');assert.equal(query.get('episode'),'1');
          assert.equal(query.get('originalTitle'),'Fixture original');
          return route.fulfill({headers:cors,json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},
            license:'CC BY 4.0',sourcePage:'https://publisher.example.org/rights',attribution:'Fixture studio',
            sources:[{url:'https://video.example.org/s1e1.mp4',quality:'720p',format:'mp4',label:'Publisher episode'}]}});
        });
        await page.evaluate(async data=>{
          const element=document.createElement('script');element.type='application/json';element.id='watchlist-provider-registry';
          element.textContent=JSON.stringify(data);document.head.append(element);
          await b120ProviderRefresh({fresh:true});
          fixtureEpisode.originalTitle='Fixture original';openPlaybackSourceSetup(fixtureEpisode,{initialMode:'online',permitAuto:false});
        },trust);
        await page.locator('.b24-online-results button').filter({hasText:'Publisher episode'}).click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src==='https://video.example.org/s1e1.mp4');
        assert.deepEqual(await page.evaluate(()=>b106LegacyEndpoints()),[]);
      }finally{await app.close()}
    });

    await run('signed gateway discovers a movie and offers the verified file to the embedded engine',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720},autoSync:false}),{page}=app;
      const hash='e'.repeat(40),registry='https://gateway.example.org/registry.json';
      const endpoint='https://gateway.example.org/torznab/v1/catalog.json',path='https://gateway.example.org/torznab/v1/movie/52230.json';
      try{
        const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
        const trust={url:registry,publicKey:publicKey.export({format:'jwk'})};
        const now=Date.now(),payload=Buffer.from(JSON.stringify({schema:1,revision:1,issuedAt:now-60000,expiresAt:now+60000,commons:false,providers:[],connections:[
          {id:'licensed-search',name:'Authorized provider',adapter:'torznab',endpoint}
        ]}));
        const signature=sign('sha256',payload,{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
        const headers={'access-control-allow-origin':'*'};
        await page.route(registry,r=>r.fulfill({headers,json:{alg:'ES256',payload:payload.toString('base64url'),signature}}));
        let lookups=0;
        await page.route(path,r=>{
          lookups++;
          return r.fulfill({headers,json:{version:1,entries:[{target:{kind:'movie',mediaType:'movie',tmdbId:52230},
            hash,title:'Licensed movie release',rights:'Public Domain',metadataPending:true,publicTracker:'internet-archive'}]}});
        });
        page.on('dialog',dialog=>dialog.accept());
        await page.evaluate(async ({trust,hash})=>{
          document.documentElement.dataset.watchlistNativeTv='true';
          window.gatewayCalls=[];
          window.watchlistEmbeddedTorrRequest=async (path,body)=>{
            if(path==='/echo')return 'MatriX.152';
            if(body?.action==='add'){
              window.gatewayCalls.push(body.link);
              return JSON.stringify({hash});
            }
            return JSON.stringify(window.gatewayCalls.length?[{hash,file_stats:[{id:2,path:'Licensed.mp4',length:320000}]}]:[]);
          };
          window.gatewayOffers=[];
          window.watchlistNativeOffer=value=>{window.gatewayOffers.push(value);return true};
          const element=document.createElement('script');
          element.type='application/json';element.id='watchlist-provider-registry';
          element.textContent=JSON.stringify(trust);document.head.append(element);
          await b120ProviderRefresh({fresh:true});
          addDetailsCache.set(tmdbDetailsCacheKey('movie',52230),{
            id:52230,media_type:'movie',title:'Licensed archive movie',release_date:'1951-01-01',genres:[]
          });
          await openTmdbDetail('movie',52230);
        },{trust,hash});
        await page.locator('#detailPlay').click();
        await selectSourceTab(page,'torrent');
        assert.equal(await page.evaluate(()=>b80CatalogSetting()),'');
        const release=page.locator('.b25-match').filter({hasText:'Licensed movie release'});
        const add=release.getByRole('button',{name:'Добавить раздачу'});
        await add.focus();
        await page.keyboard.press('Enter');
        await release.getByRole('button',{name:'Смотреть · Licensed.mp4'}).click();
        await page.waitForFunction(()=>gatewayOffers.length===1);
        assert.equal(lookups,1);
        const evidence=await page.evaluate(()=>({magnet:gatewayCalls[0],offer:gatewayOffers[0]}));
        assert.equal(new URL(evidence.magnet).searchParams.get('xt'),'urn:btih:'+hash);
        assert.equal(new URL(evidence.magnet).searchParams.getAll('tr').length,2);
        assert.equal(evidence.offer.target.tmdbId,52230);
        assert.equal(new URL(evidence.offer.url).origin,'https://watchlist-engine.invalid');
        assert.equal(new URL(evidence.offer.url).searchParams.get('index'),'2');
      }finally{await app.close()}
    });

    await run('TV held OK opens library actions and short OK opens the card',async()=>{
      const {page,close}=await openApp({viewport:{width:1280,height:720}});
      try{
        await page.evaluate(()=>{document.documentElement.dataset.watchlistNativeTv='true';showView('list')});
        const poster=page.locator('#list .detail-poster').first();
        await poster.focus();await page.keyboard.down('Enter');
        await page.locator('#actQueue').waitFor();await page.keyboard.up('Enter');
        assert.equal(await page.locator('#view-list').isVisible(),true);
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>document.activeElement?.matches('#list .detail-poster'));
        await page.keyboard.press('Enter');
        await page.locator('#detailTitle').waitFor();
      }finally{await close()}
    });

    await run('voice query reuses global search and ignores a result after typing',async()=>{
      const {page,close}=await openApp();
      try{
        await page.evaluate(()=>{
          showView('search');window.watchlistNativeVoice=id=>{window.voiceTestRequest=id};window.watchlistEnableVoiceSearch();
          tmdbSearch=async()=>({results:[]});
        });
        await page.locator('#b131VoiceSearch').click();
        await page.evaluate(()=>window.watchlistVoiceResult(window.voiceTestRequest,'  Cosmo  '));
        assert.equal(await page.locator('#search').inputValue(),'Cosmo');
        await page.locator('#b131VoiceSearch').click();await page.locator('#search').fill('typed by user');
        await page.evaluate(()=>window.watchlistVoiceResult(window.voiceTestRequest,'outdated'));
        assert.equal(await page.locator('#search').inputValue(),'typed by user');
      }finally{await close()}
    });

    await run('actor search separates exact title identities and detail links only official trailers',async()=>{
      const {page,close}=await openApp();
      try{
        await page.evaluate(()=>{
          const film={id:174,media_type:'movie',title:'Actor result',release_date:'2024-01-01'};
          tmdbSearch=async()=>({results:[{media_type:'person',name:'Тест Актёр',known_for_department:'Acting',known_for:[film,film]},
            {media_type:'person',name:'Другой актёр',known_for_department:'Acting',known_for:[{...film,id:175,title:'Wrong cast'}]}]});
          getTmdbDetailsCached=async()=>({...film,genres:[],videos:{results:[
            {site:'YouTube',type:'Trailer',official:true,key:'http://evil'},
            {site:'YouTube',type:'Teaser',official:true,key:'123456789ab'},
            {site:'YouTube',type:'Trailer',official:true,iso_639_1:'ru',key:'abcDEF01234'}
          ]}});
          showView('search');
        });
        await page.locator('#b140SearchScope').selectOption('cast');
        await page.locator('#search').fill('Тест Актёр');await page.locator('#search').press('Enter');
        const title=page.locator('#searchResults .tmdb-result-title');
        await title.waitFor();assert.equal(await title.count(),1);
        await title.click();
        assert.equal(await page.locator('#detailTrailer').getAttribute('href'),'https://www.youtube.com/watch?v=abcDEF01234');
      }finally{await close()}
    });

    for(const viewport of [{width:960,height:540},{width:961,height:541},{width:1280,height:720},{width:1920,height:1080}]){
      await run(`TV rail, shelf, detail, source and player round-trip at ${viewport.width}×${viewport.height}`,async()=>{
        const app=await playerApp({viewport}),{page}=app;
        try{
          const capture=async name=>{
            const directory=process.env.WATCHLIST_TV_SCREENSHOTS;
            if(directory){fs.mkdirSync(directory,{recursive:true});await page.screenshot({path:path.join(directory,`${viewport.width}x${viewport.height}-${name}.png`)});}
          };
          const press=async(key,id)=>{await page.keyboard.press(key);await page.waitForFunction(value=>document.activeElement?.id===value,id)};
          await page.evaluate(()=>{document.documentElement.dataset.watchlistNativeTv='true';window.__watchlist27Installed=true;});
          const patch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
          assert.equal(await page.evaluate(patch),'installed');
          assert.equal(await page.locator('#b102-free').isVisible(),false);
          await page.evaluate(()=>{b16ShelfPrefs=b16NormalizeShelves({order:['free'],freeOnTv:true});renderCarousels();document.querySelector('.desktop-side [data-view="home"]').focus()});
          await page.keyboard.press('ArrowDown');
          assert.equal(await page.evaluate(()=>document.activeElement.matches('.desktop-side [data-view="list"]')),true);
          await page.keyboard.press('ArrowUp');
          assert.equal(await page.evaluate(()=>document.activeElement.matches('.desktop-side [data-view="home"]')),true);
          await press('Enter','randomBtn');
          await press('ArrowDown','b103-free-10378');
          await capture('home');
          await press('Enter','detailPlay');
          assert.equal(await page.locator('#detailTitle').textContent(),'Big Buck Bunny');
          await capture('detail');
          await page.keyboard.press('Enter');
          const source=page.locator('#modal.tv-source-screen');
          await source.waitFor({timeout:5000}).catch(async error=>{throw new Error(JSON.stringify(await page.evaluate(()=>({view:currentView,mode:document.activeElement?.outerHTML?.slice(0,200),title:$('#detailTitle')?.textContent,modal:$('#modal').innerText.slice(0,300)})))+'\n'+error.message)});
          assert.ok(Math.abs((await source.boundingBox()).width-viewport.width)<=1);
          await page.waitForFunction(()=>!!document.activeElement.closest('#modal'));
          const variant=page.locator('.b24-online-results .b18-source-card').first();
          await variant.waitFor({timeout:5000}).catch(async error=>{throw new Error((await source.innerText())+'\n'+error.message)});
          for(let hop=0;hop<18&&!(await variant.evaluate(node=>document.activeElement===node));hop++)await page.keyboard.press('ArrowDown');
          assert.equal(await variant.evaluate(node=>document.activeElement===node),true);
          await capture('sources');
          const filter=source.locator('.tv-source-filters summary');
          await page.keyboard.press('ArrowUp');
          assert.equal(await filter.evaluate(node=>document.activeElement===node),true);
          await page.keyboard.press('Enter');
          assert.equal(await source.locator('.b24-quality').isVisible(),true);
          await page.keyboard.press('Enter');
          await page.keyboard.press('ArrowDown');
          assert.equal(await variant.evaluate(node=>document.activeElement===node),true);
          await page.keyboard.press('Enter');
          await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src==='https://media.w3.org/2010/05/bunny/movie.mp4');
          await page.evaluate(()=>fixtureSignal('can-play'));
          await capture('player');
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          await press('Escape','detailPlay');
          if(viewport.width===961){
            assert.equal(await page.evaluate(()=>window.__watchlist27Back()),true);
            await page.waitForFunction(()=>document.activeElement?.id==='b103-free-10378');
          }else await press('Escape','b103-free-10378');
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        }finally{await app.close()}
      });
    }

    await run('online variants expose independent results and filter quality and language locally',async()=>{
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      try{
        const calls=[];
        await page.route('https://catalog-ok.example.test/sources?*',async route=>{
          calls.push('good');
          await route.fulfill({json:{version:1,target:{media:'movie',tmdbId:7},sources:[
            {url:'https://video.example.test/hi.mp4',format:'mp4',label:'Cinema high',quality:'1080p',audio:'Русский'},
            {url:'https://video.example.test/low.mp4',format:'mp4',label:'Cinema low',quality:'480p',audio:'English'}
          ]}});
        });
        await page.route('https://catalog-down.example.test/sources?*',route=>{
          calls.push('bad');
          return route.fulfill({status:200,json:{unexpected:true}});
        });
        await page.evaluate(()=>{
          b16Save(B24_PROVIDER_KEY,['https://catalog-ok.example.test/sources','https://catalog-down.example.test/sources']);
          openPlaybackSourceSetup(fixtureTarget);
        });
        await page.locator('.b103-catalog-health').getByText(/catalog-down.*ошибка запроса/).waitFor();
        await page.locator('.b103-catalog-health').getByText(/catalog-ok.*вариантов: 2/).waitFor();
        assert.equal(await page.locator('.b24-online-results button').count(),2);
        await page.locator('.b103-source-query').fill('1080P русский');
        assert.equal(await page.locator('.b24-online-results button').count(),1);
        assert.match(await page.locator('.b24-online-results button').textContent(),/Cinema high/);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        assert.deepEqual(calls.sort(),['bad','good']);
      }finally{await app.close()}
    });

    await run('source filters use only reported HDR and sort actual file sizes',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.route('https://catalog-tech.example.test/sources?*',route=>route.fulfill({json:{version:1,
          target:{media:'movie',tmdbId:7},sources:[
            {url:'https://video.example.test/large.mp4',format:'mp4',label:'Reported HDR',technical:{width:3840,height:2160,hdr:'HDR10',sizeBytes:209715200,videoCodec:'HEVC'}},
            {url:'https://video.example.test/small.mp4',format:'mp4',label:'Reported SDR',technical:{width:1280,height:720,hdr:'SDR',sizeBytes:104857600}},
            {url:'https://video.example.test/unknown.mp4',format:'mp4',label:'HDR in label only'}
          ]}}));
        await page.evaluate(()=>{
          b16Save(B24_PROVIDER_KEY,['https://catalog-tech.example.test/sources']);
          openPlaybackSourceSetup(fixtureTarget);
        });
        await page.locator('.b24-online-results button').first().waitFor();
        await page.locator('.b35-online-order').selectOption('size');
        assert.match(await page.locator('.b24-online-results button').first().innerText(),/Reported SDR/);
        const shown=page.locator('.b24-online-results button');
        await page.locator('.b111-source-size').selectOption('150');
        assert.equal(await shown.count(),2);
        assert.match(await shown.first().innerText(),/Reported SDR/);
        assert.match(await shown.last().innerText(),/Размер не указан/);
        await page.locator('.b111-source-size').selectOption('known');
        assert.equal(await shown.count(),2);
        await page.locator('.b38-clear').click();
        assert.equal(await shown.count(),3);
        await page.locator('.b112-source-cap').selectOption('1080');
        assert.equal(await shown.count(),2);
        assert.match(await shown.first().innerText(),/Reported SDR/);
        assert.match(await shown.last().innerText(),/Разрешение не указано/);
        await page.locator('.b112-source-cap').selectOption('2160');
        assert.equal(await shown.count(),3);
        await page.locator('.b112-source-cap').selectOption('');
        assert.equal(await shown.count(),3);
        await page.locator('.b104-source-hdr').selectOption('hdr');
        const cards=page.locator('.b24-online-results button');
        assert.equal(await cards.count(),1);
        assert.match(await cards.first().innerText(),/3840×2160 · HDR10 · HEVC · 200.0 МиБ/);
        const context=page.locator('.b103-source-context');
        assert.equal(await context.isVisible(),true);
        assert.equal(await context.locator('h3').innerText(),await page.evaluate(()=>fixtureTarget.title));
        assert.equal(await page.locator('#modal').evaluate(node=>node.scrollWidth<=node.clientWidth),true);
        await page.setViewportSize({width:390,height:844});
        assert.equal(await context.isVisible(),false);
        assert.equal(await cards.first().isVisible(),true);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }finally{await app.close()}
    });

    for(const viewport of [{width:1280,height:720},{width:960,height:540},{width:1920,height:1080}]){
      await run(`native TV D-pad reaches every Continue Watching action from the home hero ${viewport.width}`,async()=>{
        const app=await playerApp({viewport}),{page}=app;
        try{
          await page.evaluate(()=>{
            document.documentElement.dataset.watchlistNativeTv='true';
            window.__watchlist27Installed=true;
            fixtureSeed({...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:10378,title:'Big Buck Bunny'},71);
            showView('home',{restore:true});
          });
          const patch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
          assert.equal(await page.evaluate(patch),'installed');
          await page.locator('#randomBtn').focus();
          await page.keyboard.press('ArrowDown');
          assert.equal(await page.evaluate(()=>document.activeElement?.id),'continueProgress0');
          assert.equal(await page.evaluate(()=>isTvFocusable(document.querySelector('#continueCarousel .detail-title'))),false);
          await page.keyboard.press('ArrowDown');
          assert.equal(await page.evaluate(()=>document.activeElement.matches('.continue-menu')),true);
          await page.keyboard.press('Enter');
          await page.locator('#tvContinueReset').waitFor();
          await page.locator('#tvContinueQuick').waitFor();
          await page.keyboard.press('Escape');
          await page.waitForFunction(()=>document.activeElement.matches('.continue-menu'));
          await page.keyboard.press('ArrowUp');
          const card=page.locator('#continueCarousel .continue-card');
          assert.ok(await card.evaluate(node=>node.getBoundingClientRect().height<innerHeight*0.52));
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          await page.keyboard.press('Enter');
          await page.locator('#modal.tv-source-screen .b103-source-context h3').waitFor();
          await page.keyboard.press('Escape');
          await page.waitForFunction(()=>document.activeElement.matches('#continueCarousel .detail-poster'));
        }finally{await app.close()}
      });
    }

    for(const viewport of [{width:960,height:540},{width:1280,height:720},{width:1920,height:1080}]){
      await run(`automatic Home TMDB shelves open detail and restore exact poster focus at ${viewport.width}`,async()=>{
        const app=await openApp({viewport,autoSync:false}),{page}=app;
        try{
          const requests=[];
          await page.route('https://image.tmdb.org/t/p/w1280/film-backdrop.jpg',route=>route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(ROOT,'icon-180.png'))}));
          await page.route('**/functions/v1/tmdb',async route=>{
            const body=route.request().postDataJSON();requests.push(body);
            assert.equal(body.operation,'catalog/list');assert.equal(body.page,1);
            const id=body.media==='movie'?80201:80202;
            await route.fulfill({json:{total_pages:1,results:[{id,title:'Fixture Movie',name:'Fixture Series',overview:'Описание фильма',release_date:'2026-03-01',vote_average:8.1,backdrop_path:'/film-backdrop.jpg'},{id,title:'Duplicate',name:'Duplicate'}]}});
          });
          await page.evaluate(value=>{
            document.documentElement.dataset.watchlistNativeTv='true';window.__watchlist27Installed=true;
            b16ShelfPrefs=b16NormalizeShelves({order:['popularFilms','popularShows'],hidden:['trendingFilms','trendingShows','newFilms','newShows']});
            cloudSession=value;
            addDetailsCache.set(tmdbDetailsCacheKey('movie',80201),{id:80201,title:'Fixture Movie',media_type:'movie'});
            b102SyncHome();
          },session(USERS.normal));
          const patch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
          assert.equal(await page.evaluate(patch),'installed');
          assert.equal(await page.locator('.top .brand .title').textContent(),'Watchlist '+BUILD_MARKER.match(/^beta([0-9]+)-/)[1]+' '+String.fromCharCode(183)+' STAGING');
          const poster=page.locator('#b102-open-popularFilms-80201');
          await poster.waitFor();
          await page.locator('#b102-open-popularShows-80202').waitFor();
          assert.equal(await page.locator('#b102-popularFilms .media-card').count(),1);
          await page.locator('#randomBtn').focus();
          await page.keyboard.press('ArrowDown');
          assert.equal(await page.evaluate(()=>document.activeElement.id),'b102-open-popularFilms-80201');
          assert.equal(await page.locator('#b23PreviewTitle').textContent(),'Fixture Movie');
          assert.match(await page.locator('#b23PreviewFacts').textContent(),/2026.*8.1/);
          assert.equal(await page.locator('#b23PreviewDesc').textContent(),'Описание фильма');
          await page.waitForFunction(()=>document.querySelector('#b23FocusPreview').style.getPropertyValue('--cinema-preview-backdrop').includes('film-backdrop.jpg'));
          assert.equal(await page.locator('#b23PreviewActions').isVisible(),false);
          await page.keyboard.press('ArrowUp');
          assert.equal(await page.evaluate(()=>document.activeElement.id),'b23PreviewOpen');
          await page.keyboard.press('ArrowDown');
          assert.equal(await page.evaluate(()=>document.activeElement.id),'b102-open-popularFilms-80201');
          await page.keyboard.press('Enter');
          await page.locator('#detailTitle').waitFor();
          await page.locator('#detailBack').click();
          await page.waitForFunction(()=>document.activeElement.id==='b102-open-popularFilms-80201');
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          assert.equal(requests.length,2);
        }finally{await app.close()}
      });
    }

    await run('Cinema backdrop skips intermediate focus and ignores stale image loads',async()=>{
      const app=await openApp({autoSync:false}),{page}=app;
      try{
        const images=await page.evaluate(()=>{
          const requests=[];
          window.__fixtureBackdropRequests=requests;
          window.Image=class {decode(){return new Promise(resolve=>requests.push({url:this.src,resolve}))}};
          return requests.length;
        });
        assert.equal(images,0);
        const select=url=>page.evaluate(value=>updateCinemaBackdrop(document.querySelector('#b23FocusPreview'),value),url);
        const host=page.locator('#b23FocusPreview');
        await host.waitFor();
        const origin='https://image.tmdb.org/t/p/w1280/';
        const first=origin+'first.jpg', skipped=origin+'skipped.jpg', final=origin+'final.jpg';
        await page.route(origin+'*',route=>route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(ROOT,'icon-180.png'))}));
        await select(first);
        await page.waitForFunction(()=>window.__fixtureBackdropRequests.length===1);
        await page.evaluate(([skip,last])=>{
          const host=document.querySelector('#b23FocusPreview');
          updateCinemaBackdrop(host,skip);updateCinemaBackdrop(host,last);
        },[skipped,final]);
        await page.waitForFunction(()=>window.__fixtureBackdropRequests.length===2);
        assert.deepEqual(await page.evaluate(()=>window.__fixtureBackdropRequests.map(row=>row.url)),[first,final]);
        assert.equal(await host.getAttribute('data-backdrop-ready'),null);
        await page.evaluate(()=>window.__fixtureBackdropRequests[1].resolve());
        const applied=()=>host.evaluate(node=>node.style.getPropertyValue('--cinema-preview-backdrop'));
        assert.match(await applied(),/final.jpg/);
        await page.evaluate(()=>window.__fixtureBackdropRequests[0].resolve());
        assert.match(await applied(),/final.jpg/);
        await select('');
        assert.equal(await applied(),'');
      }finally{await app.close()}
    });

    await run('Discovery appends a deduplicated page and restores filters, cards and focus from detail',async()=>{
      const app=await openApp({autoSync:false}),{page}=app;
      try{
        const calls=[];
        await page.route('**/functions/v1/tmdb',async route=>{
          const request=route.request().postDataJSON();calls.push(request.page);
          const first={id:80111,title:'First catalogue film',release_date:'2024-01-05'};
          const second={id:80112,title:'Second catalogue film',release_date:'2024-02-05'};
          await route.fulfill({json:{total_pages:3,results:request.page===1?[first]:[first,second]}});
        });
        await page.evaluate(value=>{
          cloudSession=value;
          addDetailsCache.set(tmdbDetailsCacheKey('movie',80112),{id:80112,title:'Second catalogue film',media_type:'movie'});
          showView('search',{restore:true});
        },session(USERS.normal));
        await page.locator('#catalogDiscovery').click();
        await page.locator('#catalogResult-movie-80111').waitFor();
        await page.evaluate(()=>{window.firstCatalogNode=document.getElementById('catalogResult-movie-80111')});
        await page.locator('#catalogDiscoveryMore').focus();
        await page.keyboard.press('Enter');
        await page.locator('#catalogResult-movie-80112').waitFor();
        assert.equal(await page.evaluate(()=>window.firstCatalogNode===document.getElementById('catalogResult-movie-80111')),true);
        assert.equal(await page.evaluate(()=>document.activeElement.id),'catalogDiscoveryMore');
        assert.equal(await page.locator('#catalogDiscoveryResults .b23-discovery-row').count(),2);
        await page.locator('#catalogResult-movie-80112').click();
        await page.locator('#detailTitle').waitFor();
        await page.locator('#detailBack').click();
        try{await page.waitForFunction(()=>document.activeElement.id==='catalogResult-movie-80112',null,{timeout:4000})}
        catch(error){assert.fail(JSON.stringify(await page.evaluate(()=>({focus:document.activeElement.id,view:currentView,
          modal:tvfixModalOpen(),route:location.hash,results:$('#catalogDiscoveryResults')?.children.length,
          status:$('#catalogDiscoveryStatus')?.textContent}))));}
        assert.equal(await page.locator('#catalogDiscoveryResults .b23-discovery-row').count(),2);
        assert.deepEqual(calls,[1,2]);
      }finally{await app.close()}
    });

    await run('Discovery combines thematic genre and duration and restores both after detail',async()=>{
      const app=await openApp({autoSync:false}),{page}=app;
      try{
        const calls=[];
        await page.route('**/functions/v1/tmdb',async route=>{
          const request=route.request().postDataJSON();calls.push(request);
          await route.fulfill({json:{total_pages:1,results:request.operation==='catalog/theme'&&request.max_minutes===90&&request.genre===35?
            [{id:80612,title:'Short comedy'}]:[]}});
        });
        await page.evaluate(value=>{
          cloudSession=value;
          addDetailsCache.set(tmdbDetailsCacheKey('movie',80612),{id:80612,title:'Short comedy',media_type:'movie'});
          showView('search',{restore:true});
        },session(USERS.normal));
        await page.locator('#catalogDiscovery').click();
        await page.locator('#catalogDiscoveryList').selectOption('theme');
        await page.locator('#b103ThemeGenre').selectOption('35');
        await page.locator('#b103ThemeRuntime').selectOption('90');
        await page.locator('#catalogResult-movie-80612').click();
        await page.locator('#detailTitle').waitFor();
        await page.locator('#detailBack').click();
        await page.locator('#catalogResult-movie-80612').waitFor();
        assert.equal(await page.locator('#b103ThemeGenre').inputValue(),'35');
        assert.equal(await page.locator('#b103ThemeRuntime').inputValue(),'90');
        assert.deepEqual(calls.at(-1),{operation:'catalog/theme',media:'movie',page:1,genre:35,max_minutes:90});
      }finally{await app.close()}
    });

    await run('a duplicate hashchange following restored Discovery does not close it',async()=>{
      const app=await openApp({autoSync:false}),{page}=app;
      try{
        await page.route('**/functions/v1/tmdb',route=>route.fulfill({json:{total_pages:1,results:[]}}));
        await page.evaluate(value=>{
          cloudSession=value;showView('search',{restore:true});
          // Save the processed entry for a history traversal.
          window.dispatchEvent(new PopStateEvent('popstate',{state:history.state}));
        },session(USERS.normal));
        await page.locator('#catalogDiscovery').click();
        await page.locator('#catalogDiscoveryList').waitFor();
        await page.evaluate(()=>window.dispatchEvent(new HashChangeEvent('hashchange',{newURL:location.href})));
        assert.equal(await page.locator('#catalogDiscoveryList').isVisible(),true);
      }finally{await app.close()}
    });

    await run('Home ignores a pending TMDB response after sign-out and keeps guest actions',async()=>{
      const app=await openApp({autoSync:false}),{page}=app;
      try{
        let release,started;
        const waiting=new Promise(resolve=>{started=resolve}),pending=new Promise(resolve=>{release=resolve});
        await page.route('**/functions/v1/tmdb',async route=>{
          started();await pending;
          await route.fulfill({json:{total_pages:1,results:[{id:80255,title:'Late former account'}]}}).catch(()=>{});
        });
        await page.evaluate(value=>{
          b16ShelfPrefs=b16NormalizeShelves({order:['popularFilms'],hidden:['popularShows','trendingFilms','trendingShows','newFilms','newShows']});
          storeCloudSession(value);
        },session(USERS.normal));
        await waiting;
        await page.evaluate(()=>signOutCloud());
        release();
        await page.waitForFunction(()=>b102InFlight.size===0&&b102Owner==='');
        assert.equal(await page.locator('#b102-open-popularFilms-80255').count(),0);
        assert.equal(await page.evaluate(()=>$('#b102CatalogStatus').hidden&&$('#b16PickBtn').getClientRects().length>0),true);
      }finally{await app.close()}
    });

    await run('Artwork diagnostics can be used with the keyboard and distinguish browser and relay',async()=>{
      const app=await openApp(),{page}=app;
      try{
        const jpegProbe='https://image.tmdb.org/t/p/w185/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg';
        const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA14AAAAASUVORK5CYII=','base64');
        await page.route(jpegProbe,route=>route.fulfill({contentType:'image/png',body:png}));
        await page.evaluate(()=>openArtworkDiagnostics());
        await page.locator('#b102ArtworkProbe').focus();
        await page.keyboard.press('Enter');
        await page.getByText('Напрямую: OK. Резервный канал: доступен только в STAGING.',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>document.activeElement.id),'b102ArtworkProbe');
      }finally{await app.close()}
    });

    await run('native TV shows a real search grid with card actions and a guest catalogue on Home',async()=>{
      const app=await openApp({viewport:{width:960,height:540}}),{page}=app;
      try{
        await page.evaluate(()=>{
          document.documentElement.dataset.watchlistNativeTv='true';
          window.__watchlist27Installed=true;
        });
        const patch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
        assert.equal(await page.evaluate(patch),'installed');
        await page.locator('#b101OpenFilms').focus();
        await page.keyboard.press('Enter');
        await page.locator('[data-b65-film="593048"]').waitFor();
        await page.locator('[data-b65-film="593048"]').focus();
        await page.keyboard.press('Enter');
        await page.locator('#view-detail.active').waitFor();
        await page.locator('#detailBack').click();
        await page.waitForFunction(()=>document.activeElement.id==='b101OpenFilms');
        const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA14AAAAASUVORK5CYII=','base64');
        await page.route('https://image.tmdb.org/t/p/**/tv-fixture.png',route=>route.fulfill({contentType:'image/png',body:png}));
        await page.evaluate(()=>{
          showView('search');
          globalSearchQuery='Movie';globalSearchState.status='ok';
          globalSearchState.results=Array.from({length:6},(_,i)=>({id:9000+i,media_type:'movie',title:'Movie '+i,overview:'A long description',release_date:'2022-01-02',poster_path:'/tv-fixture.png'}));
          addDetailsCache.set(tmdbDetailsCacheKey('movie',9001),globalSearchState.results[1]);
          renderSearch();
          document.querySelector('#searchResults .tmdb-result-poster').focus();
        });
        // Cover the former delayed search-field autofocus while navigating a warm result.
        await page.waitForTimeout(100);
        assert.equal(await page.evaluate(()=>document.activeElement.matches('#searchResults article:first-child .tmdb-result-poster')),true);
        const posters=page.locator('#searchResults .tmdb-result-poster');
        await page.waitForFunction(()=>document.querySelector('#searchResults .tmdb-result-poster img')?.naturalWidth===1);
        assert.equal(await posters.count(),6);
        const first=await posters.nth(0).boundingBox(),second=await posters.nth(1).boundingBox();
        assert.equal(first.y,second.y);assert.ok(second.x>first.x);
        assert.equal(await page.locator('#searchResults article:first-child .tmdb-result-title').evaluate(node=>isTvFocusable(node)),false);
        await posters.nth(0).focus();
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.evaluate(()=>document.activeElement.matches('#searchResults article:first-child .tmdb-add')),true);
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('ArrowRight');
        assert.equal(await page.evaluate(()=>document.activeElement.matches('#searchResults article:nth-child(2) .tmdb-result-poster')),true);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.querySelector('#view-detail.active .detail-page-poster img')?.naturalWidth===1);
      }finally{await app.close()}
    });

    await run('native provider manager connects by consent, joins streams and clears disabled providers',async()=>{
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watchlist-native-manager-'));
      const app=await openApp({autoSync:false}),{page}=app;
      try{
        buildStaging(dir,'sb_publishable_local_fixture','',{native:true});
        await page.route('**/watchlist-staging/**',route=>{
          const file=path.join(dir,new URL(route.request().url()).pathname.split('/').pop()||'index.html');
          return fs.existsSync(file)?route.fulfill({path:file,contentType:contentType(file)}):route.abort();
        });
        const base='https://provider.example.org/';
        const hits=[];
        await page.route(base+'**',r=>{
          const path=r.request().url().slice(base.length);hits.push(path);
          return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{
            'manifest.json':{id:'external',name:'Test Cinema',resources:['catalog','meta','stream'],types:['movie'],catalogs:[{id:'open',type:'movie'}]},
            'meta/movie/tt0063350.json':{meta:{id:'tt0063350',type:'movie'}},
            'stream/movie/tt0063350.json':{streams:[{name:'1080p',infoHash:'a'.repeat(40),license:'Public Domain'},
              {url:base+'video.mp4',license:'CC0 1.0'},{url:'https://unexpected.example.org/test.mp4',license:'Public Domain'},
              {infoHash:'b'.repeat(40)},{url:base+'secret.mp4',behaviorHints:{proxyHeaders:{}},license:'CC0 1.0'}]},
            'catalog/movie/open.json':{metas:[{type:'movie',id:'tt0063350',name:'A classic'}]}
          }[path]});
        });
        await page.goto(origin+'/watchlist-staging/#home');
        await page.evaluate(()=>b24OpenProviderCenter());
        const panel=page.locator('#providerManager');
        await panel.locator(':scope > details > summary').click();
        await panel.locator('[data-file]').setInputFiles({name:'provider.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({url:base+'manifest.json'}))});
        await page.waitForFunction(()=>document.querySelector('[data-url]').value.endsWith('manifest.json'));
        assert.ok(await page.evaluate(async()=>{const panel=document.querySelector('#providerManager'),q=s=>panel.querySelector(s);const url='https://provider.example.org/manifest.json';
const upload=async file=>{const dt=new DataTransfer();dt.items.add(file);const f=q('[data-file]');f.files=dt.files;await f.onchange({target:f});return q('[data-url]').value===url};
const json=await upload(new File([JSON.stringify({url})],'provider.json',{type:'application/json'}));const make=await loadHomeInviteQr(),qr=make(0,'M');qr.addData(url);qr.make();const c=document.createElement('canvas'),n=qr.getModuleCount();c.width=c.height=(n+8)*6;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='black';for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(qr.isDark(i,j))ctx.fillRect((j+4)*6,(i+4)*6,6,6);
Object.defineProperty(window,'BarcodeDetector',{value:undefined,configurable:true});const image=await upload(new File([await new Promise(r=>c.toBlob(r))],'qr.png',{type:'image/png'}));
return json&&image}));
        assert.deepEqual(hits,[]);
        await panel.locator('[data-add]').click();
        await panel.locator('article').waitFor();
        await page.reload();
        const result=await page.evaluate(async()=>{
          const t={mediaType:'movie',kind:'movie',tmdbId:10331},p=b161Manager.active()[0];
          const rows=await b141TorrentLookup('',[p],t,{});
          const online=await b106Lookup(p.url,t,fetch,null);
          return [rows.length,rows[0]?.hash,online.map(v=>v.url),JSON.stringify(cloudPayload()).includes(p.url)];
        });
        assert.deepEqual(result,[1,'a'.repeat(40),[base+'video.mp4'],false]);
        await page.route('https://www.wikidata.org/w/api.php**',route=>{
          const query=new URL(route.request().url()).searchParams;
          const statement=value=>[{mainsnak:{datavalue:{value}}}];
          return route.fulfill({headers:{'access-control-allow-origin':'*'},json:query.get('action')==='query'
            ?{query:{search:[{title:'Q100'}]}}
            :{entities:{Q100:{id:'Q100',claims:{P4947:statement('999999999'),P345:statement('tt0063350')}}}}});
        });
        const outside=await page.evaluate(async()=>{
          const p=b161Manager.active()[0];
          const lookup=tmdbId=>p.lookup({kind:'movie',mediaType:'movie',tmdbId});
          return [(await lookup(999999999)).length,(await lookup(999999998)).length];
        });
        assert.deepEqual(outside,[2,0]);
        await page.evaluate(()=>b24OpenProviderCenter());
        await panel.locator(':scope > details > summary').click();
        await panel.getByText('Каталог · open').click();
        await panel.getByText('A classic').waitFor();
        await panel.getByText('Отключить').click();
        assert.equal(await page.evaluate(()=>b161Manager.active().length),0);
        // Opt-in JSON searches and Stremio lists must work without a private gateway.
        const searchHits=[];
        await page.route('https://jacred.su/**',r=>{
          const u=new URL(r.request().url());
          searchHits.push([u.pathname,u.searchParams.get('Query')]);
          return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{Results:[
            {Title:'Night of the Living Dead / 1968 / 1080p',MagnetUri:'magnet:?xt=urn:btih:'+'c'.repeat(40)+'&tr=https://untrusted.invalid',Seeders:12,Tracker:'Test',languages:['rus']},
            {Title:'Night of the Living Dead / 1990',InfoHash:'e'.repeat(40)},
            {Title:'Night of the Living Dead / 1968',InfoHash:'f'.repeat(40),Tmdb:123}
          ]}});
        });
        const torrentio='https://torrentio.strem.fun/';
        await page.route(torrentio+'**',r=>{
          const path=r.request().url().slice(torrentio.length);
          const streams=Array.from({length:145},(_,i)=>({
            name:'Torrentio\n720p',title:'Example 720p H264\n👤 7 💾 1.5 GB ⚙️ tracker\n🇬🇧 / 🇷🇺',
            infoHash:(i+1).toString(16).padStart(40,'0'),behaviorHints:{filename:'Movie.mp4'},fileIdx:0
          }));
          return r.fulfill({headers:{'access-control-allow-origin':'*'},json:path==='manifest.json'?
            {id:'com.stremio.torrentio.addon',name:'Torrentio',resources:[{name:'stream'}],types:['movie','series']}:
            path==='stream/movie/tt0063350.json'?{streams:[...streams,streams[0]]}:{streams:[]}});
        });
        assert.deepEqual(searchHits,[]);
        await panel.locator('[data-jacred]').click();
        await panel.locator('article').filter({hasText:'JacRed'}).waitFor();
        await panel.locator('[data-torrentio]').click();
        await panel.locator('article').filter({hasText:'Torrentio'}).waitFor();
        await page.reload();
        const parsed=await page.evaluate(async()=>{
          const target={mediaType:'movie',kind:'movie',tmdbId:10331,title:'Night of the Living Dead',year:1968};
          const list=b161Manager.active(),rows=await b141TorrentLookup('',list,target,{});
          const movie=rows.find(r=>r.hash==='c'.repeat(40)),first=rows.find(r=>r.hash.endsWith('01'));
          return [list.length,rows.length,rows.every(r=>r.manualMatch&&!r.managedGateway&&r.metadataPending&&!r.verifiedFiles),
            movie?.seedEstimate,movie?.audio,movie&&B25Catalog.magnet(movie),first?.releaseBytes,first?.audio,first?.fileHint,
            !/jacred|torrentio|untrusted/i.test(JSON.stringify(cloudPayload()))];
        });
        assert.deepEqual(parsed,[2,146,true,12,'RUS','magnet:?xt=urn:btih:'+'c'.repeat(40),1610612736,'ENG · RUS','Movie.mp4',true]);
        assert.deepEqual(searchHits,Array(2).fill(['/api/v2.0/indexers/all/results','Night of the Living Dead']));
        const catalog='https://v3-cinemeta.strem.io/',requests=[];
        await page.route(catalog+'**',r=>{
          const path=r.request().url().slice(catalog.length);
          requests.push(path);
          const data=path==='manifest.json'?
            {id:'com.linvo.cinemeta',resources:['catalog','meta'],types:['movie','series'],catalogs:[{id:'top',type:'movie'}]}:
            path.startsWith('catalog/series/')?{metas:[{type:'series',id:'tt0888888'},{type:'series',id:'../../admin'}]}:
            path.startsWith('catalog/movie/')?{metas:[{type:'movie',id:'tt0777777'},{type:'movie',id:'tt0666666'}]}:
            path==='meta/movie/tt0777777.json'?{meta:{type:'movie',id:'tt0777777',moviedb_id:99999991,year:'1957',name:'ZqCinema'}}:
            path==='meta/series/tt0888888.json'?{meta:{type:'series',id:'tt0888888',name:'ZqCinema',moviedb_id:'99999992',
              videos:[{season:1,episode:1,id:'tt0888888:1:1',name:'Pilot'},{season:2,episode:3,id:'tt0888888:2:3',name:'Three'},
              {season:1,episode:3,id:'tt0888888:2:3'},{season:2,episode:3,id:'tt0888888:2:3'}]}}:
            {meta:{type:'movie',id:'tt1111111',moviedb_id:99999993,name:'Wrong'}};
          return r.fulfill({headers:{'access-control-allow-origin':'*'},json:data});
        });
        assert.deepEqual(await page.evaluate(()=>b161Manager.cinemaSearch('ZqCinema')),[]);
        assert.deepEqual(requests,[]);
        await page.evaluate(()=>b24OpenProviderCenter());
        await panel.locator(':scope > details > summary').click();
        await panel.locator('[data-cine]').click();
        await panel.locator('article').filter({hasText:'Резервный поиск'}).waitFor();
        await page.evaluate(()=>closeModal());
        const view=await page.evaluate(async()=>{
          const rows=await loadGlobalSearchResults('ZqCinema',new AbortController().signal);
          const details=b160IndexedDetail('tv',99999992);
          return [rows.map(r=>r.id).sort(),details?.seasons.map(s=>[s.season_number,s.episodes[0].episode_number,s.episode_count]),
            JSON.stringify(cloudPayload()).includes('ZqCinema')];
        });
        assert.deepEqual(view,[[99999991,99999992],[[1,1,1],[2,3,1]],false]);
        assert.ok(!requests.some(path=>path.includes('admin')));
        const partial=await page.evaluate(async()=>{
          b160Index.aliases['99999994']=['ZqCinema Returns','tt2222222'];
          try{
            const hits=await loadGlobalSearchResults('ZqCinema',new AbortController().signal);
            return [hits.length,hits[0].cinemeta,hits.at(-1).id];
          }finally{delete b160Index.aliases['99999994']}
        });
        assert.deepEqual(partial,[3,true,99999994]);
        await page.evaluate(()=>openTmdbDetail('tv',99999992,{b160Indexed:true}));
        await page.locator('#detailPlay').waitFor();
        assert.equal(await page.locator('#detailPageStatus').textContent(),'Cinemeta');
        await page.evaluate(()=>b24OpenProviderCenter());
        await panel.locator(':scope > details > summary').click();
        await panel.locator('article').filter({hasText:'Резервный поиск'}).getByText('Отключить').click();
        assert.equal(await page.evaluate(()=>b160IndexedDetail('tv',99999992)),null);
        await page.evaluate(async()=>{
          const manager=b161Manager;
          const configs=Array.from({length:7},(_,i)=>({id:'extra-'+i,url:'https://extra'+i+'.example.org/api',enabled:true,types:['movie']}));
          localStorage.setItem('watchlist_staging_provider_manager:'+b25Owner(),JSON.stringify(configs));
          if(manager.active().length!==7)throw Error('Old provider cap');
          if(JSON.stringify(cloudPayload()).includes('extra0.example.org'))throw Error('Private provider synced');
          const pages=[];
          const hits=await b160FeedLookup(manager.active()[0],{kind:'movie',mediaType:'movie',tmdbId:10331},null,async url=>{
            const offset=Number(new URL(url).searchParams.get('offset'));
            pages.push(offset);
            return new Response('<rss xmlns:t="urn:test"><channel><t:response offset="'+offset+'" total="2"/><item><title>Release</title><t:attr name="infohash" value="'+(offset?'a':'b').repeat(40)+'"/></item></channel></rss>');
          });
          if(String(pages)!=='0,1'||hits.observations.size!==2||hits.length)throw Error('Pagination or rights');
          const hash='a'.repeat(40);
          if(B25Catalog.magnet({hash}).includes('&tr=')||!B25Catalog.magnet({hash,publicSwarm:true,rights:'Public Domain'}).includes('opentrackr.org'))throw Error('Tracker scope');
        });
      }finally{await app.close();fs.rmSync(dir,{recursive:true,force:true})}
    });
    await run('fresh native install resolves local IDs, signed XML and recommended mirror without any configured provider',async()=>{
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watchlist-native-search-'));
      const app=await openApp({autoSync:false}),{page}=app;
      try{
        buildStaging(dir,'sb_publishable_local_fixture','',{native:true});
        await page.route(/^https:\/\/(?:www\.wikidata\.org|query\.wikidata\.org|archive\.org|commons\.wikimedia\.org|video\.blender\.org)\//,r=>r.fulfill({
          headers:{'access-control-allow-origin':'*'},json:{query:{search:[]},results:{bindings:[]},metadata:{},files:[]}
        }));
        await page.route('**/watchlist-staging/**',route=>{
          const name=new URL(route.request().url()).pathname.split('/').pop()||'index.html';
          const file=path.join(dir,name);
          return fs.existsSync(file)?route.fulfill({path:file,contentType:contentType(file)}):route.fulfill({status:404});
        });
        await page.goto(origin+'/watchlist-staging/#home');
        const info=await page.evaluate(async()=>{
          const entry={endpoint:'https://feed.example.org/api',adapter:'torznab-xml',id:'open-search',name:'Open'};
          const hash='a'.repeat(40);
          const attrs={mediatype:'tv',tmdbid:'6560',season:'1',episode:'1',license:'Public Domain',infohash:hash};
          const target={mediaType:'tv',kind:'episode',tmdbId:6560,seasonNumber:1,episodeNumber:1,title:'private'};
          let url,redirect,credentials;
          async function read(extra={},prefix=''){
            return b160FeedLookup(entry,target,null,async (u,o)=>{
              url=u;redirect=o.redirect;credentials=o.credentials;
              return new Response(prefix+'<rss xmlns:t="urn:test"><channel><item><title>Series</title>'+
                '<t:attr name="category" value="2000"/><t:attr name="category" value="2010"/>'+Object.entries({...attrs,...extra}).map(([k,v])=>'<t:attr name="'+k+'" value="'+v+'"/>').join('')+
                '</item></channel></rss>');
            });
          }
          const rows=await read();
          let rejected=false;
          try{await read({},'<!DOCTYPE rss>')}catch{rejected=true}
          return [b160Search('tt0015648')[0].id,b160Search('Броненосец')[0].id,
            b160Search('tmdb:tv:6560')[0].seasons[0].episodes[0].episode_number,
            rows.length,rows[0].metadataPending,(await read({episode:'2'})).length,(await read({license:'Unknown'})).length,
            rejected,redirect,credentials,new URL(url).searchParams.get('season'),url.includes('private')];
        });
        assert.deepEqual(info,[643,643,1,1,true,0,0,true,'error','omit','1',false]);
        await page.evaluate(()=>{document.documentElement.dataset.watchlistNativeTv='true';showView('search')});
        await page.fill('#search','tt0015648');
        await page.click('#globalSearchForm button[type=submit]');
        await page.locator('#searchResults article[data-id="643"] .tmdb-preview-open').first().click({timeout:5000});
        await page.locator('#detailPlay').waitFor({timeout:4000});
        assert.equal(await page.evaluate(()=>activeDetailDetails.id),643);
        const result=await page.evaluate(async()=>{
          const host=document.createElement('form');
          host.innerHTML='<span></span><div id="b25TorrentPane"><button type="button" data-archive-mirror>MP4</button></div><div id="b24OnlinePane"><button type="button" class="b121-suggested">WEBM</button></div>';
          document.body.append(host);
          const target={kind:'movie',tmdbId:643,identityKey:'tmdb:movie:643'};
          const output=[];
          const mirror=host.querySelector('[data-archive-mirror]');
          b160Choices.set(mirror,'https://archive.org/example.mp4');
          for(const b of host.querySelectorAll('button'))b.onclick=()=>output.push(b.textContent);
          b160Recommend(host,target,host.firstChild);
          mirror.disabled=true;
          await Promise.resolve();
          const btn=host.querySelector('.b160-play');
          btn.focus();mirror.disabled=false;await Promise.resolve();btn.click();
          btn.blur();await Promise.resolve();btn.click();
          b160Failure={owner:b25Owner(),key:playbackProgressKey(target),url:b160Choices.get(mirror),until:Date.now()+2000};
          mirror.disabled=true;await Promise.resolve();btn.click();host.remove();btn.click();
          return output;
        });
        assert.deepEqual(result,['WEBM','MP4','WEBM']);
      }finally{await app.close();fs.rmSync(dir,{recursive:true,force:true})}
    });

    await run('staging artwork starts with a Windows catalogue, decodes images and revokes them after sign-out',async()=>{
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watchlist-artwork-test-'));
      const app=await openApp({autoSync:false}),{page}=app;
      const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA14AAAAASUVORK5CYII=','base64');
      let calls=0;
      try{
        buildStaging(dir,'sb_publishable_isolated_fixture');
        await page.route('**/watchlist-staging/**',async route=>{
          const name=new URL(route.request().url()).pathname.split('/').pop()||'index.html';
          if(name==='staging-base.js')return route.fulfill({body:BASE_DOCUMENT.replaceAll('\n','\r\n'),contentType:'text/javascript'});
          const file=path.join(dir,name);
          return fs.existsSync(file)?route.fulfill({path:file,contentType:contentType(file)}):route.fulfill({status:404});
        });
        await page.route('https://image.tmdb.org/t/p/w185/**',route=>
          route.request().url().endsWith('/direct.png')?route.fulfill({contentType:'image/png',body:png}):route.fulfill({status:204}));
        await page.route('**/functions/v1/tmdb-artwork',route=>{
          ++calls;
          assert.equal(route.request().postDataJSON().path,'/t/p/w185/relay.png');
          assert.match(route.request().headers().authorization,/^Bearer /);
          return route.fulfill({contentType:'image/png',body:png});
        });
        await page.goto(origin+'/watchlist-staging/#home');
        await page.waitForFunction(()=>window.__b80ArtworkStarted);
        await page.evaluate(()=>{
          for(const kind of ['direct','relay']){
            const image=document.createElement('img');image.id=kind;image.width=32;image.height=48;
            image.src='https://image.tmdb.org/t/p/w185/'+kind+'.png';
            document.querySelector('#view-home').prepend(image);
          }
        });
        await page.waitForFunction(()=>document.querySelector('#direct').naturalWidth===1&&B100Artwork.direct>0&&B100Artwork.failed>0);
        assert.equal(calls,0);
        await page.evaluate(value=>{cloudSession=value;window.dispatchEvent(new Event('resize'));},session(USERS.normal));
        await page.waitForFunction(()=>{
          const img=document.querySelector('#relay');return img.src.startsWith('blob:')&&img.complete&&img.naturalWidth===1&&B100Artwork.relay===1;
        });
        assert.equal(calls,1);
        await page.evaluate(()=>{cloudSession=null;window.dispatchEvent(new Event('resize'));});
        await page.waitForFunction(()=>document.querySelector('#relay').src.endsWith('/relay.png'));
        assert.equal(calls,1);
      }finally{await app.close();fs.rmSync(dir,{recursive:true,force:true})}
    });

    await run('home catalog shelf uses exact live versions, remains deduplicated and filters the library',async()=>{
      const app=await openApp({viewport:{width:1280,height:720}});
      const {page}=app;
      try{
        await page.clock.install();
        await page.evaluate(()=>{
          const film=items.find(item=>item.type==='M'),series=items.find(item=>item.type==='S');
          const movieKey='movie|'+homeLibraryIdentity(film),episodeKey='episode|'+homeLibraryIdentity(series)+'|1|1';
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[
            {targetKey:movieKey,url:'https://synthetic.example.test/a.mp4',expiresAt:new Date(Date.now()+4000).toISOString()},
            {targetKey:movieKey,url:'https://synthetic.example.test/b.mp4',expiresAt:new Date(Date.now()+10000).toISOString()},
            {targetKey:episodeKey,url:'https://synthetic.example.test/old.mp4',expiresAt:new Date(Date.now()-1000).toISOString()}
          ]}));
        });
        const shelf=page.locator('#b35CatalogueShelf');
        assert.equal(await shelf.locator('.media-card').count(),1);
        assert.equal(await page.locator('#topCarousel .media-card').count(),1);
        assert.match(await shelf.locator('p').innerText(),/Фильмы · 1/);
        await page.locator('#b35HomeSources').press('Enter');
        await page.getByRole('button',{name:/Домашний каталог · 2 действующих ссылок из 3/}).waitFor();
        assert.equal(await page.evaluate(async()=>{
          $('#modalBack').click();
          const poster=$('#b35CatalogueShelf .detail-poster');
          poster.focus();
          await new Promise(resolve=>requestAnimationFrame(resolve));
          return document.activeElement===poster;
        }),true);
        assert.equal(await page.locator('#modalBg').isVisible(),false);
        await page.keyboard.press('Enter');
        await page.locator('#b35DetailCatalogue').waitFor();
        assert.equal(await page.locator('#detailPlay').evaluate(button=>!!(button.compareDocumentPosition(document.querySelector('.detail-page-overview'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
        await page.locator('#detailBack').press('Enter');
        await shelf.locator('.detail-poster').first().waitFor();
        const first=shelf.locator('.detail-poster').first();
        await first.focus();
        await page.clock.fastForward(5000);
        assert.equal(await first.evaluate(el=>el===document.activeElement),true);
        await shelf.getByRole('button',{name:'Весь список'}).press('Enter');
        assert.equal(await page.locator('#list .row').count(),1);
        assert.match(await page.locator('#b18LibraryFilters').innerText(),/В домашнем каталоге/);
        await page.evaluate(()=>showView('home'));
        await page.clock.fastForward(6000);
        assert.equal(await shelf.isVisible(),false);
        assert.equal(await page.locator('#topCarousel .media-card').count(),2);
        assert.equal(await page.evaluate(()=>JSON.stringify(cloudPayload()).includes('synthetic.example.test')),false);
      }finally{await app.close()}
    });

    // Beta 36: refresh availability without replacing the open detail controls.
    await run('catalogue expiry and replacement update an open detail without losing focus',async()=>{
      const app=await openApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.clock.install();
        await page.evaluate(()=>openLibraryDetail(idFor(items.find(item=>item.type==='M'))));
        await page.locator('#detailPlay').waitFor();
        await page.clock.runFor(100);
        assert.equal(await page.locator('#b35DetailCatalogue').isVisible(),false);
        await page.locator('#detailPlay').focus();
        await page.evaluate(()=>{
          window.__b36OriginalPlay=document.getElementById('detailPlay');
          const film=items.find(item=>item.type==='M');
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{
            targetKey:'movie|'+homeLibraryIdentity(film),url:'https://synthetic.example.test/live.mp4',expiresAt:new Date(Date.now()+3000).toISOString()
          }]}));
        });
        await page.locator('#b35DetailCatalogue').waitFor();
        await page.clock.fastForward(3100);
        assert.equal(await page.locator('#b35DetailCatalogue').isVisible(),false);
        assert.equal(await page.evaluate(()=>document.activeElement===window.__b36OriginalPlay&&document.getElementById('detailPlay')===window.__b36OriginalPlay),true);
        await page.evaluate(()=>{
          const film=items.find(item=>item.type==='M');
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{
            targetKey:'movie|'+homeLibraryIdentity(film),url:'https://synthetic.example.test/refreshed.mp4',expiresAt:new Date(Date.now()+60000).toISOString()
          }]}));
        });
        await page.locator('#b35DetailCatalogue').waitFor();
        assert.equal(await page.evaluate(()=>document.activeElement===window.__b36OriginalPlay),true);
      }finally{await app.close()}
    });

    await run('catalogue filtered list removes expired rows and preserves TV focus role',async()=>{
      const app=await openApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.clock.install();
        await page.evaluate(()=>{
          const film=items.find(item=>item.type==='M'),series=items.find(item=>item.type==='S');
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[
            {targetKey:'movie|'+homeLibraryIdentity(film),url:'https://synthetic.example.test/film.mp4',expiresAt:new Date(Date.now()+5000).toISOString()},
            {targetKey:'episode|'+homeLibraryIdentity(series)+'|1|1',url:'https://synthetic.example.test/series.mp4',expiresAt:new Date(Date.now()+15000).toISOString()}
          ]}));
          b35OpenAvailableLibrary();
        });
        await page.clock.runFor(100);
        assert.equal(await page.locator('#list .row').count(),2);
        await page.evaluate(()=>{
          const film=items.find(item=>item.type==='M'),id=idFor(film);
          [...document.querySelectorAll('#list .row')].find(row=>row.dataset.id===id).querySelector('.detail-title').focus();
        });
        await page.clock.fastForward(5100);
        assert.equal(await page.locator('#list .row').count(),1);
        assert.equal(await page.evaluate(()=>document.activeElement.classList.contains('detail-title')&&document.activeElement.closest('.row')?.dataset.id===idFor(items.find(item=>item.type==='S'))),true);
        assert.match(await page.locator('#b18LibraryFilters').innerText(),/В домашнем каталоге/);
        await page.clock.fastForward(10100);
        assert.equal(await page.locator('#list .row').count(),0);
        assert.equal(await page.evaluate(()=>document.activeElement===document.getElementById('b18LibraryFilters')),true);
      }finally{await app.close()}
    });

    // Beta 37: source chooser lifetimes, stable selection and recovery.
    await run('Beta 37 home source expires in an open chooser without silently selecting another',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.clock.install();
        await page.evaluate(()=>{
          const key=playbackProgressKey(fixtureTarget);
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[
            {targetKey:key,url:'https://media.example.test/first.mp4',format:'mp4',expiresAt:new Date(Date.now()+5000).toISOString()},
            {targetKey:key,url:'https://media.example.test/second.mp4',format:'mp4'}]}));
          openPlaybackSourceSetup(fixtureTarget);
        });
        await selectSourceTab(page,'home');
        const cards=page.locator('#b18SourceCards button');
        await cards.first().click();await page.locator('#homeEngineOpen').focus();
        await page.clock.fastForward(5100);
        assert.equal(await cards.first().isDisabled(),true);
        assert.equal(await cards.nth(1).isEnabled(),true);
        assert.equal(await page.locator('#homeEngineOpen').isDisabled(),true);
        assert.equal(await page.evaluate(()=>document.activeElement===document.querySelectorAll('#b18SourceCards button')[1]),true);
        await cards.nth(1).click();assert.equal(await page.locator('#homeEngineOpen').isEnabled(),true);
      }finally{await app.close()}
    });
    await run('Beta 37 catalogue replacement keeps the exact valid choice and TV focus',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.evaluate(()=>{
          const key=playbackProgressKey(fixtureTarget);
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:key,url:'https://media.example.test/a.mp4',format:'mp4'}]}));
          openPlaybackSourceSetup(fixtureTarget);
        });
        await selectSourceTab(page,'home');
        const cards=page.locator('#b18SourceCards button');await cards.first().click();await cards.first().focus();
        const old=await cards.first().getAttribute('data-source-id');
        await page.evaluate(()=>{
          const key=playbackProgressKey(fixtureTarget);
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:key,url:'https://media.example.test/a.mp4',format:'mp4'},{targetKey:key,url:'https://media.example.test/b.mp4',format:'mp4'}]}));
        });
        await page.waitForFunction(()=>document.querySelectorAll('#b18SourceCards button').length===2);
        assert.notEqual(await cards.first().getAttribute('data-source-id'),old);
        assert.equal(await cards.first().getAttribute('aria-pressed'),'true');
        assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('#b18SourceCards button')),true);
        assert.equal(await page.locator('#homeEngineOpen').isEnabled(),true);
      }finally{await app.close()}
    });
    await run('Beta 37 online expiry removes stale variants while keeping usable alternatives',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.clock.install();
        const deadline=await page.evaluate(()=>Date.now()+15000);
        await page.route('https://catalog.example.test/**',route=>route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[{url:'https://media.example.test/short.mp4',format:'mp4',label:'Short-lived variant',expiresAt:deadline},{url:'https://media.example.test/long.mp4',format:'mp4',label:'Stable variant'}]})}));
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);openPlaybackSourceSetup(fixtureEpisode)});
        await selectSourceTab(page,'online');
        const expiring=page.getByText('Short-lived variant',{exact:true});await expiring.waitFor();await page.locator('.b24-online-results button').filter({hasText:'Short-lived variant'}).focus();
        await page.clock.fastForward(15100);
        assert.equal(await expiring.count(),0);assert.equal(await page.getByText('Stable variant',{exact:true}).isVisible(),true);
        assert.match(await page.locator('.b24-online-status').innerText(),/истекли/);
      }finally{await app.close()}
    });
    await run('Beta 37 Retry remembers the original Home Engine route across catalogue replacement',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.route('https://catalog.example.test/catalogue.json',async route=>{
          const payload=await page.evaluate(()=>({version:1,sources:[{targetKey:playbackProgressKey(fixtureTarget),url:'https://media.example.test/stable.mp4?rev=2',format:'mp4',expiresAt:new Date(Date.now()+60000).toISOString()}]}));
          await route.fulfill({json:payload});
        });
        await page.evaluate(()=>{
          homeEnginePairedUrl='https://catalog.example.test/catalogue.json';
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:playbackProgressKey(fixtureTarget),url:'https://media.example.test/stable.mp4?rev=1',format:'mp4'}]}));
          openPlaybackSourceSetup(fixtureTarget);
        });
        await selectSourceTab(page,'home');await page.locator('#homeEngineOpen').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
        await page.evaluate(()=>{
          fixtureSignal('can-play');fixtureSignal('playing');fixtureSignal('timeupdate',45);
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:playbackProgressKey(fixtureTarget),url:'https://media.example.test/other.mp4',format:'mp4'}]}));
          fixtureSignal('error');
        });
        await page.locator('#playerRetry').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('rev=2'));
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),45);
      }finally{await app.close()}
    });
    // Beta 38: explicit filtering, device preferences and safe focus recovery.
    await run('Beta 38 format filter, saved sort, reset and source counts',async()=>{
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      try{
        await page.route('https://catalog.example.test/**',async route=>{
          await route.fulfill({json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[
            {url:'https://media.example.test/a.mp4',format:'mp4',label:'B38 MP4',quality:'1080p',audio:'Original'},
            {url:'https://media.example.test/b.m3u8',format:'hls',label:'B38 HLS',quality:'720p',audio:'Dub'},
            {url:'https://media.example.test/c.webm',format:'webm',label:'B38 WebM',audio:'Original'}]}});
        });
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);openPlaybackSourceSetup(fixtureEpisode)});
        await page.getByText('B38 MP4',{exact:true}).waitFor();
        await page.locator('.b35-online-order').selectOption('smallest');
        assert.match(await page.locator('.b24-online-results button').first().innerText(),/B38 HLS/);
        assert.match(await page.locator('.b24-online-results button').last().innerText(),/B38 WebM/);
        await page.locator('.b38-format').selectOption('mp4');
        assert.equal(await page.locator('.b24-online-results button').count(),1);
        assert.match(await page.locator('.b38-summary').innerText(),/1 из 3/);
        await page.evaluate(()=>{closeModal();openPlaybackSourceSetup(fixtureEpisode)});
        await page.getByText('B38 MP4',{exact:true}).waitFor();
        assert.equal(await page.locator('.b38-format').inputValue(),'mp4');
        assert.equal(await page.locator('.b35-online-order').inputValue(),'smallest');
        await page.locator('.b38-clear').click();
        assert.equal(await page.locator('.b24-online-results button').count(),3);
        assert.equal(await page.locator('.b38-format').inputValue(),'');
        assert.equal(await page.locator('.b35-online-order').inputValue(),'preferred');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }finally{await app.close()}
    });
    await run('Beta 38 missing preferences fall back visibly, unique last success is labelled',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.route('https://catalog.example.test/**',async route=>{
          await route.fulfill({json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[
            {url:'https://media.example.test/remember.mp4',format:'mp4',label:'B38 Remember',quality:'1080p',audio:'Original'},
            {url:'https://media.example.test/other.webm',format:'webm',label:'B38 Other',quality:'720p',audio:'Dub'}]}});
        });
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);b16Save('watchlist_online_filters_v1',{format:'hls',quality:'2160p'});openPlaybackSourceSetup(fixtureEpisode)});
        await page.getByText('B38 Remember',{exact:true}).waitFor();
        assert.match(await page.locator('.b38-summary').innerText(),/предпочтения недоступны/);
        assert.equal(await page.locator('.b24-online-results button').count(),2);
        await page.locator('.b38-clear').click();
        await page.getByText('B38 Remember',{exact:true}).click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('remember.mp4'));
        await page.evaluate(()=>fixtureSignal('can-play'));
        await page.locator('#playerChangeSource').click();await selectSourceTab(page,'online');
        await page.getByText('B38 Remember',{exact:true}).waitFor();
        assert.match(await page.locator('.b24-online-results button').first().innerText(),/Последний успешный/);
        assert.equal(await page.locator('.b24-online-results button').filter({hasText:'Последний успешный'}).count(),1);
      }finally{await app.close()}
    });
    // Beta 39–40: local remembered source, episode navigation and recovery guidance.
    await run('Beta 39 restores a uniquely remembered source after session memory is cleared, then forgets it',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.route('https://catalog.example.test/**',async route=>{
          await route.fulfill({json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[
            {url:'https://media.example.test/b39-other.mp4',format:'mp4',label:'B39 Other',quality:'720p',audio:'Original'},
            {url:'https://media.example.test/b39-memory.mp4?sig=b39-secret',format:'mp4',label:'B39 Remember',quality:'1080p',audio:'Original'}]}});
        });
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);openPlaybackSourceSetup(fixtureEpisode)});
        await page.getByText('B39 Remember',{exact:true}).click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('b39-memory.mp4'));
        await page.evaluate(async()=>{fixtureSignal('can-play');await b39WriteChain;b34SuccessfulOnline.clear()});
        assert.doesNotMatch(await page.evaluate(()=>localStorage.getItem(B39_MEMORY_KEY)),/b39-secret|https:|Fixture series/);
        assert.equal(await page.evaluate(()=>b16Load(B39_MEMORY_KEY,[]).length),1);
        await page.locator('#playerChangeSource').click();await selectSourceTab(page,'online');
        await page.locator('.b24-online-results button').filter({hasText:'Последний успешный'}).waitFor();
        assert.match(await page.locator('.b24-online-results button').first().innerText(),/B39 Remember/);
        await page.locator('.b39-forget').click();await page.evaluate(()=>b39WriteChain);
        assert.equal(await page.locator('.b24-online-results button').filter({hasText:'Последний успешный'}).count(),0);
        assert.equal(await page.evaluate(()=>b16Load(B39_MEMORY_KEY,[]).length),0);
      }finally{await app.close()}
    });
    await run('Beta 40.1 desktop episode jump opens the existing selector and keeps playback',async()=>{
      const app=await playerApp({viewport:{width:1920,height:1080}}),{page}=app;
      try{
        await page.evaluate(()=>openPlaybackSourceSetup(fixtureEpisode));await chooseUrl(page);
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
        await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('playing');window.b401Attempt=playerAttempt});
        assert.equal(await page.locator('#playerContentPanel').isVisible(),false);
        await page.locator('#b40Episodes').click();
        const current=page.locator('#playerEpisodeList [aria-current="true"]');
        await current.waitFor();
        await page.waitForFunction(()=>document.activeElement?.matches('#playerEpisodeList [aria-current="true"]'));
        assert.equal(await current.getAttribute('data-episode'),'1');
        await page.locator('#modalBack').click();
        await page.locator('#playerSeasonList [data-season="2"]').click();
        await page.locator('#playerEpisodeList [data-episode="1"]').waitFor();
        assert.match(await page.locator('#playerEpisodeList').innerText(),/Final/);
        assert.equal(await page.evaluate(()=>playerAttempt===b401Attempt&&activePlaybackTarget.seasonNumber===1),true);
        await page.locator('#modalBack').click();
        await page.locator('#modalBack').click();
        await page.waitForFunction(()=>document.querySelector('#modalBg').classList.contains('hidden'));
        await page.waitForFunction(()=>document.activeElement?.id==='b40Episodes');
        assert.equal(await page.evaluate(()=>playerAttempt===b401Attempt),true);
      }finally{await app.close()}
    });
    await run('Beta 40.1 portrait episode jump focuses the visible panel and switches season',async()=>{
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      try{
        await page.evaluate(()=>openPlaybackSourceSetup(fixtureEpisode));await chooseUrl(page);
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
        await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('playing');window.b401Attempt=playerAttempt});
        await page.locator('#playerPanelEpisodes [aria-current="true"]').waitFor();
        await page.locator('#b40Episodes').click();
        await page.waitForFunction(()=>document.activeElement?.matches('#playerPanelEpisodes [aria-current="true"]'));
        await page.locator('#playerPanelSeasons [data-season="2"]').click();
        await page.waitForFunction(()=>document.querySelector('#playerPanelEpisodes')?.textContent.includes('Final'));
        assert.equal(await page.evaluate(()=>playerAttempt===b401Attempt&&activePlaybackTarget.seasonNumber===1),true);
      }finally{await app.close()}
    });
    await run('Beta 40 playback failure provides source-specific guidance while preserving Retry',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));await chooseUrl(page);
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
        await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('playing');fixtureSignal('timeupdate',42);fixtureSignal('error')});
        await page.locator('#b40FailureAdvice').waitFor();
        assert.match(await page.locator('#b40FailureAdvice').innerText(),/адрес видео/);
        await page.locator('#playerRetry').click();await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),42);
      }finally{await app.close()}
    });
    // Beta 41–45: explicit resume, source center, provider comparison and truthful availability.
    await run('Beta 45 quick continue fetches a fresh unique remembered variant and resumes at checkpoint',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        let queries=0;
        await page.route('https://catalog.example.test/**',async route=>{
          queries++;assert.equal(new URL(route.request().url()).search,'?media=tv&tmdbId=8&season=1&episode=1');
          await route.fulfill({json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[
            {url:'https://media.example.test/b45-renewed.mp4?sig=fresh-private',format:'mp4',label:'B45 saved',quality:'1080p',audio:'Original'},
            {url:'https://media.example.test/b45-other.webm',format:'webm',label:'Other',quality:'720p',audio:'Dub'}]}});
        });
        await page.evaluate(async()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);await b39RememberChoice(b34OnlineKey(fixtureEpisode),b34OnlineVariant({providerEndpoint:'https://catalog.example.test/sources',format:'mp4',label:'B45 saved',quality:'1080p',audio:'Original'}));b34SuccessfulOnline.clear();fixtureSeed(fixtureEpisode,34)});
        assert.equal(queries,0);
        await page.locator('#continueCarousel .continue-quick').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('b45-renewed.mp4'));
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
        assert.equal(queries,1);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([localStorage.getItem(B39_MEMORY_KEY),cloudPayload(),makeFullBackup(false)])),/fresh-private|b45-renewed/);
      }finally{await app.close()}
    });
    await run('Beta 45 no remembered source performs no lookup, manual fallback does not autoplay',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        let queries=0;
        await page.route('https://catalog.example.test/**',async route=>{queries++;await route.fulfill({json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[{url:'https://media.example.test/only.mp4',format:'mp4',label:'Only source'}]}})});
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);b16Save(B34_PROVIDER_PREF,{auto:true});fixtureSeed(fixtureEpisode,34)});
        const quick=page.locator('#continueCarousel .continue-quick');await quick.focus();await page.keyboard.press('Enter');
        await page.waitForFunction(()=>document.querySelector('#b45QuickStatus')?.textContent.includes('не сохранён'));
        assert.equal(queries,0);
        await page.locator('#modalBack').click();await page.waitForFunction(()=>document.activeElement?.classList.contains('continue-quick'));
        await quick.click();await page.waitForFunction(()=>document.querySelector('#b45QuickStatus')?.textContent.includes('не сохранён'));
        await page.locator('#b45QuickManual').click();await page.getByText('Only source',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>currentView),'home');assert.equal(queries,1);
      }finally{await app.close()}
    });
    await run('Beta 45 ambiguous remembered source leaves the manual choice and saved position intact',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.route('https://catalog.example.test/**',async route=>{await route.fulfill({json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:['a','b'].map(n=>({url:'https://media.example.test/'+n+'.mp4',format:'mp4',label:'Same',quality:'1080p',audio:'Original'}))}})});
        await page.evaluate(async()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);await b39RememberChoice(b34OnlineKey(fixtureEpisode),b34OnlineVariant({providerEndpoint:'https://catalog.example.test/sources',format:'mp4',label:'Same',quality:'1080p',audio:'Original'}));fixtureSeed(fixtureEpisode,34)});
        await page.locator('#continueCarousel .continue-quick').click();await page.waitForFunction(()=>document.querySelector('#b45QuickStatus')?.textContent.includes('не найден однозначно'));
        assert.equal(await page.evaluate(()=>currentView),'home');assert.equal(await page.evaluate(()=>resumablePlaybackProgress(fixtureEpisode).currentTime),34);
        await page.locator('#b45QuickManual').click();await page.waitForFunction(()=>document.querySelectorAll('.b24-online-results button').length===2);
      }finally{await app.close()}
    });
    await run('Beta 45 service center is read-only, explicit and respects online-only mode',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        let online=0,home=0,torr=0;
        await page.route('https://catalog.example.test/**',async route=>{online++;assert.equal(new URL(route.request().url()).search,'?media=movie&tmdbId=10378');await route.fulfill({json:{version:1,target:{media:'movie',tmdbId:10378},sources:[]}})});
        await page.route('https://home.example.test/**',async route=>{home++;await route.fulfill({json:{version:1,sources:[{targetKey:'movie|tmdb:movie:7',url:'https://media.example.test/health.mp4'}]}})});
        await page.route('http://127.0.0.1:8090/**',async route=>{torr++;await route.abort()});
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);b25SaveProfiles({mode:'online',local:'http://127.0.0.1:8090'});homeEnginePairedUrl='https://home.example.test/catalog.json';window.b45HealthInitial=[homeEngineSources,homeEngineSourceSequence,b25ActiveServer];openSourceCenter()});
        assert.equal(home+online+torr,0);await page.locator('#b45CheckAll').click();
        await page.waitForFunction(()=>document.querySelector('#b45CheckStatus')?.textContent.includes('Проверка завершена'));
        assert.match(await page.locator('[data-health="home"]').innerText(),/1 из 1.*Видео не проверялось/);
        assert.match(await page.locator('[data-health="online"]').innerText(),/2 из 2/);
        assert.match(await page.locator('[data-health="torrent"]').innerText(),/не выполняются/);
        assert.deepEqual([home,online,torr],[1,1,0]);
        assert.equal(await page.evaluate(()=>homeEngineSources===b45HealthInitial[0]&&homeEngineSourceSequence===b45HealthInitial[1]&&b25ActiveServer===b45HealthInitial[2]),true);
      }finally{await app.close()}
    });
    await run('Torrent connection file requires explicit activation, probes and disconnects without touching TorrServer',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        const endpoint='https://catalog.example.org/torznab/v1/catalog.json';
        let checks=0;
        await page.route('https://catalog.example.org/**',async route=>{
          checks++;
          assert.equal(new URL(route.request().url()).pathname,'/torznab/v1/health.json');
          await route.fulfill({json:{version:1,entries:[],diagnostics:[{id:'open',status:'ready',movie:true}]}});
        });
        await page.evaluate(()=>openSourceCenter());
        await page.locator('#b108TorznabSettings').click();
        const value={format:'watchlist-torrent-connection',version:1,endpoint};
        await page.locator('#b108TorrentConnectionFile').setInputFiles({name:'connect.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
        await page.waitForFunction(()=>document.querySelector('#b108TorrentCatalogUrl')?.value.includes('/torznab/v1/'));
        assert.equal(await page.evaluate(()=>b80CatalogSetting()),'');
        assert.equal(checks,0);
        await page.locator('#b108TorrentConnect').click();
        assert.equal(await page.evaluate(()=>b80CatalogSetting()),endpoint);
        await page.locator('#b108TorrentProbe').click();
        await page.waitForFunction(()=>document.querySelector('#b108TorrentStatus')?.textContent.includes('Torznab отвечает'));
        assert.equal(checks,1);
        await page.locator('#b108TorrentDisconnect').click();
        assert.equal(await page.evaluate(()=>b80CatalogSetting()),'');
      }finally{await app.close()}
    });
    await run('Beta 45 source center is reachable from picker and returns without launching media',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));await page.locator('#b45SourceCenter').click();await page.locator('#b45CheckAll').waitFor();
        await page.locator('#modalBack').click();await page.locator('#playbackSetupTarget').waitFor();assert.equal(await page.evaluate(()=>currentView),'home');
      }finally{await app.close()}
    });
    await run('Beta 45 provider comparison keeps same-host catalogs separate and reset restores all',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.route('https://catalog.example.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);await route.fulfill({json:{version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[{url:'https://media.example.test/'+name+'.mp4',format:'mp4',label:'B45 '+name,quality:'1080p'}]}})});
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/one','https://catalog.example.test/two']);openPlaybackSourceSetup(fixtureEpisode)});
        await page.waitForFunction(()=>document.querySelectorAll('.b24-online-results button').length===2);
        const select=page.locator('.b45-provider');assert.equal(await select.locator('option').count(),3);
        await select.selectOption('https://catalog.example.test/two');assert.equal(await page.locator('.b24-online-results button').count(),1);
        assert.match(await page.locator('.b24-online-results').innerText(),/B45 two/);assert.match(await page.locator('.b24-online-results').innerText(),/Срок не указан/);
        await page.locator('.b38-clear').click();assert.equal(await page.locator('.b24-online-results button').count(),2);assert.equal(await select.inputValue(),'');
        assert.equal(await page.evaluate(()=>Object.hasOwn(b16Load('watchlist_online_filters_v1',{}),'provider')),false);
      }finally{await app.close()}
    });
    await run('Beta 45 detail shows exact live variant count and updates without rebuilding the focused control',async()=>{
      const app=await openApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.evaluate(()=>{const film=items.find(item=>item.type==='M');openLibraryDetail(idFor(film))});await page.locator('#detailPlay').waitFor();await page.locator('#detailPlay').focus();
        await page.evaluate(()=>{window.b45Original=document.getElementById('detailPlay');const film=items.find(item=>item.type==='M'),key='movie|'+homeLibraryIdentity(film);importHomeEngineCatalogue(JSON.stringify({version:1,sources:['a','b'].map(n=>({targetKey:key,url:'https://media.example.test/'+n+'.mp4'}))}))});
        await page.waitForFunction(()=>document.querySelector('#b35DetailCatalogue')?.textContent.includes('ссылок: 2'));
        await page.evaluate(()=>{const film=items.find(item=>item.type==='M');importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:'movie|'+homeLibraryIdentity(film),url:'https://media.example.test/a.mp4'}]}))});
        await page.waitForFunction(()=>document.querySelector('#b35DetailCatalogue')?.textContent.includes('ссылок: 1'));
        assert.equal(await page.evaluate(()=>document.activeElement===b45Original&&document.getElementById('detailPlay')===b45Original),true);
      }finally{await app.close()}
    });
    await run('Beta 24 open movie from persisted string TMDB ID and resume in existing player', async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.evaluate(()=>{
          window.openFilmTarget={...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny',year:2008};
          fixtureSeed(openFilmTarget,34);openPlaybackSourceSetup(openFilmTarget);
        });
        await page.locator('#b24OnlinePane:visible').waitFor();
        await page.getByText('Big Buck Bunny — открытый фильм',{exact:true}).click();
        await page.locator('#playerResume').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('Big_Buck_Bunny_4K.webm.480p.vp9.webm'));
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
        assert.match(await page.locator('#playerSubtitle').innerText(),/Blender Open Movie/);
        assert.equal(await page.evaluate(()=>activePlaybackSourceRef.targetKey), 'movie|tmdb:movie:10378');
      }finally{await app.close()}
    });
    for(const viewport of [{width:390,height:844},{width:1920,height:1080}]){
      await run(`Beta 24 online episode variant switching, privacy and layout ${viewport.width}`,async()=>{
        const app=await playerApp({viewport}),{page}=app;
        const secret='https://media.example.test/episode.mp4?sig=beta24-fixture-private';
        try{
          await page.route('https://catalog.example.test/**',async route=>{
            const u=new URL(route.request().url());
            assert.equal(u.search,'?media=tv&tmdbId=8&season=1&episode=1');
            await route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},sources:[{url:secret,format:'mp4',label:'Fixture MP4',quality:'1080p',audio:'Original'},{url:'https://media.example.test/episode.webm?sig=beta24-fixture-private',format:'webm',label:'Fixture WebM',quality:'2160p',audio:'Original'}]})});
          });
          await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);fixtureSeed(fixtureEpisode,34);openPlaybackSourceSetup(fixtureEpisode)});
          await page.getByText('Fixture MP4',{exact:true}).waitFor();
          await page.locator('.b35-online-order').selectOption('resolution');
          assert.match(await page.locator('.b24-online-results button').first().innerText(),/2160p/);
          await page.locator('.b24-quality').selectOption('1080p');
          assert.equal(await page.locator('.b24-online-results button').count(),1);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          await page.getByText('Fixture MP4',{exact:true}).click();await page.locator('#playerResume').click();
          await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/mp4');
          await page.evaluate(()=>{fixtureSignal('can-play');activePlayerElement().currentTime=55});
          await page.locator('#playerChangeSource').click();await selectSourceTab(page,'online');
          await page.waitForFunction(()=>document.querySelector('.b24-quality')?.value==='1080p');
          await page.locator('.b24-quality').selectOption('');
          await page.getByText('Fixture WebM',{exact:true}).click();
          await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/webm');
          await page.evaluate(()=>fixtureSignal('can-play'));
          assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),55);
          assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([Object.values(localStorage),Object.values(sessionStorage),cloudPayload(),makeFullBackup(false),location.href])),/beta24-fixture-private/);
        }finally{await app.close()}
      });
    }
    await run('Beta 24 refuses mismatched and expired source references',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        const result=await page.evaluate(async()=>{
          const ref={kind:'online-provider',targetKey:playbackProgressKey(fixtureEpisode),format:'mp4',url:'https://media.example.test/fixture.mp4',provider:'fixture'};
          const refuse=async(r,t)=>{try{await resolvePlaybackSource(r,t);return false}catch(e){return e instanceof PlaybackSourceUnavailable}};
          return [await refuse(ref,fixtureTarget),await refuse({...ref,expiresAt:1},fixtureEpisode),await refuse({...ref,url:'http://media.example.test/fixture.mp4'},fixtureEpisode)];
        });assert.deepEqual(result,[true,true,true]);
      }finally{await app.close()}
    });
    await run('expired online source retries from fresh catalogue at the playback checkpoint',async()=>{
      const app=await playerApp(),{page}=app;
      let calls=0;
      try{
        await page.route('https://catalog.example.test/**',route=>{
          const count=++calls;
          return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},json:{
            version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},
            sources:[{url:'https://media.example.test/part'+count+'.mp4',format:'mp4',label:'Renewable MP4',quality:'1080p',expiresAt:Date.now()+(count===1?60000:300000)}]
          }});
        });
        await page.evaluate(()=>{b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);openPlaybackSourceSetup(fixtureEpisode)});
        await page.getByText('Renewable MP4',{exact:true}).click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.endsWith('/part1.mp4'));
        await page.evaluate(()=>{
          fixtureSignal('can-play');fixtureSignal('playing');fixtureSignal('timeupdate',42);
          activePlaybackSourceRef.expiresAt=Date.now()-1;
          fixtureSignal('error');
        });
        await page.locator('#playerRetry').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.endsWith('/part2.mp4'));
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),42);
        assert.equal(calls,2);
      }finally{await app.close()}
    });
    await run('connected sources open together and online failure leaves Home Engine playable',async()=>{
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      try{
        let release;
        const delayed=new Promise(resolve=>{release=resolve});
        await page.route('https://catalog.example.test/**',async route=>{
          await delayed;
          await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},json:{invalid:true}});
        });
        await page.evaluate(()=>{
          b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:playbackProgressKey(fixtureEpisode),url:'https://media.example.test/library.mp4'}]}));
          openPlaybackSourceSetup(fixtureEpisode);
        });
        assert.equal(await page.locator('[data-mode=all]').getAttribute('aria-pressed'),'true');
        await page.locator('#homeEngineOpen:visible').waitFor();
        await page.getByText('Поиск онлайн-источников…',{exact:true}).waitFor();
        release();
        await page.getByText('Поиск не завершён: проблемы с 1 из 1 каталогов. Повторите поиск.',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await page.locator('#homeEngineOpen').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.endsWith('/library.mp4'));
        await page.evaluate(()=>fixtureSignal('can-play'));
      }finally{await app.close()}
    });
    await run('opt-in auto-source waits for an unambiguous successful catalogue lookup',async()=>{
      const app=await playerApp();
      const {page}=app;
      try{
        let variantCount=1;
        await page.route('https://catalog.example.test/**',route=>route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},json:{
          version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},
          sources:Array.from({length:variantCount},(_,index)=>({format:'mp4',label:'Variant '+index,url:'https://media.example.test/part'+index+'.mp4'}))
        }}));
        await page.evaluate(()=>{
          b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);
          b16Save(B34_PROVIDER_PREF,{auto:true});
          openPlaybackSourceSetup(fixtureEpisode);
        });
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.endsWith('/part0.mp4'));
        await page.evaluate(()=>{
          activePlayerElement().play=function(){this.paused=false;return Promise.resolve()};
          fixtureSignal('can-play');
        });
        assert.equal(await page.evaluate(()=>activePlayerElement().paused),false);
        variantCount=2;
        await page.evaluate(()=>{backFromPlayer();openPlaybackSourceSetup(fixtureEpisode)});
        await page.getByText('Variant 1',{exact:true}).waitFor();
        assert.equal(await page.locator('.b24-online-results button').count(),2);
        assert.equal(await page.evaluate(()=>activePlayerElement()),null);
      }finally{await app.close()}
    });
    await run('Beta 24 settings center is device-local and survives reopening',async()=>{
      const app=await openApp(),{page}=app;
      try{
        await page.evaluate(()=>openTechPanel());await page.locator('#b33SourceCenter').click();await page.locator('#b24ProviderCenter').click();
        await page.locator('#b24CenterInput').fill('https://catalog.example.test/sources');await page.locator('#b24CenterAdd').click();
        assert.equal(await page.locator('#b24CenterRows .b24-center-row').count(),1);
        assert.deepEqual(await page.evaluate(()=>b24Endpoints()),['https://catalog.example.test/sources']);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false)])),/catalog\.example\.test/);
        await page.locator('#modalBack').click();await page.locator('#b24ProviderCenter').click();
        assert.equal(await page.locator('#b24CenterRows .b24-center-row').count(),1);
        await page.getByRole('button',{name:'Удалить',exact:true}).click();
        assert.deepEqual(await page.evaluate(()=>b24Endpoints()),[]);
      }finally{await app.close()}
    });

    await run('declarative catalogue imports, plays an exact episode and refreshes signed URLs without persisting them',async()=>{
      const app=await playerApp({viewport:{width:960,height:540}}),{page}=app;
      const endpoint='https://catalog.example.test/static.json';
      let revision=1,requests=0;
      try{
        await page.route(endpoint,route=>{
          assert.equal(new URL(route.request().url()).search,'');
          requests++;
          return route.fulfill({json:{version:1,items:[1,2].map(episode=>({
            target:{media:'tv',tmdbId:8,season:1,episode},title:'Static series',
            sources:[{url:`https://media.example.test/episode-${episode}.mp4?sig=fixture-indexed-${revision}`,format:'mp4',label:'Version 1080p',quality:'1080p'}]
          }))}});
        });
        await page.evaluate(()=>b24OpenProviderCenter());
        await page.getByText('Перенос каталогов между устройствами',{exact:true}).click();
        const declaration={version:1,id:'static-home',name:'Static Home',adapter:'snapshot',endpoint};
        await page.locator('#b108ProviderFile').setInputFiles({name:'provider.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(declaration))});
        await page.waitForFunction(()=>document.querySelector('#b106ProviderText')?.value.includes('static-home'));
        assert.deepEqual(await page.evaluate(()=>b24Endpoints()),[]);
        await page.locator('#b106ImportProvider').click();
        const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#b108ExportProviders').click()]);
        const exported=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
        assert.equal(download.suggestedFilename(),'watchlist-provider-pack.json');
        assert.equal(exported.type,'watchlist-provider-pack');
        assert.equal(exported.providers.length,1);
        assert.equal(exported.providers[0].endpoint,endpoint);
        assert.equal(requests,0);
        await page.getByRole('button',{name:'Обновить и открыть каталог'}).click();
        await page.getByRole('button',{name:'Static series · S01E01'}).click();
        const version=page.locator('.b24-online-results button').filter({hasText:'Version 1080p'});
        await version.click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('episode-1.mp4?sig=fixture-indexed-1'));
        await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('playing');fixtureSignal('timeupdate',42);fixtureSignal('error')});
        revision=2;
        await page.locator('#playerRetry').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('episode-1.mp4?sig=fixture-indexed-2'));
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),42);
        assert.equal(requests,2);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false),{...localStorage}])),/fixture-indexed-/);
        await page.evaluate(()=>{backFromPlayer();b24OpenProviderCenter()});
        await page.getByRole('button',{name:'Отключить',exact:true}).focus();
        await page.keyboard.press('Enter');
        assert.deepEqual(await page.evaluate(()=>b24Endpoints()),[]);
        assert.equal(await page.getByRole('button',{name:'Обновить и открыть каталог'}).isDisabled(),true);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }finally{await app.close()}
    });

    await run('declared seek preview decodes a bounded PNG and revokes its temporary URL on Back',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        let atlasRequests=0;
        await page.route('https://media.example.test/atlas.png',route=>{
          ++atlasRequests;assert.equal(route.request().headers().cookie,undefined);
          return route.fulfill({contentType:'image/png',body:fs.readFileSync(path.join(__dirname,'..','icon-180.png'))});
        });
        await page.evaluate(async()=>{
          window.revokedPreview=[];const revoke=URL.revokeObjectURL;
          URL.revokeObjectURL=url=>{revokedPreview.push(url);revoke.call(URL,url)};
          const target=fixtureTarget,ref={kind:'online-provider',targetKey:playbackProgressKey(target),
            url:'https://media.example.test/film.mp4',format:'mp4',provider:'Fixture',
            seekPreview:{url:'https://media.example.test/atlas.png',interval:10,width:90,height:90,columns:2,rows:2,count:4}};
          await startPlayer(target,ref);
          fixtureSignal('can-play');
        });
        await page.waitForFunction(()=>document.querySelector('media-video-layout')?.thumbnails?.length===4);
        const info=await page.evaluate(async()=>{
          const thumbnails=document.querySelector('media-video-layout').thumbnails;
          const image=new Image();image.src=thumbnails[2].url;await image.decode();
          return {url:thumbnails[2].url,size:image.naturalWidth,at:thumbnails[2].startTime,coords:thumbnails[2].coords};
        });
        assert.match(info.url,/^blob:/);
        assert.equal(atlasRequests,1);
        assert.deepEqual({size:info.size,at:info.at,coords:info.coords},{size:180,at:20,coords:{x:0,y:90}});
        await page.evaluate(()=>backFromPlayer());
        assert.ok(await page.evaluate(url=>revokedPreview.includes(url),info.url));
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false)])),/atlas\.png|blob:/);
      }finally{await app.close()}
    });

    // Beta 25: synthetic API only, no connection to real TorrServer.
    const b25FixtureHash='dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c';
    const b25FixtureRows=[{hash:b25FixtureHash,title:'Big Buck Bunny',connected_seeders:2,active_peers:5,file_stats:[{id:2,path:'Big Buck Bunny/Big Buck Bunny.mp4',length:276134947},{id:1,path:'Big Buck Bunny.en.srt'}]}];
    async function b25Mock(page,rows=b25FixtureRows){
      const calls=[];
      await page.route('http://127.0.0.1:8090/**',async route=>{
        const req=route.request(),u=new URL(req.url());
        const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type','access-control-allow-private-network':'true'};
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
        calls.push({path:u.pathname,method:req.method(),body:req.postData()});
        if(u.pathname==='/echo')return route.fulfill({headers,contentType:'text/plain',body:'MatriX.142.2'});
        if(u.pathname==='/gst/echo')return route.fulfill({headers,contentType:'application/json',body:JSON.stringify({gstreamer:{available:true,works:true,version:'1.28.3'}})});
        if(u.pathname==='/torrents'&&req.method()==='POST'&&req.postDataJSON().action==='list')return route.fulfill({headers,contentType:'application/json',body:JSON.stringify(rows)});
        return route.fulfill({status:404,headers,body:'Unexpected fixture request'});
      });
      return calls;
    }
    for(const viewport of [{width:960,height:540},{width:961,height:541},{width:1280,height:720},{width:1920,height:1080}]){
      await run(`TV connected sources reach the exact TorrServer result at ${viewport.width}×${viewport.height}`,async()=>{
        const app=await playerApp({viewport}),{page}=app;
        try{
          await b25Mock(page);
          await page.route('http://127.0.0.1:8090/stream/**',route=>route.fulfill({headers:{'access-control-allow-origin':'*'},contentType:'video/mp4',body:'fixture'}));
          await page.evaluate(()=>{
            document.documentElement.dataset.watchlistNativeTv='true';
            window.__watchlist27Installed=true;
            b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
          });
          const patch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
          assert.equal(await page.evaluate(patch),'installed');
          await page.evaluate(()=>openPlaybackSourceSetup({...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny'}));
          const combined=page.locator('.b18-source-tabs [data-mode=all]'),quick=page.locator('.b25-quick');
          await quick.waitFor();
          await page.waitForFunction(()=>document.activeElement?.dataset.mode==='all');
          assert.equal(await quick.isEnabled(),true);
          await page.keyboard.press('ArrowDown');
          assert.equal(await quick.evaluate(node=>document.activeElement===node),true);
          assert.equal(await quick.evaluate(node=>{const box=node.getBoundingClientRect(),surface=node.closest('#modal').getBoundingClientRect();return box.top>=surface.top&&box.bottom<=surface.bottom}),true);
          await page.keyboard.press('ArrowUp');
          assert.equal(await combined.evaluate(node=>document.activeElement===node),true);
          await page.keyboard.press('ArrowRight');
          assert.equal(await page.evaluate(()=>document.activeElement?.dataset.mode),'torrent');
          await page.keyboard.press('Enter');
          await page.keyboard.press('ArrowDown');
          assert.equal(await quick.evaluate(node=>document.activeElement===node),true);
          await page.keyboard.press('Enter');
          await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('/stream/'));
          await page.evaluate(()=>fixtureSignal('can-play'));
          assert.equal(await page.evaluate(()=>currentView),'player');
        }finally{await app.close()}
      });
    }

    await run('connected-provider discovery on detail reports independent availability with no autoplay',async()=>{
      const app=await playerApp({viewport:{width:961,height:541},autoSync:false}),{page}=app;
      try{
        const shared='https://media.example.test/edition.mp4';
        let release;
        const delayed=new Promise(resolve=>{release=resolve});
        await page.route('https://fast.example.test/lookup?**',route=>route.fulfill({json:{
          version:1,target:{media:'movie',tmdbId:157336},sources:[{url:shared,format:'mp4',label:'Домашняя копия'}]
        }}));
        await page.route('https://slow.example.test/lookup?**',async route=>{
          await delayed;
          await route.fulfill({contentType:'text/plain',body:'temporarily unavailable'}).catch(()=>{});
        });
        await page.evaluate(async url=>{
          document.documentElement.dataset.watchlistNativeTv='true';
          b106SaveLegacyEndpoints(['https://fast.example.test/lookup','https://slow.example.test/lookup']);
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:'movie|tmdb:movie:157336',url,format:'mp4'}]}));
          addDetailsCache.set(tmdbDetailsCacheKey('movie',157336),{id:157336,title:'Интерстеллар',media_type:'movie'});
          await openTmdbDetail('movie',157336);
        },shared);
        const info=page.locator('#detailProviderAvailability');
        await page.waitForFunction(()=>$('#detailProviderAvailability p')?.textContent.includes('Вариантов по каталогам: 1'));
        assert.match(await info.locator('p').innerText(),/Проверяю поставщиков/);
        release();
        await page.waitForFunction(()=>$('#detailProviderAvailability p')?.textContent.includes('частично'));
        const reports=info.locator('summary');
        await reports.focus();await page.keyboard.press('Enter');
        assert.match(await info.locator('li').filter({hasText:'fast.example.test'}).innerText(),/вариантов: 1/);
        assert.match(await info.locator('li').filter({hasText:'slow.example.test'}).innerText(),/недоступен/);
        assert.match(await info.locator('li').filter({hasText:'Домашний каталог'}).innerText(),/вариантов: 1/);
        assert.equal(await page.evaluate(()=>currentView),'detail');
        assert.equal(await page.locator('#modalBg').isVisible(),false);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false)])),/edition\.mp4|fast\.example/);
      }finally{await app.close()}
    });

    await run('opening the chooser reuses recent safe detail results and does not issue duplicate requests',async()=>{
      const app=await playerApp({autoSync:false}),{page}=app;
      try{
        let calls=0;
        await page.route('https://configured.example.test/lookup?**',route=>{
          calls++;
          return route.fulfill({json:{version:1,target:{media:'movie',tmdbId:157336},sources:[
            {url:'https://media.example.test/unique.mp4',format:'mp4',label:'Проверенный вариант',expiresAt:Date.now()+60000}
          ]}});
        });
        await page.evaluate(()=>b24OpenProviderCenter());
        await page.getByText('Перенос каталогов между устройствами',{exact:true}).click();
        const config={version:1,id:'verified-library',name:'Тестовый каталог',adapter:'lookup',endpoint:'https://configured.example.test/lookup'};
        await page.locator('#b108ProviderFile').setInputFiles({name:'lookup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(config))});
        await page.waitForFunction(()=>document.querySelector('#b106ProviderText')?.value.includes('verified-library'));
        assert.equal(calls,0);
        await page.locator('#b106ImportProvider').click();
        await page.evaluate(async()=>{
          closeModal();
          addDetailsCache.set(tmdbDetailsCacheKey('movie',157336),{id:157336,title:'Интерстеллар',media_type:'movie'});
          await openTmdbDetail('movie',157336);
        });
        await page.waitForFunction(()=>$('#detailProviderAvailability p')?.textContent==='Вариантов по каталогам: 1');
        await page.locator('#detailPlay').click();
        await page.locator('.b24-online-results button').waitFor();
        assert.equal(calls,1);
        assert.equal(await page.evaluate(()=>currentView),'detail');
      }finally{await app.close()}
    });

    await run('TV rail Right enters a visible poster instead of the random action',async()=>{
      const app=await playerApp({viewport:{width:961,height:541}}),{page}=app;
      try{
        await page.evaluate(()=>{
          document.documentElement.dataset.watchlistNativeTv='true';window.__watchlist27Installed=true;
          fixtureSeed(fixtureTarget,34);renderCarousels();
        });
        const patch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
        assert.equal(await page.evaluate(patch),'installed');
        await page.locator('#randomBtn').focus();
        await page.locator('.desktop-side [data-view="home"]').focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await page.evaluate(()=>document.activeElement?.id),'continueProgress0');
        assert.equal(await page.locator('#b23PreviewTitle').textContent(),'Fixture movie');
        assert.equal(await page.locator('#b23PreviewOpen').textContent(),'Продолжить');
        assert.equal(await page.locator('#b23PreviewActions').isVisible(),false);
        const card=page.locator('#continueProgress0').locator('..');
        assert.equal(await card.evaluate(node=>getComputedStyle(node).outlineStyle),'solid');
        assert.equal(await page.locator('#continueProgress0').evaluate(node=>getComputedStyle(node).outlineStyle),'none');
        const actions=card.locator('.continue-menu');
        await actions.focus();
        assert.equal(await actions.evaluate(node=>getComputedStyle(node).outlineStyle),'solid');
      }finally{await app.close()}
    });

    await run('a disconnected TV sees source guidance before the manual URL form',async()=>{
      const app=await playerApp({viewport:{width:961,height:541}}),{page}=app;
      try{
        await page.evaluate(()=>{
          document.documentElement.dataset.watchlistNativeTv='true';
          openPlaybackSourceSetup({...fixtureTarget,tmdbId:undefined,identityKey:'library:fixture'});
        });
        await page.locator('#b108SourceOverview').waitFor();
        assert.equal(await page.locator('#playbackUrl').isVisible(),false);
        assert.equal(await page.locator('#b45SourceCenter').isVisible(),true);
        await page.locator('.b18-source-tabs [data-mode=url]').click();
        await page.locator('#playbackUrl').waitFor();
        assert.equal(await page.locator('#b108SourceOverview').isVisible(),false);
      }finally{await app.close()}
    });

    await run('edits a declared provider in place without re-enabling it or storing it in cloud state',async()=>{
      const app=await openApp({autoSync:false}),{page}=app;
      const config={version:1,id:'family-library',name:'Семейный каталог',adapter:'snapshot',endpoint:'https://family.example.test/library.json'};
      try{
        await page.evaluate(config=>{
          b106SaveSettings({entries:[{config,enabled:false}],disabled:[]});
          b24OpenProviderCenter();
        },config);
        await page.getByRole('button',{name:'Изменить декларацию'}).click();
        await page.locator('#b106ProviderText').fill(JSON.stringify({...config,name:'Новая библиотека',endpoint:'https://family.example.test/catalogue.json'}));
        await page.locator('#b106ImportProvider').click();
        await page.getByText('Декларация обновлена.',{exact:true}).waitFor();
        assert.deepEqual(await page.evaluate(()=>b106ProviderSettings().entries.map(entry=>[entry.config.id,entry.config.name,entry.enabled])),[[config.id,'Новая библиотека',false]]);
        assert.deepEqual(await page.evaluate(()=>b24Endpoints()),[]);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false)])),/family\.example/);
      }finally{await app.close()}
    });

    await run('TV library reveals the full focused card rather than only its title',async()=>{
      const app=await openApp({viewport:{width:961,height:541},autoSync:false}),{page}=app;
      try{
        await page.evaluate(()=>{
          document.documentElement.dataset.watchlistNativeTv='true';window.__watchlist27Installed=true;
          state.addedItems=Array.from({length:12},(_,i)=>({type:'M',year:2026,title:'Фильм '+i,desc:'Длинное описание фильма. '.repeat(20)}));
          rebuild();showView('list');
        });
        const patch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
        assert.equal(await page.evaluate(patch),'installed');
        await page.locator('#list .row .detail-title').first().focus();
        const seen=new Set();
        for(let i=0;i<5;i++){
          await page.keyboard.press('ArrowDown');
          const result=await page.evaluate(()=>{
            const row=document.activeElement?.closest('#list .row'),rect=row?.getBoundingClientRect();
            const top=document.querySelector('.top').getBoundingClientRect().bottom;
            return {id:row?.dataset.id,y:scrollY,visible:rect&&rect.top>=top&&rect.bottom<=innerHeight};
          });
          assert.ok(result.id);
          assert.equal(seen.has(result.id),false);
          assert.equal(result.visible,true);
          seen.add(result.id);
        }
        assert.ok(await page.evaluate(()=>scrollY>0));
      }finally{await app.close()}
    });

    await run('TV live search ranks partial Russian matches and skips stale input',async()=>{
      const app=await openApp({viewport:{width:961,height:541},autoSync:false}),{page}=app;
      try{
        const calls=[];
        let releaseOlder;
        const older=new Promise(resolve=>{releaseOlder=resolve});
        await page.route('https://api.themoviedb.org/3/search/multi?**',async route=>{
          const query=new URL(route.request().url()).searchParams.get('query');calls.push(query);
          if(query==='Инте')await older;
          await route.fulfill({json:{results:query==='Инте'?[
            {id:123,media_type:'movie',title:'Устаревший ответ'}
          ]:[
            {id:456,media_type:'tv',name:'Космическое путешествие'},
            {id:157336,media_type:'movie',title:'Интерстеллар',original_title:'Interstellar',release_date:'2014-11-05'}
          ]}}).catch(()=>{});
        });
        await page.evaluate(()=>{
          localStorage.setItem(TOKEN_KEY,'fixture-local-tmdb');
          document.documentElement.dataset.watchlistNativeTv='true';
          showView('search',{restore:true});
        });
        const input=page.locator('#search');
        await input.fill('И');
        await page.waitForTimeout(500);
        assert.equal(calls.length,0);
        await input.fill('Инте');
        await page.waitForFunction(()=>document.querySelector('#searchCount').textContent.includes('Поиск'));
        await page.waitForTimeout(500);
        assert.deepEqual(calls,['Инте']);
        await input.fill('Интер');
        await page.locator('#searchResults [data-id="157336"]').waitFor();
        releaseOlder();
        assert.equal(await page.locator('#searchResults .tmdb-result').first().getAttribute('data-id'),'157336');
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.evaluate(()=>document.activeElement?.closest('.tmdb-result')?.dataset.id),'157336');
        assert.equal(await page.getByText('Устаревший ответ').count(),0);
      }finally{await app.close()}
    });

    await run('built-in TV keyboard previews partial results and opens a suggestion with D-pad',async()=>{
      const app=await openApp({viewport:{width:961,height:541},autoSync:false}),{page}=app;
      try{
        const calls=[];
        await page.route('https://api.themoviedb.org/3/search/multi?**',async route=>{
          calls.push(new URL(route.request().url()).searchParams.get('query'));
          await route.fulfill({json:{results:[{id:157336,media_type:'movie',title:'Интерстеллар',original_title:'Interstellar',release_date:'2014-11-05'}]}});
        });
        await page.evaluate(()=>{
          localStorage.setItem(TOKEN_KEY,'fixture-local-tmdb');
          localStorage.setItem(RC7_KEYBOARD_KEY,'builtin');
          addDetailsCache.set(tmdbDetailsCacheKey('movie',157336),{id:157336,title:'Интерстеллар',media_type:'movie'});
          showView('search',{restore:true});rc5InstallKeyboardButtons();$('#search').focus();
        });
        await page.keyboard.press('Enter');
        const keyboard=page.locator('.rc5-keyboard');
        for(const letter of ['и','н','т','е','р']){
          await keyboard.getByRole('button',{name:letter,exact:true}).focus();
          await page.keyboard.press('Enter');
        }
        const suggestion=keyboard.locator('.rc5-search-suggestions button').first();
        await suggestion.waitFor();
        assert.match(await suggestion.innerText(),/Интерстеллар.*Interstellar.*2014/);
        await keyboard.getByRole('button',{name:'Готово',exact:true}).focus();
        await page.keyboard.press('ArrowDown');
        assert.equal(await suggestion.evaluate(node=>document.activeElement===node),true);
        await page.keyboard.press('Enter');
        await page.locator('#detailTitle').waitFor();
        assert.equal(await page.locator('#detailTitle').innerText(),'Интерстеллар');
        await page.keyboard.press('Escape');
        await page.locator('#view-search.active').waitFor();
        assert.equal(await page.locator('#search').inputValue(),'интер');
        assert.deepEqual(calls,['интер']);
      }finally{await app.close()}
    });

    await run('TorrServer multi-file picker restores exact opener and rechecks file identity before playing',async()=>{
      const app=await playerApp({viewport:{width:960,height:540}}),{page}=app;
      try{
        const rows=[{hash:b25FixtureHash,title:'Synthetic episodes',file_stats:[
          {id:1,path:'Show/S01E02.mp4',length:1300000},{id:2,path:'Show/S01E01.mp4',length:1400000}
        ]}];
        const calls=await b25Mock(page,rows);
        await page.route('http://127.0.0.1:8090/stream/**',route=>{
          const request=new URL(route.request().url());
          assert.equal(request.searchParams.get('index'),'2');
          assert.ok(request.searchParams.has('preload'));
          return route.fulfill({headers:{'access-control-allow-origin':'*'},contentType:'text/plain',body:'ok'});
        });
        await page.evaluate(()=>{
          document.documentElement.dataset.watchlistNativeTv='true';
          b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
          openPlaybackSourceSetup(fixtureEpisode,{initialMode:'torrent',permitAuto:false});
        });
        await page.getByText('Дополнительные параметры и локальные раздачи',{exact:true}).click();
        const opener=page.locator('.b25-rows button').filter({hasText:'Synthetic episodes'});
        await opener.focus();await page.keyboard.press('Enter');
        await page.locator('#b104TorrentFiles button').first().waitFor();
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>document.activeElement.matches('.b25-rows button')&&document.activeElement.textContent.includes('Synthetic episodes'));
        assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
        await page.keyboard.press('Enter');
        const file=page.locator('#b104TorrentFiles button').filter({hasText:'S01E01.mp4'});
        assert.match(await file.innerText(),/Совпадает номер серии/);
        await file.focus();
        page.once('dialog',dialog=>dialog.accept());
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('index=2'));
        assert.ok(calls.filter(call=>call.path==='/torrents').length>=2);
        await page.evaluate(()=>fixtureSignal('can-play'));
      }finally{await app.close()}
    });

    // Beta65: guest-safe open films, access actions and exact source filters.
    await run('Beta 65 signed-out search gives visible direct actions and preserves the query',async()=>{
      const app=await openApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.evaluate(async()=>{localStorage.removeItem(TOKEN_KEY);showView('search',{explicit:true});globalSearchQuery='big buck bunny';$('#search').value=globalSearchQuery;await runGlobalSearch()});
        await page.locator('#b65SearchLogin').waitFor();await page.locator('#b65SearchToken').waitFor();
        assert.match(await page.locator('#b65SearchNotice').innerText(),/войдите в аккаунт/i);
        assert.equal(await page.evaluate(()=>document.querySelector('#b65SearchHelp').compareDocumentPosition(document.querySelector('#b16GlobalHistory'))&Node.DOCUMENT_POSITION_FOLLOWING),4);
        await page.locator('#b65SearchLogin').click();assert.equal(await page.locator('#cloudEmail').inputValue(),'');assert.equal(await page.locator('#cloudPassword').inputValue(),'');
        await page.evaluate(()=>closeModal());assert.equal(await page.locator('#search').inputValue(),'big buck bunny');
        await page.locator('#b65SearchToken').click();await page.locator('#tokenInput').fill('fixture-token');await page.locator('#tokenSave').click();
        assert.equal(await page.evaluate(()=>currentView),'search');assert.equal(await page.locator('#search').inputValue(),'big buck bunny');assert.equal(await page.evaluate(()=>localStorage.getItem(TOKEN_KEY)),'fixture-token');
      }finally{await app.close()}
    });
    await run('Beta 65 guest opens a truthful local film card without fetching TMDB or writing to library',async()=>{
      const app=await openApp({viewport:{width:1920,height:1080}}),{page}=app;
      try{
        let metadata=0;await page.route('https://api.themoviedb.org/**',async route=>{metadata++;await route.abort()});
        await page.evaluate(async()=>{localStorage.removeItem(TOKEN_KEY);showView('search',{explicit:true});globalSearchQuery='big buck bunny';$('#search').value=globalSearchQuery;await runGlobalSearch();window.b65Before=JSON.stringify(state.addedItems)});
        await page.locator('#b65SearchOpenMatch').click();await page.locator('#detailTitle').waitFor();
        assert.equal(await page.locator('#detailTitle').innerText(),'Big Buck Bunny');assert.match(await page.locator('#detailPageStatus').innerText(),/встроенная карточка/);assert.equal(await page.locator('#detailAdd').isDisabled(),true);
        assert.equal(await page.evaluate(()=>addDetailsCache.has(tmdbDetailsCacheKey('movie',10378))),false);assert.equal(await page.evaluate(()=>JSON.stringify(state.addedItems)),await page.evaluate(()=>b65Before));assert.equal(metadata,0);
        await page.locator('#detailBack').click();await page.waitForFunction(()=>currentView==='search');assert.equal(await page.locator('#search').inputValue(),'big buck bunny');
      }finally{await app.close()}
    });
    await run('Beta 65 public film list works with no account and explicit online selection never autoplays',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.evaluate(()=>{localStorage.removeItem(TOKEN_KEY);b16Save(B34_PROVIDER_PREF,{auto:true});showView('search',{explicit:true})});
        await page.locator('#b65OpenFilmPicker').click();assert.equal(await page.locator('[data-b65-film]').count(),18);
        assert.equal(await page.locator('[data-b65-film="9761"]').count(),1);
        assert.equal(await page.locator('[data-b65-film="253774"]').count(),1);
        assert.equal(await page.locator('[data-b65-film="406956"]').count(),1);
        await page.locator('#b106FreeRights').selectOption('domain');
        assert.equal(await page.locator('[data-b65-film]').count(),3);
        await page.locator('#b106FreeQuery').fill('Voyage 1902');
        assert.equal(await page.locator('[data-b65-film]').count(),1);
        assert.equal(await page.locator('[data-b65-film]').getAttribute('data-b65-film'),'775');
        await page.locator('#b106FreeQuery').clear();
        await page.locator('#b106FreeRights').selectOption('open');
        await page.locator('[data-b65-film="45745"]').click();
        await page.locator('#b65DetailOnline').click();await page.locator('#b24OnlinePane:visible').waitFor();
        await page.waitForFunction(()=>document.querySelector('.b24-online-results')?.textContent.includes('Sintel'));
        assert.equal(await page.evaluate(()=>currentView),'detail');assert.equal(await page.locator('.b18-source-tabs [data-mode="online"]').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#b25TorrentPane').isVisible(),false);
      }finally{await app.close()}
    });
    await run('Beta 65 guest film card opens exact TorrServer file and keeps the existing resume contract',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        const calls=await b25Mock(page);
        await page.evaluate(()=>{localStorage.removeItem(TOKEN_KEY);b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});fixtureSeed({...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny'},34);showView('search',{explicit:true})});
        await page.locator('#b65OpenFilmPicker').click();await page.locator('[data-b65-film="10378"]').click();await page.locator('#b65DetailTorrent').click();
        await page.locator('.b25-quick').waitFor();assert.equal(await page.locator('#b24OnlinePane').isVisible(),false);
        assert.match(await page.locator('.b65-torrent-count').innerText(),/сервере: 1/);
        await page.locator('.b25-quick').click();await page.locator('#playerResume').click();await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('/stream/'));await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
        const source=new URL(await page.evaluate(()=>activePlayerElement().fixtureSource.src));assert.equal(source.searchParams.get('link'),b25FixtureHash);assert.equal(source.searchParams.get('index'),'2');assert.ok(calls.filter(c=>c.path==='/torrents').every(c=>JSON.parse(c.body).action==='list'));
      }finally{await app.close()}
    });
    await run('Beta 65 torrent filters retain unknown audio, show exact counts and reset safely',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await b25Mock(page);await page.evaluate(()=>{b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});openPlaybackSourceSetup({...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny'},{initialMode:'torrent',permitAuto:false})});
        await page.locator('.b25-quick').waitFor();await page.getByText('Качество, озвучка, размер и сортировка',{exact:true}).click();
        await page.locator('.b65-torrent-size').selectOption('1');await page.locator('.b65-torrent-ready').check();
        assert.match(await page.locator('.b65-torrent-count').innerText(),/1 из 1/);
        await page.locator('.b25-quality').selectOption('2160');assert.match(await page.locator('.b65-torrent-count').innerText(),/0 из 1/);assert.equal(await page.locator('.b25-quick').isVisible(),false);
        await page.getByText('Сбросить фильтры раздач',{exact:true}).click();assert.equal(await page.locator('.b25-quality').inputValue(),'any');assert.equal(await page.locator('.b65-torrent-ready').isChecked(),false);await page.locator('.b25-quick').waitFor();
      }finally{await app.close()}
    });
    await run('TV returns to the chosen pending release after local fallback across results pages',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720},autoSync:false}),{page}=app;
      try{
        const hash='b'.repeat(40);
        const calls=await b25Mock(page,[{hash,file_stats:[{id:1,path:'Full movie.mp4',length:1048576}]}]);
        page.on('dialog',dialog=>dialog.accept());
        await page.evaluate(hash=>{
          document.documentElement.dataset.watchlistNativeTv='true';
          window.watchlistEmbeddedTorrRequest=async path=>path==='/echo'?'MatriX.152':JSON.stringify([{hash,file_stats:[]}]);
          b25SaveProfiles({mode:'auto',local:'http://127.0.0.1:8090'});
          const entries=Array.from({length:48},(_,i)=>({target:fixtureTarget,title:'Variant '+i,rights:'Public Domain',
            hash:i===47?hash:(i+1).toString(16).padStart(40,'0'),seeds:50-i,metadataPending:true}));
          b25CatalogMemory={owner:b25Owner(),rows:B25Catalog.parse({version:1,entries}).map(row=>({...row,manualMatch:true}))};
          openPlaybackSourceSetup(fixtureTarget,{initialMode:'torrent',permitAuto:false});
        },hash);
        await page.getByRole('button',{name:/Ещё варианты/}).click();
        const card=page.locator('[data-release-hash="'+hash+'"]');
        const retry=card.getByRole('button',{name:'Повторить на локальном TorrServer'});
        await retry.focus();await page.keyboard.press('Enter');
        await card.getByRole('button',{name:'Смотреть · Full movie.mp4'}).waitFor({timeout:4500});
        assert.equal(await page.evaluate(()=>document.activeElement.closest('[data-release-hash]')?.dataset.releaseHash),hash);
        assert.equal(await page.evaluate(()=>b25Profiles().mode),'auto');
        assert.ok(!calls.some(r=>r.body?.includes('"add"')));
      }finally{await app.close()}
    });
    await run('Beta 80 automatic saved torrent catalogue uses exact IDs, no add or playback',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        const calls=await b25Mock(page);let queries=0;
        await page.route('https://catalog.example.org/catalog.json',route=>{queries++;assert.equal(route.request().method(),'GET');return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({version:1,entries:[{target:{kind:'movie',mediaType:'movie',tmdbId:7},hash:'a'.repeat(40),fileId:2,fileName:'Owned film.mp4',rights:'Fixture authorised media',title:'Owned movie',length:1024}]})})});
        await page.evaluate(()=>{b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});b16Save(B80_TORRENT_CATALOG_KEY,'https://catalog.example.org/catalog.json');openPlaybackSourceSetup(fixtureTarget,{initialMode:'torrent',permitAuto:false})});
        await page.getByText('Owned movie',{exact:true}).waitFor();assert.equal(queries,1);assert.equal(await page.evaluate(()=>currentView),'home');assert.ok(calls.filter(c=>c.path==='/torrents').every(c=>JSON.parse(c.body).action==='list'));
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false)])),/catalog\.example\.org/);
        await page.evaluate(()=>closeModal());await page.evaluate(()=>openPlaybackSourceSetup(fixtureEpisode,{initialMode:'torrent',permitAuto:false}));await page.waitForFunction(()=>b25CatalogEntries().length===1);assert.equal(await page.getByText('Owned movie',{exact:true}).count(),0);
      }finally{await app.close()}
    });
    await run('TV lists exact TorrServer and online concurrently but explicit online remains isolated',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await b25Mock(page);await page.evaluate(()=>{document.documentElement.dataset.watchlistNativeTv='true';b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});window.b80Target={...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny'};openPlaybackSourceSetup(b80Target,{permitAuto:false})});
        await page.locator('.b25-quick').waitFor();assert.equal(await page.locator('.b18-source-tabs [data-mode="all"]').getAttribute('aria-pressed'),'true');assert.equal(await page.locator('#b24OnlinePane').isVisible(),true);
        await page.evaluate(()=>closeModal());await page.evaluate(()=>openPlaybackSourceSetup(b80Target,{initialMode:'online',permitAuto:false}));await page.locator('#b24OnlinePane:visible').waitFor();assert.equal(await page.locator('#b25TorrentPane').isVisible(),false);
      }finally{await app.close()}
    });
    await run('Beta 100 extra licensed films integrate with existing source engine and guest picker',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        const info=await page.evaluate(()=>[593048,358332].map(id=>({local:b65OpenFilmDetails('movie',id),rows:B24Online.openFilms({kind:'movie',mediaType:'movie',tmdbId:id})})));
        assert.equal(info[0].rows.length,1);assert.match(info[0].local.overview,/CC BY 4.0/);assert.match(info[1].local.overview,/CC BY-SA 3.0/);assert.equal(info[1].rows[0].format,'webm');
        assert.equal(await page.evaluate(()=>B24Online.openFilms({kind:'episode',mediaType:'tv',tmdbId:593048,seasonNumber:1,episodeNumber:1}).length),0);
      }finally{await app.close()}
    });
    await run('Beta 100 partial catalogue results preserve playable variants and block automatic confidence',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        const result=await page.evaluate(async()=>{
          const t={kind:'movie',mediaType:'movie',tmdbId:7};const f=async()=>new Response(JSON.stringify({version:1,target:{media:'movie',tmdbId:7},sources:[{url:'https://media.example.org/owned.mp4',format:'mp4',label:'Owned film'}],partial:true}),{headers:{'Content-Type':'application/json'}});
          return B24Online.lookupAll(['https://catalog.example.org/sources'],t,f);
        });
        assert.equal(result.failed,1);assert.equal(result.rows.length,1);assert.equal(result.total,1);
      }finally{await app.close()}
    });
    await run('Beta 25 settings button Back and device-local connection',async()=>{
      const app=await openApp(),{page}=app;
      try{
        const calls=await b25Mock(page);
        await page.evaluate(()=>openTechPanel());await page.locator('#b33SourceCenter').click();await page.locator('#b25TorrSettings').click();
        assert.equal(calls.length,0);
        await page.locator('#b25Connect').click();await page.getByText('Подключён: MatriX.142.2.',{exact:false}).waitFor();
        assert.equal(await page.evaluate(()=>b25Profiles().local),'http://127.0.0.1:8090');
        assert.equal(calls.filter(c=>c.path==='/torrents').length,1);
        await page.locator('#modalBack').click();await page.locator('#b25TorrSettings').waitFor();
        await page.locator('#b25TorrSettings').click();assert.equal(await page.locator('#b25Address').inputValue(),'http://127.0.0.1:8090');
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false)])),/127\.0\.0\.1:8090/);
      }finally{await app.close()}
    });
    for(const viewport of [{width:1280,height:720},{width:390,height:844},{width:1920,height:1080}]){
      await run(`Beta 25 exact torrent MP4 resume, privacy and layout ${viewport.width}`,async()=>{
        const app=await playerApp({viewport}),{page}=app;
        try{
          const calls=await b25Mock(page);
          await page.evaluate(()=>{
            b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
            window.b25Target={...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny',year:2008};
            fixtureSeed(b25Target,34);openPlaybackSourceSetup(b25Target);
          });
          await page.locator('#b25TorrentPane:visible').waitFor();await page.locator('.b25-quick').waitFor();
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
          await page.locator('.b25-quick').click();await page.locator('#playerResume').click();
          await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('/stream/'));
          await page.evaluate(()=>fixtureSignal('can-play'));
          assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
          const src=await page.evaluate(()=>activePlayerElement().fixtureSource);const u=new URL(src.src);
          assert.equal(src.type,'video/mp4');assert.equal(u.origin,'http://127.0.0.1:8090');assert.equal(u.searchParams.get('link'),b25FixtureHash);assert.equal(u.searchParams.get('index'),'2');
          assert.match(await page.locator('#playerSubtitle').innerText(),/TorrServer/);
          assert.ok(calls.filter(c=>c.path==='/torrents').length>=1);
          assert.ok(calls.filter(c=>c.path==='/torrents').every(c=>JSON.parse(c.body).action==='list'));
          assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([activePlaybackSourceRef,cloudPayload(),makeFullBackup(false),Object.values(localStorage),Object.values(sessionStorage)])),/dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c/);
          assert.equal(await page.evaluate(async()=>{try{await resolvePlaybackSource(activePlaybackSourceRef,fixtureEpisode);return false}catch(e){return e instanceof PlaybackSourceUnavailable}}),true);
        }finally{await app.close()}
      });
    }
    await run('Beta 25 online-only mode never contacts TorrServer during source selection',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        const calls=await b25Mock(page);
        await page.evaluate(()=>{b25SaveProfiles({mode:'online',local:'http://127.0.0.1:8090'});openPlaybackSourceSetup(fixtureTarget)});
        await selectSourceTab(page,'torrent');await page.waitForFunction(()=>document.querySelector('.b25-status')?.textContent.includes('В режиме «Только онлайн»'));
        await page.locator('.b25-refresh').click();assert.equal(calls.length,0);
        await chooseUrl(page,'https://media.example.test/online.mp4');await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/mp4');
        assert.equal(calls.length,0);
      }finally{await app.close()}
    });

    await run('Beta 25.1 torrent waits for real buffer, shows primary action and stops polling on ready',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        const calls=await b25Mock(page);
        Object.assign(b25FixtureRows[0],{preloaded_bytes:20,preload_size:100,loaded_size:20,download_speed:1048576});
        await page.evaluate(()=>{
          b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
          window.b251Target={...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny',year:2008};
          fixtureSeed(b251Target,34);openPlaybackSourceSetup(b251Target);
        });
        await page.locator('.b25-quick').waitFor();
        assert.equal(await page.locator('.b251-advanced').evaluate(e=>e.open),false);
        assert.equal(await page.locator('.b25-quick').evaluate(e=>e.compareDocumentPosition(document.querySelector('.b25-matches'))&Node.DOCUMENT_POSITION_FOLLOWING),4);
        await page.locator('.b25-quick').click();await page.locator('#playerResume').click();
        await page.getByText('20% · начальный буфер',{exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>playerBackend.loadTimer),0);
        await page.evaluate(()=>fixtureSignal('can-play'));
        await page.locator('.b251-cinema').waitFor({state:'detached'});
        assert.equal(await page.evaluate(()=>b251Loading),null);
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
        const count=calls.length;await page.waitForTimeout(2800);assert.equal(calls.length,count);
      }finally{for(const k of ['preloaded_bytes','preload_size','loaded_size','download_speed'])delete b25FixtureRows[0][k];await app.close()}
    });

    await run('Beta 25.2 explicit fresh play preloads selected file before Vidstack attach',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await b25Mock(page);const requests=[];
        await page.route('http://127.0.0.1:8090/stream/**',async route=>{
          const u=new URL(route.request().url());requests.push(u.href);
          assert.equal(u.searchParams.get('link'),b25FixtureHash);assert.equal(u.searchParams.get('index'),'2');assert.ok(u.searchParams.has('preload'));
          return route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},contentType:'text/plain',body:'ok'});
        });
        await page.evaluate(()=>{b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});b16Save(B252_PLAYER_KEY,'vidstack');window.b252Target={...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny',year:2008};openPlaybackSourceSetup(b252Target)});
        await page.locator('.b25-quick').waitFor();await page.locator('.b25-quick').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('/stream/'));
        assert.equal(requests.length,1);await page.evaluate(()=>fixtureSignal('can-play'));await page.locator('.b251-cinema').waitFor({state:'detached'});
      }finally{await app.close()}
    });
    await run('Beta 25.2 HTML5 direct remote video uses real media and preserves local settings privacy',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await b25Mock(page);let preloadCount=0,streamCount=0;
        const bytes=Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAQhbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAA0x0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAIAAABAAAAAALEbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAUABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAACb21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAi9zdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UQmwEQAAAMABAAAAwBQPEiWWAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAPrAAAAAAAAAAYc3R0cwAAAAAAAAABAAAAFAAABAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAAKhjdHRzAAAAAAAAABMAAAABAAAIAAAAAAEAABQAAAAAAQAACAAAAAABAAAAAAAAAAEAAAQAAAAAAQAAFAAAAAABAAAIAAAAAAEAAAAAAAAAAQAABAAAAAABAAAUAAAAAAEAAAgAAAAAAQAAAAAAAAABAAAEAAAAAAEAABQAAAAAAQAACAAAAAABAAAAAAAAAAEAAAQAAAAAAQAAEAAAAAACAAAEAAAAABxzdHNjAAAAAAAAAAEAAAABAAAAFAAAAAEAAABkc3RzegAAAAAAAAAAAAAAFAAAAt0AAAAOAAAADAAAAAwAAAAMAAAAFAAAAA4AAAAMAAAADAAAABQAAAAOAAAADAAAAAwAAAAUAAAADgAAAAwAAAAMAAAAFAAAAA4AAAAMAAAAFHN0Y28AAAAAAAAAAQAABFEAAABhdWR0YQAAAFltZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAACxpbHN0AAAAJKl0b28AAAAcZGF0YQAAAAEAAAAATGF2ZjYxLjcuMTAzAAAACGZyZWUAAAPzbWRhdAAAAq4GBf//qtxF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0zIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgxMTMgbWU9aGV4IHN1Ym1lPTcgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0xNiBjaHJvbWFfbWU9MSB0cmVsbGlzPTEgOHg4ZGN0PTEgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0yIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MyBiX3B5cmFtaWQ9MiBiX2FkYXB0PTEgYl9iaWFzPTAgZGlyZWN0PTEgd2VpZ2h0Yj0xIG9wZW5fZ29wPTAgd2VpZ2h0cD0yIGtleWludD0yNTAga2V5aW50X21pbj0xMCBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAACdliIQAEf/+5+P8Cm18xHE6dhj699bXcqLo1x7YozakvH3bhD2xGf0AAAAKQZokbEEf/rUr7wAAAAhBnkJ4h38FvQAAAAgBnmF0Q38HfAAAAAgBnmNqQ38HfQAAABBBmmhJqEFomUwII//+tSvvAAAACkGehkURLDv/Bb0AAAAIAZ6ldEN/B30AAAAIAZ6nakN/B3wAAAAQQZqsSahBbJlMCCH//qpX3gAAAApBnspFFSw7/wW9AAAACAGe6XRDfwd8AAAACAGe62pDfwd8AAAAEEGa8EmoQWyZTAh///6pnTUAAAAKQZ8ORRUsO/8FvQAAAAgBny10Q38HfQAAAAgBny9qQ38HfAAAABBBmzNJqEFsmUwIb//+p4+IAAAACkGfUUUVLDf/B30AAAAIAZ9yakN/B3w=','base64');
        await page.route('http://127.0.0.1:8090/stream/**',async route=>{
          const u=new URL(route.request().url()),headers={'access-control-allow-origin':'*','accept-ranges':'bytes'};
          if(u.searchParams.has('preload')){preloadCount++;return route.fulfill({status:200,headers,contentType:'text/plain',body:'ok'})}
          streamCount++;assert.ok(u.searchParams.has('play'));
          const range=route.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/);
          if(range){const start=Number(range[1]),end=Math.min(range[2]?Number(range[2]):bytes.length-1,bytes.length-1);if(start>end)return route.fulfill({status:416,headers:{...headers,'content-range':`bytes */${bytes.length}`}});return route.fulfill({status:206,headers:{...headers,'content-range':`bytes ${start}-${end}/${bytes.length}`},contentType:'video/mp4',body:bytes.subarray(start,end+1)})}
          return route.fulfill({status:200,headers,contentType:'video/mp4',body:bytes});
        });
        await page.evaluate(()=>{b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});b16Save(B252_PLAYER_KEY,'html5');window.b252Target={...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:'10378',title:'Big Buck Bunny',year:2008};openPlaybackSourceSetup(b252Target)});
        await page.locator('.b25-quick').waitFor();await page.locator('.b25-quick').click();
        await page.waitForFunction(()=>nativeLocalFileSession?.video?.readyState>=2,{},{timeout:20000});
        await page.locator('.b251-cinema').waitFor({state:'detached'});
        assert.equal(await page.evaluate(()=>activePlayerElement().tagName),'VIDEO');assert.equal(preloadCount,1);assert.ok(streamCount>=1);
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([cloudPayload(),makeFullBackup(false)])),/dd8255ecdc7ca55fb0bbf81323d87062db1f6d1c|watchlist_b252_player_mode/);
        await page.evaluate(()=>backFromPlayer());assert.equal(await page.evaluate(()=>nativeLocalFileSession),null);
      }finally{await app.close()}
    });

    await run('TV Auto offers a known exact episode on the configured TV without resubmitting it',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720},autoSync:false}),{page}=app;
      try{
        const hash='d'.repeat(40),files=[{id:2,path:'Show.S01E01.mp4',length:1024},{id:3,path:'Show.S01E02.mkv',length:2400000}];
        const calls=await b25Mock(page,[{hash,file_stats:files}]);
        await page.evaluate(hash=>{
          document.documentElement.dataset.watchlistNativeTv='true';
          b160Index={aliases:{},labels:{},series:{}};
          window.offers=[];window.engineAdds=0;
          window.watchlistNativeOffer=value=>{offers.push(value);return true};
          window.watchlistEmbeddedTorrRequest=async(path,body)=>{
            if(body?.action==='add')engineAdds++;
            return path==='/echo'?'MatriX.152':'[]';
          };
          b25SaveProfiles({mode:'auto',local:'http://127.0.0.1:8090'});
          const target={...fixtureEpisode,episodeNumber:2};
          const entries=[{target,hash,metadataPending:true,rights:'Authorized'}];
          b25CatalogMemory={owner:b25Owner(),rows:B25Catalog.parse({version:1,entries}).map(row=>({...row,manualMatch:true}))};
          openPlaybackSourceSetup(target,{initialMode:'torrent',permitAuto:false});
        },hash);
        const local=page.getByRole('button',{name:'Смотреть с ТВ · Show.S01E02.mkv'});
        await local.waitFor({timeout:4500});
        assert.equal(await page.locator('.b163-local-play').count(),1);
        assert.equal(await page.evaluate(()=>B25Torr.embedded(b25Server())),true);
        const shortcut=page.locator('.b160-play');
        await shortcut.waitFor({timeout:3500});
        assert.equal(await shortcut.textContent(),'Смотреть сейчас · На ТВ · Show.S01E02.mkv');
        await shortcut.focus();await page.keyboard.press('Enter');
        await page.waitForFunction(()=>offers.length===1,null,{timeout:5000});
        assert.deepEqual(await page.evaluate(()=>[engineAdds,b25Profiles().mode,offers[0].positionMs,offers[0].url]),
          [0,'auto',0,'http://127.0.0.1:8090/stream/Show.S01E02.mkv?link='+hash+'&index=3&play']);
        assert.ok(calls.filter(c=>c.path==='/torrents').length>=2);
        assert.ok(calls.every(c=>c.path==='/echo'||c.path==='/torrents'&&JSON.parse(c.body).action==='list'));
      }finally{await app.close()}
    });

    await run('TV local MKV uses Media3 without waiting for server preload or GStreamer',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720},autoSync:false}),{page}=app;
      try{
        const hash='f'.repeat(40);
        const calls=await b25Mock(page,[{hash,file_stats:[{id:4,path:'Series.S01E02.mkv',length:5234000}]}]);
        await page.evaluate(hash=>{
          window.tvOffers=[];
          window.watchlistNativeOffer=payload=>{tvOffers.push(payload);return true};
          b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
          const target={...fixtureEpisode,episodeNumber:2};
          const entries=[{target,hash,metadataPending:true,rights:'Authorized'}];
          b25CatalogMemory={owner:b25Owner(),rows:B25Catalog.parse({version:1,entries}).map(row=>({...row,manualMatch:true}))};
          openPlaybackSourceSetup(target,{initialMode:'torrent',permitAuto:false});
        },hash);
        const play=page.getByRole('button',{name:'Смотреть · Series.S01E02.mkv'});
        await play.focus();await page.keyboard.press('Enter');
        await page.waitForFunction(()=>tvOffers.length===1,null,{timeout:5000});
        const result=await page.evaluate(()=>{
          const rows=B25Torr.normalize([{hash:'e'.repeat(40),file_stats:[{id:1,path:'X.mkv'}]}]);
          const remote=B25Torr.source('https://media.example.org',rows,rows[0].hash,1,{gst:true});
          return [tvOffers[0].url,tvOffers[0].format,remote.format,B25Torr.nativeLoopback('http://127.0.0.1:9000')];
        });
        assert.deepEqual(result,['http://127.0.0.1:8090/stream/Series.S01E02.mkv?link='+hash+'&index=4&play','auto','hls',false]);
        assert.ok(calls.every(x=>x.path==='/echo'||x.path==='/torrents'));
      }finally{await app.close()}
    });

    await run('Continue on TV rechecks the exact last torrent after reload with no add, search or preload',async()=>{
      // Let the isolated app retain its progress instead of reseeding fixture state on reload.
      const app=await playerApp({viewport:{width:1280,height:720},stateRaw:null,autoSync:false}),{page}=app;
      try{
        const hash='a9'.repeat(20),rows=[{hash,file_stats:[{id:1,path:'Pack.S01E01.mkv',length:1100000},
          {id:3,path:'Pack.S01E02.mkv',length:2100000}]}];
        const calls=await b25Mock(page,rows);
        const episodes=[1,2].map(episode_number=>({episode_number,name:'Episode '+episode_number}));
        await page.route('https://api.themoviedb.org/3/tv/8**',route=>route.fulfill({json:
          new URL(route.request().url()).pathname.endsWith('/season/1')?{episodes}:
            {id:8,name:'Fixture series',seasons:[{season_number:1,episode_count:2}]}}));
        const target=await page.evaluate(async raw=>{
          const t={...fixtureEpisode,episodeNumber:2},r=B25Torr.normalize(raw);
          window.watchlistNativeOffer=(payload,cb)=>{window.finishTV=cb;return true};
          b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
          await startPlayer(t,b25Ref(t,b25Server(),r,r[0],r[0].files[1],true));
          await finishTV({ready:true,positionMs:83100,durationMs:180000});
          await b39WriteChain;
          return t;
        },rows);
        const memory=await page.evaluate(()=>[b16Load(B39_MEMORY_KEY,[]),cloudPayload(),makeFullBackup(false)]);
        assert.equal(memory[0].length,1);
        assert.doesNotMatch(JSON.stringify(memory),/a9a9a9a9a9|Pack\.S01|127\.0\.0\.1:8090|magnet:|b39_source_memory/);
        await page.reload();await page.waitForFunction(()=>appRouteReady);
        await page.evaluate(()=>{
          window.offers=[];
          window.watchlistNativeOffer=(payload,cb)=>{offers.push(payload);window.closeTV=cb;return true};
        });
        const tile=page.locator('.continue-card .continue-open').first();
        await tile.focus();await page.keyboard.press('Enter');
        await page.locator('#b163Resume').waitFor({timeout:4500});
        assert.equal(await page.evaluate(()=>document.activeElement.id),'b163Resume');
        assert.equal(calls.length,0);
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>offers.length===1,null,{timeout:5000});
        assert.deepEqual(await page.evaluate(()=>[offers[0].positionMs,offers[0].target.episodeNumber,offers[0].url]),
          [83100,2,'http://127.0.0.1:8090/stream/Pack.S01E02.mkv?link='+hash+'&index=3&play']);
        assert.equal(calls.length,1);assert.equal(JSON.parse(calls[0].body).action,'list');
        await page.evaluate(async()=>{await closeTV({ready:true,positionMs:90000,durationMs:180000});await b39WriteChain});
        rows[0].file_stats[1].length++;
        await tile.click();await page.locator('#b163Resume').click();
        await page.getByText(/Файл недоступен или изменился/).waitFor({timeout:3500});
        assert.equal(await page.evaluate(()=>offers.length),1);
        await page.locator('#b163Forget').click();await page.locator('#playbackSetupTarget').waitFor();
        assert.equal(await page.evaluate(async()=>{await b39WriteChain;return b16Load(B39_MEMORY_KEY,[]).length}),0);
        assert.equal(await page.evaluate(t=>resumablePlaybackProgress(t).currentTime,target),90);
      }finally{await app.close()}
    });

    await run('TV HTTPS continuation verifies the exact episode on cold start and keeps the address out of storage',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720},stateRaw:null,autoSync:false}),{page}=app;
      try{
        const episodes=[1,2].map(episode_number=>({episode_number,name:'Episode '+episode_number}));
        await page.route('https://api.themoviedb.org/3/tv/8**',route=>route.fulfill({json:
          new URL(route.request().url()).pathname.endsWith('/season/1')?{episodes}:
            {id:8,name:'Fixture series',seasons:[{season_number:1,episode_count:2}]}}));
        const url='https://dn800000.us.archive.org/1/items/Example/Approved.mp4';
        const setup=address=>{
          window.mirrorOffers=[];window.checkedProviders=[];window.mirrorFile=address;
          window.watchlistNativeOffer=(payload,cb)=>{mirrorOffers.push(payload);window.mirrorFinish=cb;return true};
          for(const id of ['classic-direct','unrelated-direct']){
            b150DirectProviders.push({id,adapter:'direct',endpoint:'direct:'+id,name:'Classic TV',episodes:true,
              async lookup(target){
                checkedProviders.push(id);
                if(window.mirrorOffline)throw Error('Temporary outage');
                return [{target,hash:'d1'.repeat(20),metadataPending:true,rights:'Public Domain',
                  title:'Episode',verifiedFiles:['Approved.mp4'],archiveMirror:mirrorFile}];
              }});
          }
        };
        const finish=ms=>page.evaluate(async positionMs=>{
          await mirrorFinish({ready:true,positionMs,durationMs:180000});await b39WriteChain;
        },ms);
        await page.evaluate(setup,url);
        await page.evaluate(async()=>{
          const target={...fixtureEpisode,episodeNumber:2};
          const rows=await b141TorrentLookup('',[b150DirectProviders[0]],target,{fresh:true});
          if(!rows[0]?.archiveMirror)throw Error('Missing verified mirror');
          await startPlayer(target,b152MirrorRef(rows[0]));
        });
        await finish(83100);
        const memory=await page.evaluate(()=>[b16Load(B39_MEMORY_KEY,[]),cloudPayload(),makeFullBackup(false)]);
        assert.equal(memory[0].length,1);
        assert.doesNotMatch(JSON.stringify(memory),/dn800000|Approved\.mp4|classic-direct|d1d1d1d1d1|b39_source_memory/);
        const resume=async()=>{
          await page.locator('.continue-card .continue-open').first().focus();await page.keyboard.press('Enter');
          await page.locator('#b163Resume').waitFor({timeout:4500});
          assert.equal(await page.evaluate(()=>document.activeElement.id),'b163Resume');
          assert.match(await page.locator('#b163Status').textContent(),/Classic TV · HTTPS/);
          await page.keyboard.press('Enter');
        };
        await resume();
        await page.waitForFunction(()=>mirrorOffers.length===2,null,{timeout:4500});
        assert.deepEqual(await page.evaluate(()=>[mirrorOffers[1].positionMs,checkedProviders]),[83100,['classic-direct']]);
        await finish(90000);
        await page.reload();await page.waitForFunction(()=>appRouteReady);await page.evaluate(setup,url);
        await page.evaluate(()=>{window.mirrorOffline=true});
        await resume();
        await page.getByText(/Повторить поиск · 1:30/).waitFor({timeout:4500});
        assert.deepEqual(await page.evaluate(()=>[mirrorOffers.length,document.activeElement.id]),[0,'b163Resume']);
        await page.evaluate(()=>{window.mirrorOffline=false});
        await page.keyboard.press('Enter');
        await page.waitForFunction(()=>mirrorOffers.length===1,null,{timeout:4500});
        assert.deepEqual(await page.evaluate(()=>[mirrorOffers[0].positionMs,mirrorOffers[0].target.episodeNumber,
          mirrorOffers[0].url,checkedProviders]),[90000,2,url,['classic-direct','classic-direct']]);
        await finish(95000);
        await page.evaluate(()=>{b164Clear();window.mirrorFile=mirrorFile.replace('Approved','Changed')});
        await resume();
        await page.getByText(/Файл недоступен или изменился/).waitFor({timeout:4500});
        assert.deepEqual(await page.evaluate(()=>[mirrorOffers.length,checkedProviders.length]),[1,3]);
        await page.locator('#b163Forget').click();
        assert.equal(await page.evaluate(async()=>{await b39WriteChain;return b16Load(B39_MEMORY_KEY,[]).length}),0);
      }finally{await app.close()}
    });

    await run('native torrent failure offers another release for the same episode and carries the checkpoint once',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720},autoSync:false}),{page}=app;
      const packs=['a','b'].map((letter,i)=>({hash:letter.repeat(40),connected_seeders:10-i,
        file_stats:[{id:1,path:'Series.S01E02.mp4',length:1300000}]}));
      try{
        await b25Mock(page,packs);
        page.on('dialog',d=>d.accept());
        await page.route('http://127.0.0.1:8090/stream/**',r=>r.fulfill({headers:{'access-control-allow-origin':'*'},body:'ok'}));
        await page.evaluate(async raw=>{
          b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
          window.offers=[];
          window.watchlistNativeOffer=(value,reply)=>{window.offers.push(value);window.nativeReply=reply;return true};
          const target={...fixtureEpisode,episodeNumber:2},rows=B25Torr.normalize(raw);
          const entries=rows.map(row=>({target,hash:row.hash,fileId:1,fileName:row.files[0].name,length:1300000,rights:'Test fixture'}));
          b25CatalogMemory={owner:b25Owner(),rows:B25Catalog.parse({version:1,entries})};
          const ref=b25Ref(target,b25Server(),rows,rows[0],rows[0].files[0],false);
          await startPlayer(target,ref,{mode:'fresh'},null,{skipPreload:true});
          window.firstReply=window.nativeReply;
          await firstReply({episodeAction:'otherTorrent',ready:true,positionMs:80207,durationMs:120000});
        },packs);
        const cards=page.locator('.b25-match');
        await cards.first().getByRole('button',{name:'Смотреть',exact:true}).waitFor({timeout:5000});
        assert.equal(await cards.first().getAttribute('data-release-hash'),packs[1].hash);
        assert.match(await cards.last().innerText(),/Не удалось запустить/);
        assert.equal(await page.evaluate(()=>offers.length),1);
        const play=cards.first().getByRole('button',{name:'Смотреть',exact:true});
        await play.focus();await page.keyboard.press('Enter');
        await page.waitForFunction(()=>offers.length===2,null,{timeout:5000});
        const next=await page.evaluate(async()=>{
          await firstReply({episodeAction:'otherTorrent',ready:true,positionMs:0,durationMs:120000});
          return [offers[1].positionMs,offers[1].target.episodeNumber,new URL(offers[1].url).searchParams.get('link'),
            tvfixModalOpen(),JSON.stringify(cloudPayload()).includes('a'.repeat(40))];
        });
        assert.deepEqual(next,[80207,2,packs[1].hash,false,false]);
      }finally{await app.close()}
    });

    await run('native episode actions lead to the existing exact episode source picker',async()=>{
      const app=await playerApp();
      try{
        const attrs=await app.page.evaluate(async()=>{
          let offer,complete;
          window.watchlistNativeOffer=(value,callback)=>{offer=value;complete=callback;window.fixtureNativeEpisodes=callback;return true};
          await startPlayer(window.fixtureEpisode,{kind:'user-url',url:'https://media.example.test/series.mp4',format:'mp4'});
          await complete({episodeAction:'next',ready:true,positionMs:43000,durationMs:120000});
          return {next:offer.next,previous:offer.previous,label:document.querySelector('#playbackSetupTarget')?.textContent};
        });
        assert.equal(attrs.next,true);
        assert.equal(attrs.previous,false);
        assert.match(attrs.label,/S01E03/);
        await app.page.evaluate(async()=>{
          await startPlayer(window.fixtureEpisode,{kind:'user-url',url:'https://media.example.test/series.mp4',format:'mp4'});
          await window.fixtureNativeEpisodes({episodeAction:'episodes',ready:true,positionMs:46000,durationMs:120000});
        });
        await app.page.locator('#playerEpisodeList [aria-current="true"]').waitFor();
        assert.equal(await app.page.locator('#playerEpisodeList [aria-current="true"]').getAttribute('data-episode'),String(await app.page.evaluate(()=>fixtureEpisode.episodeNumber)));
        assert.equal(await app.page.evaluate(()=>playbackProgressForTarget(fixtureEpisode).currentTime),46);
      }finally{await app.close()}
    });

    await run('series detail searches the exact episode torrent and native Next opens the matching file',async()=>{
      const app=await playerApp({viewport:{width:1280,height:720},autoSync:false}),{page}=app;
      const rows=[{hash:b25FixtureHash,title:'Fixture release',file_stats:[
        {id:1,path:'Show/S01E01.mp4',length:1300000},{id:2,path:'Show/S01E03.mp4',length:1400000}
      ]}];
      try{
        const calls=await b25Mock(page,rows),queries=[];
        await page.route('http://127.0.0.1:8090/stream/**',route=>route.fulfill({
          headers:{'access-control-allow-origin':'*'},contentType:'text/plain',body:'ok'
        }));
        await page.route('https://catalog.example.org/torznab/v1/**',route=>{
          queries.push(new URL(route.request().url()).pathname);
          return route.fulfill({json:{version:1,entries:[{
            target:{kind:'episode',mediaType:'tv',tmdbId:8,seasonNumber:1,episodeNumber:1},
            hash:b25FixtureHash,fileId:1,fileName:'S01E01.mp4',rights:'Test fixture',length:1300000
          }]}});
        });
        page.on('dialog',dialog=>dialog.accept());
        await page.evaluate(async()=>{
          b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'});
          b16Save(B80_TORRENT_CATALOG_KEY,'https://catalog.example.org/torznab/v1/catalog.json');
          window.b106Offers=[];
          window.watchlistNativeOffer=(value,callback)=>{window.b106Offers.push(value);window.b106Complete=callback;return true};
          addDetailsCache.get(tmdbDetailsCacheKey('tv',8)).media_type='tv';
          await openTmdbDetail('tv',8);
        });
        await page.locator('#detailPlay').click();
        await page.locator('#playerSeason1').click();
        await page.locator('#playerEpisodeList [data-episode="1"]').click();
        await selectSourceTab(page,'torrent');
        await page.locator('.b25-quick').click();
        await page.waitForFunction(()=>b106Offers.length===1);
        assert.deepEqual(queries,['/torznab/v1/tv/8/1/1.json']);
        const firstOffer=await page.evaluate(()=>({episode:b106Offers[0].target.episodeNumber,
          index:new URL(b106Offers[0].url).searchParams.get('index')}));
        assert.deepEqual(firstOffer,{episode:1,index:'1'});
        const progress=await page.evaluate(async()=>{
          await window.b106Complete({episodeAction:'next',ready:true,positionMs:43000,durationMs:120000});
          return state.playbackProgress[playbackProgressKey(fixtureEpisode)]?.currentTime;
        });
        assert.equal(progress,43);
        const first=page.locator('#b104TorrentFiles button').first();
        assert.match(await first.innerText(),/S01E03\.mp4.*Совпадает номер серии/s);
        await first.focus();await page.keyboard.press('Enter');
        await page.waitForFunction(()=>b106Offers.length===2);
        const next=await page.evaluate(()=>({episode:b106Offers[1].target.episodeNumber,
          index:new URL(b106Offers[1].url).searchParams.get('index')}));
        assert.deepEqual(next,{episode:3,index:'2'});
        assert.ok(calls.filter(call=>call.path==='/torrents').length>=1);
      }finally{await app.close()}
    });

    await run('a delayed native checkpoint cannot resurrect reset progress or a deleted library card',async()=>{
      const app=await playerApp({stateRaw:null});
      try{
        const result=await app.page.evaluate(()=>{
          const target=window.fixtureEpisode,key=playbackProgressKey(target),at=Date.now()-2000;
          const row={owner:'local',session:'c'.repeat(32),revision:1,target,startedAt:at,
            recordedAt:at,positionMs:45000,durationMs:120000};
          window.watchlistNativeApplyCheckpoints([row]);
          clearPlayerTargetProgress(key,'playback-reset');
          const cleared=window.watchlistNativeApplyCheckpoints([{...row,revision:2,recordedAt:Date.now()+50}]);
          const dead={...target,libraryId:'deleted-fixture-id'};
          const removed=window.watchlistNativeApplyCheckpoints([{...row,session:'d'.repeat(32),target:dead,startedAt:Date.now()+90,recordedAt:Date.now()+100}]);
          return {cleared:cleared.length,removed:removed.length,value:playbackProgressForTarget(target)};
        });
        assert.deepEqual(result,{cleared:1,removed:1,value:null});
      }finally{await app.close()}
    });

    await run('native journal delivers once, ignores old or foreign checkpoints, and persists deliberate zero',async()=>{
      const app=await playerApp({stateRaw:null});
      try{
        const actual=await app.page.evaluate(()=>{
          const target=window.fixtureEpisode,key=playbackProgressKey(target);
          const base={owner:'local',session:'a'.repeat(32),revision:1,target,
            recordedAt:Date.now()-300,positionMs:45000,durationMs:120000};
          const apply=row=>window.watchlistNativeApplyCheckpoints([row]);
          const read=()=>playbackProgressForTarget(target)?.currentTime;
          const delivered=apply(base),first=read();
          const foreign=apply({...base,owner:'account:other',recordedAt:base.recordedAt+10,positionMs:70000});
          apply({...base,positionMs:65000});const afterDuplicate=read();
          apply({...base,revision:2,recordedAt:base.recordedAt+20,positionMs:0,deliberate:true});const afterSeek=read();
          apply({...base,revision:1,positionMs:55000});const stale=read();
          const disk=JSON.parse(localStorage.getItem(STORAGE_KEY)).playbackProgress[key].currentTime;
          return {delivered,first,foreign,afterDuplicate,afterSeek,stale,disk};
        });
        assert.deepEqual(actual,{delivered:[{session:'a'.repeat(32),revision:1}],first:45,foreign:[],afterDuplicate:45,afterSeek:0,stale:0,disk:0});
        await app.page.reload();
        await app.page.waitForFunction(()=>appRouteReady);
        assert.equal(await app.page.evaluate(()=>Object.values(state.playbackProgress)[0].currentTime),0);
      }finally{await app.close()}
    });

    await run('native catalogue progress preserves its title after reload and ignores URL-shaped journal labels',async()=>{
      const app=await playerApp({stateRaw:null});
      try{
        const result=await app.page.evaluate(()=>{
          const target={kind:'movie',mediaType:'movie',identityKey:'tmdb:movie:133701',tmdbId:133701};
          const recordedAt=Date.now()-100;
          const row={owner:'local',session:'9'.repeat(32),revision:1,recordedAt,positionMs:17000,durationMs:734000,
            target:{...target,title:'Tears of Steel',year:'2012'}};
          window.watchlistNativeApplyCheckpoints([row]);
          window.watchlistNativeApplyCheckpoints([{...row,revision:2,recordedAt:recordedAt+10,
            target:{...target,title:'https://fixture.invalid/private-url',year:'token'},positionMs:20000}]);
          return playbackProgressForTarget(target);
        });
        assert.equal(result.title,'Tears of Steel');
        assert.equal(result.year,'2012');
        assert.equal(result.currentTime,20);
        await app.page.reload();
        await app.page.getByRole('button',{name:'Продолжить: Tears of Steel'}).first().waitFor();
      }finally{await app.close()}
    });

    await run('a native journal update refreshes the returned detail resume time and keeps focus',async()=>{
      const app=await playerApp();
      try{
        await app.page.evaluate(async()=>{
          await openDetailPage({kind:'tmdb',mediaType:'movie',tmdbId:'10378',b65Local:true});
        });
        await app.page.locator('#detailBack').focus();
        await app.page.evaluate(()=>{
          const target={...fixtureTarget,identityKey:'tmdb:movie:10378',tmdbId:10378};
          watchlistNativeApplyCheckpoints([{owner:'local',session:'b'.repeat(32),revision:1,target,
            recordedAt:Date.now(),positionMs:43000,durationMs:120000}]);
        });
        assert.match(await app.page.locator('#detailPlay').innerText(),/Продолжить.*0:43/);
        await app.page.waitForFunction(()=>document.activeElement.id==='detailBack');
      }finally{await app.close()}
    });

    await run('native handoff uses the same resume, completed event and owner-safe progress state',async()=>{
      const app=await playerApp();
      try{
        const result=await app.page.evaluate(async()=>{
          const url='https://media.example.test/video.mp4?signature=fixture';
          const source={kind:'user-url',url,format:'mp4'},target=window.fixtureEpisode;
          window.fixtureSeed(target,34);
          let deliver,payload;
          window.watchlistNativeOffer=(value,callback)=>{payload=value;deliver=callback;return true};
          const play=()=>startPlayer(target,source,{mode:'resume',position:34});
          await play();
          const offered=payload.positionMs;
          deliver({ready:true,positionMs:71000,durationMs:120000});
          const progress=playbackProgressForTarget(target);
          await play();const old=deliver;
          ++playerRequestToken;
          old({ready:true,positionMs:95000,durationMs:120000});
          const stale=playbackProgressForTarget(target).currentTime;
          await play();deliver({ready:false});
          const failed=playbackProgressForTarget(target).currentTime;
          await play();deliver({ready:true,ended:true,positionMs:120000,durationMs:120000});
          return {offered,position:progress.currentTime,stale,failed,completed:playbackProgressForTarget(target).completed,private:JSON.stringify(cloudPayload()).includes(url)};
        });
        assert.deepEqual(result,{offered:34000,position:71,stale:71,failed:71,completed:true,private:false});
      }finally{await app.close()}
    });

    await run('phone controls a separate TV browser only after receiver approval, with a selector-only QR',async()=>{
      const {PGlite}=require('@electric-sql/pglite'),db=new PGlite(),user='00000000-0000-4000-a000-000000000001',normalSession=session({...USERS.normal,id:user});
      const tv=await playerApp({normalSession,autoSync:false});
      const phone=await openApp({normalSession,autoSync:false,viewport:{width:390,height:844}});
      try{
        await db.exec("create role authenticated; create role anon; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$");
        await db.query("insert into auth.users values ($1)",[user]);
        await db.exec(fs.readFileSync(path.join(ROOT,'supabase/migrations/20261130123000_device_remote_control.sql'),'utf8'));
        await db.exec(fs.readFileSync(path.join(ROOT,'supabase/migrations/20261203135047_native_remote_receipts.sql'),'utf8'));
        await db.exec('set role authenticated');
        await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
        const requests=[];
        for(const app of [tv,phone])await app.page.route(/\/rest\/v1\/rpc\/watchlist_remote_(control|media)$/,async route=>{
          const {p_action,p_payload}=route.request().postDataJSON();requests.push({role:app===tv?'tv':'phone',action:p_action,payload:p_payload});
          const name=route.request().url().endsWith('_media')?'watchlist_remote_media':'watchlist_remote_control';
          const rows=(await db.query(`select public.${name}($1,$2) as result`,[p_action,p_payload])).rows;
          try{await route.fulfill({json:rows[0].result})}catch(error){if(!/abort|closed/i.test(error.message))throw error}
        });
        await tv.page.evaluate(()=>openDeviceRemotePanel());
        await capturePairingQr(tv.page);
        await tv.page.locator('#deviceRemoteCreate').click();
        const code=tv.page.locator('#deviceRemoteCode');
        await tv.page.locator('#deviceRemoteQr canvas').waitFor();
        const url=await tv.page.evaluate(()=>window.fixtureQrPayload);
        assert.equal(new URL(url).hash,'#tv-remote/'+await code.innerText());
        assert.notEqual(await code.innerText(),await tv.page.evaluate(()=>deviceRemote.key));
        await phone.page.goto(url);await phone.page.waitForFunction(()=>currentView==='profile');
        assert.equal(new URL(phone.page.url()).hash,'#profile');
        await phone.page.locator('#profileDeviceRemote').click();
        await phone.page.locator('#deviceRemoteJoin').click();
        await tv.page.locator('#deviceRemoteApprove').waitFor();
        assert.equal(await phone.page.locator('[data-remote-command="seek"]').isVisible(),false);
        await tv.page.locator('#deviceRemoteApprove').click();
        await tv.page.locator('#modal .close').click();
        await tv.page.evaluate(async()=>{
          await startPlayer(window.fixtureTarget,{kind:'user-url',url:'https://media.example.test/synthetic.mp4',format:'mp4'});
          const player=activePlayerElement();player.addEventListener('media-seek-request',e=>{player.currentTime=e.detail});
          window.fixtureSignal('can-play',34);
        });
        await phone.page.locator('#deviceRemoteSeconds').fill('64');
        await phone.page.locator('[data-remote-command="seek"]').click();
        await tv.page.waitForFunction(()=>activePlayerElement()?.currentTime===64);
        await phone.page.waitForFunction(()=>document.querySelector('#deviceRemoteClock')?.textContent.startsWith('1:04 /'));
        assert.match(await phone.page.locator('#deviceRemoteStatus').innerText(),/Подключено|Команда отправлена/);
        assert.equal(requests.filter(x=>x.action==='send').length,1);
        const stored=await phone.page.evaluate(()=>JSON.stringify({snapshot:cloudPayload(),storage:{...localStorage},session:{...sessionStorage}}));
        const key=requests.find(x=>x.action==='send').payload.key;
        assert.ok(!stored.includes(key));
        await tv.page.evaluate(()=>storeCloudSession(null));
        assert.equal(await tv.page.evaluate(()=>deviceRemote),null);
        await phone.page.locator('#deviceRemoteRevoke').click();
        await phone.page.getByText('Пульт отключён.',{exact:true}).waitFor();
      }finally{
        await Promise.all([tv.close(),phone.close()]);
        await db.close();
      }
    });


    await run('phone sends only a film identity; trusted TV approval uses its own HTTPS catalog',async()=>{
      const {PGlite}=require('@electric-sql/pglite'),db=new PGlite();
      const user='00000000-0000-4000-a000-000000000001',normalSession=session({...USERS.normal,id:user});
      const tv=await playerApp({normalSession,autoSync:false}),phone=await openApp({normalSession,autoSync:false,viewport:{width:390,height:844}});
      try{
        await db.exec("create role authenticated; create role anon; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$");
        await db.query('insert into auth.users values ($1)',[user]);
        for(const file of ['20261130123000_device_remote_control','20261203142244_trusted_devices_and_casts']){
          await db.exec(fs.readFileSync(path.join(ROOT,'supabase/migrations',file+'.sql'),'utf8'));
        }
        await db.exec('set role authenticated');
        await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
        const sent=[];
        for(const app of [tv,phone])await app.page.route('**/rest/v1/rpc/watchlist_trusted_devices',async route=>{
          const {p_action,p_payload}=route.request().postDataJSON();
          if(p_action==='send')sent.push(p_payload);
          const {rows}=await db.query('select public.watchlist_trusted_devices($1,$2) as data',[p_action,p_payload]);
          try{await route.fulfill({json:rows[0].data})}catch(error){if(!/abort|closed/i.test(error.message))throw error}
        });
        for(const app of [tv,phone])await app.page.evaluate(()=>{
          getTmdbDetailsCached=async()=>({id:777,title:'Фильм из тестового каталога',release_date:'2020-01-01',genres:[]});
        });
        await tv.page.evaluate(()=>{
          window.fixtureOffers=[];
          window.watchlistNativeOffer=(payload)=>{window.fixtureOffers.push(payload);return true};
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:'movie|tmdb:movie:777',format:'mp4',url:'https://media.example.test/living-room.mp4'}]}));
        });
        await tv.page.evaluate(()=>showView('profile'));
        await tv.page.locator('#profileTrustedDevices').click();
        await tv.page.locator('#trustedDeviceName').fill('Гостиная');
        await tv.page.locator('#trustedDeviceRegister').click();
        await tv.page.getByRole('button',{name:'Отозвать доверие: Гостиная'}).waitFor();
        await tv.page.locator('#modal .close').click();
        await tv.page.waitForFunction(()=>!tvfixModalOpen());
        await phone.page.evaluate(()=>openTmdbDetail('movie',777));
        await phone.page.locator('#detailTrustedCast').click();
        const room=phone.page.getByRole('button',{name:'Гостиная',exact:true});
        for(let tries=0;tries<5&&!await room.isVisible();tries++){
          await new Promise(resolve=>setTimeout(resolve,1000));
          await phone.page.locator('#trustedCastReload').click();
        }
        await room.click();
        await tv.page.locator('#trustedCastAccept').waitFor();
        assert.equal(await tv.page.evaluate(()=>fixtureOffers.length),0);
        await tv.page.locator('#trustedCastAccept').click();
        await tv.page.waitForFunction(()=>fixtureOffers.length===1);
        const offer=await tv.page.evaluate(()=>fixtureOffers[0]);
        assert.equal(offer.url,'https://media.example.test/living-room.mp4');
        assert.deepEqual(Object.keys(sent[0]).sort(),['id','mediaType','tmdbId']);
        assert.equal(sent[0].tmdbId,777);
        await phone.page.getByText('Запрос подтверждён. Поиск видео выполняется на телевизоре.').waitFor();
        assert.equal(await tv.page.evaluate(()=>{
          const key=localTrustedReceiver(deviceRemoteOwner()).key;
          return JSON.stringify(cloudPayload()).includes(key)||JSON.stringify(makeFullBackup()).includes(key);
        }),false);
      }finally{await Promise.all([tv.close(),phone.close()]);await db.close()}
    });

    await run('native Retry requests the catalog again and reopens Media3 at its checkpoint',async()=>{
      const app=await playerApp();
      const {page}=app;
      try{
        await page.route('https://catalog.example.test/**',route=>route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},json:{
          version:1,target:{media:'tv',tmdbId:8,season:1,episode:1},
          sources:[{format:'mp4',audio:'Original',label:'Version A',url:'https://media.example.test/renewed.mp4'}]
        }}));
        await page.evaluate(async()=>{
          b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);
          window.fixtureNativeOffers=[];
          window.watchlistNativeOffer=(payload,reply)=>{fixtureNativeOffers.push(payload);window.fixtureRetryReply=reply;return true};
          await startPlayer(fixtureEpisode,{kind:'online-provider',targetKey:playbackProgressKey(fixtureEpisode),format:'mp4',audio:'Original',quality:'',label:'Version A',
            provider:'fixture',providerEndpoint:'https://catalog.example.test/sources',url:'https://media.example.test/original.mp4'});
          if(fixtureNativeOffers[0]?.refreshOnRetry!==true)throw Error('catalog retry is not enabled');
          await fixtureRetryReply({ready:true,positionMs:51000,durationMs:120000,episodeAction:'refresh'});
        });
        const offers=await page.evaluate(()=>fixtureNativeOffers);
        assert.equal(offers.length,2);
        assert.equal(offers[1].positionMs,51000);
        assert.match(offers[1].url,/renewed[.]mp4$/);
        assert.deepEqual(offers[0].target,offers[1].target);
      }finally{await app.close()}
    });


    await run('native late-playback prefetch reuses one exact episode lookup and cancellation prevents autoplay',async()=>{
      const app=await playerApp(),{page}=app;
      let lookups=0;
      try{
        await page.clock.install();
        await page.route('https://catalog.example.test/**',route=>{
          lookups++;
          return route.fulfill({headers:{'access-control-allow-origin':'*'},json:{
            version:1,target:{media:'tv',tmdbId:8,season:1,episode:2},
            sources:[{format:'mp4',audio:'Original',label:'Version A',url:'https://media.example.test/episode-2.mp4'}]
          }});
        });
        await page.evaluate(async()=>{
          Object.defineProperty(navigator,'connection',{configurable:true,value:{effectiveType:'4g',downlink:10,saveData:false}});
          b16Save(B24_PROVIDER_KEY,['https://catalog.example.test/sources']);
          b16Save('watchlist_b23_auto_next',true);
          getTmdbSeasonDetailsCached=async()=>({episodes:[{episode_number:1},{episode_number:2}]});
          window.fixtureNativeOffers=[];
          window.watchlistNativeOffer=(payload,reply)=>{fixtureNativeOffers.push(payload);window.fixtureNextReply=reply;return true};
          await startPlayer(fixtureEpisode,{kind:'online-provider',targetKey:playbackProgressKey(fixtureEpisode),format:'mp4',audio:'Original',quality:'',label:'Version A',
            provider:'fixture',providerEndpoint:'https://catalog.example.test/sources',url:'https://media.example.test/episode-1.mp4'});
          watchlistNativeRemoteStep({position:10,duration:200});
        });
        assert.equal(lookups,0);
        const earlyStart=await page.evaluate(()=>{
          watchlistNativeRemoteStep({position:154,duration:200});
          return !!playerAttempt.nextPrefetchStarted;
        });
        assert.equal(earlyStart,false);
        await Promise.all([
          page.waitForResponse(response=>response.url().startsWith('https://catalog.example.test/')),
          page.evaluate(()=>{
            watchlistNativeRemoteStep({position:155,duration:200});
            watchlistNativeRemoteStep({position:160,duration:200});
          })
        ]);
        assert.ok(await page.evaluate(()=>playerAttempt.nextPrefetch?.promise));
        assert.equal(lookups,1);
        await page.evaluate(async()=>{
          window.fixtureNativeHidden=true;
          Object.defineProperty(document,'hidden',{configurable:true,get:()=>fixtureNativeHidden});
          await fixtureNextReply({ready:true,ended:true,positionMs:200000,durationMs:200000,episodeAction:'continue'});
        });
        assert.equal(await page.locator('.player-next-prompt').count(),0);
        await page.evaluate(()=>{
          fixtureNativeHidden=false;
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.getByText(/^Следующая серия через/).waitFor();

        await page.getByRole('button',{name:'Отменить автопереход'}).click();
        await page.clock.fastForward(9000);
        assert.equal(await page.evaluate(()=>fixtureNativeOffers.length),1);
        assert.equal(lookups,1);
      }finally{await app.close()}
    });

    await run('native polling isolates its session and reports execution instead of delivery',async()=>{
      const app=await playerApp();
      try{
        const result=await app.page.evaluate(async()=>{
          await startPlayer(window.fixtureTarget,{kind:'user-url',url:'https://media.example.test/fixture.mp4',format:'mp4'});
          beginNativeRemote(playerRequestToken,organizerOwner());
          deviceRemoteOwner=()=> 'owner';
          const makeSession=()=>({role:'tv',owner:'owner',status:'approved',id:'receiver',key:'key',expires:Date.now()+10000,abort:new AbortController()});
          deviceRemote=makeSession();
          const reports=[];let respond;
          deviceRemoteRpc=(action,payload)=>{reports.push({action,payload});if(action==='ack')return Promise.resolve({status:'recorded'});return new Promise(resolve=>{respond=resolve})};
          const step=(receipt=null)=>window.watchlistNativeRemoteStep({ready:true,position:20},receipt);
          step();respond({status:'approved',seq:7,ttlMs:1000,command:{name:'seek',seconds:50}});
          await new Promise(resolve=>setTimeout(resolve,0));
          const command=step();
          if(reports.some(r=>r.action==='ack'))throw Error('delivery produced a receipt');
          step({seq:7,result:'applied'});await new Promise(resolve=>setTimeout(resolve,0));
          respond({status:'approved',seq:8,ttlMs:1,command:{name:'stop'}});
          await new Promise(resolve=>setTimeout(resolve,10));
          const expired=step();
          stopDeviceRemote();deviceRemote=makeSession();
          respond({status:'approved',seq:9,ttlMs:1000,command:{name:'stop'}});
          await new Promise(resolve=>setTimeout(resolve,0));
          return {first:command?.name,seq:command?.seq,receipts:reports.filter(r=>r.action==='ack').length,expired,late:step()};
        });
        assert.deepEqual(result,{first:'seek',seq:7,receipts:1,expired:null,late:null});
      }finally{await app.close()}
    });

    await run('nested settings restore parent DOM, scroll and focus across rapid rerender and keyboard Back',async()=>{
      const app=await openApp({viewport:{width:390,height:844}});
      try{
        await app.page.evaluate(()=>{showView('profile');openTechPanel();const target=document.querySelector('#b16HomeSettings');target.scrollIntoView();target.focus();window.fixtureParent=target;window.fixtureY=document.querySelector('#modal').scrollTop});
        await app.page.keyboard.press('Enter');
        await app.page.locator('#tvxShelfPage').waitFor();
        await app.page.locator('#modal [data-b16-toggle]').first().click();
        await app.page.locator('#modal [data-b16-toggle]').first().click();
        assert.equal(await app.page.evaluate(()=>modalFrames.length),1);
        await app.page.keyboard.press('Escape');
        await app.page.waitForFunction(()=>document.activeElement===window.fixtureParent);
        assert.equal(await app.page.evaluate(()=>document.querySelector('#modal').scrollTop),await app.page.evaluate(()=>window.fixtureY));
        assert.equal(await app.page.evaluate(()=>modalFrames.length),0);
        await app.page.locator('#tmdbTokenManage').click();
        await app.page.locator('#tokenInput').waitFor();
        await app.page.locator('#modalBack').click();
        await app.page.locator('#tmdbTokenManage').waitFor();
        assert.ok(await app.page.evaluate(()=>document.querySelector('#b16HomeSettings')===window.fixtureParent));
      }finally{await app.close()}
    });

    await run('app boots with the Beta 15 marker and no JavaScript errors', async () => {
      const app = await openApp();
      assert.equal(await app.page.locator('meta[name="watchlist-build"]').getAttribute('content'), BUILD_MARKER);
      assert.match(await app.page.locator('#heroCount').innerText(), /2 позиц/);
      assert.deepEqual(app.errors, []);await app.close();
    });

    await run('Home, List, Search and Profile render through visible navigation', async () => {
      const app = await openApp();
      for (const view of ['list', 'search', 'profile', 'home']) {
        await app.page.locator(`[data-view="${view}"]:visible`).first().click();
        await app.page.locator(`#view-${view}.active`).waitFor();
        assert.equal(new URL(app.page.url()).hash, `#${view}`);
      }
      await app.close();
    });

    await run('Back and Forward keep URL and active view aligned', async () => {
      const app = await openApp();
      await app.page.locator('[data-view="list"]:visible').first().click();
      await app.page.locator('[data-view="search"]:visible').first().click();
      await app.page.goBack();await app.page.locator('#view-list.active').waitFor();assert.equal(new URL(app.page.url()).hash, '#list');
      await app.page.goForward();await app.page.locator('#view-search.active').waitFor();assert.equal(new URL(app.page.url()).hash, '#search');
      await app.close();
    });

    await run('sign-in form submits once and shows a localized mocked Auth error', async () => {
      const app = await openApp({auth: {passwordStatus: 400}});await app.page.evaluate(() => openCloudAuth());
      await app.page.locator('#cloudEmail').fill('nobody@example.test');await app.page.locator('#cloudPassword').fill('wrong-password');
      await app.page.locator('#cloudSignIn').click();await app.page.getByText('Неверный email или пароль.').waitFor();
      assert.equal(app.counters.passwordGrant, 1);assert.equal(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY), null);await app.close({expectedConsoleErrors:[/status of 400/]});
    });

    await run('real signed-out account button opens auth with empty credentials', async () => {
      const app=await openApp();await app.page.locator('[data-view="profile"]:visible').first().click();await app.page.locator('#cloudOpenAuth').click();assert.equal(await app.page.locator('#cloudEmail').inputValue(),'');assert.notEqual(await app.page.locator('#cloudEmail').inputValue(),'[object PointerEvent]');assert.equal(await app.page.locator('#cloudEmail').getAttribute('autocomplete'),'username');assert.equal(await app.page.locator('#cloudPassword').getAttribute('autocomplete'),'current-password');assert.equal(await app.page.locator('#cloudPassword').inputValue(),'');await app.close();
    });

    await run('recovery back preserves an explicitly supplied email', async () => {
      const app=await openApp();await app.page.evaluate(()=>openCloudRecoveryRequest('return@example.test'));await app.page.locator('#cloudRecoveryBack').click();assert.equal(await app.page.locator('#cloudEmail').inputValue(),'return@example.test');assert.equal(await app.page.locator('#cloudPassword').inputValue(),'');await app.close();
    });

    await run('direct backdrop pointer gesture closes a dismissible modal', async () => {
      const app=await openApp();await app.page.evaluate(()=>openModal('<p>Backdrop test</p>'));await app.page.locator('#modalBg').dispatchEvent('pointerdown',{pointerId:11,pointerType:'mouse',button:0});await app.page.locator('#modalBg').dispatchEvent('pointerup',{pointerId:11,pointerType:'mouse',button:0});assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),true);await app.close();
    });

    await run('drag from modal input to backdrop never dismisses the modal', async () => {
      const app=await openApp();await app.page.evaluate(()=>openCloudAuth());await app.page.locator('#cloudEmail').dispatchEvent('pointerdown',{pointerId:12,pointerType:'mouse',button:0});await app.page.locator('#modalBg').dispatchEvent('pointerup',{pointerId:12,pointerType:'mouse',button:0});assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),false);await app.close();
    });

    await run('non-dismissible modal ignores backdrop pointer gesture', async () => {
      const app=await openApp();await app.page.evaluate(()=>openModal('<p>Protected</p>',{dismissible:false}));await app.page.locator('#modalBg').dispatchEvent('pointerdown',{pointerId:13,pointerType:'touch',button:0});await app.page.locator('#modalBg').dispatchEvent('pointerup',{pointerId:13,pointerType:'touch',button:0});assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),false);await app.page.evaluate(()=>closeModal({force:true,route:false}));await app.close();
    });

    await run('modal close button still dismisses normally', async () => {
      const app=await openApp();await app.page.evaluate(()=>openModal('<p>Close test</p>'));await app.page.locator('#modal .close').click();assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),true);await app.close();
    });

    await run('successful sign-in closes auth modal before automatic sync', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),syncMetaValue:syncMeta(base,1,USERS.recovered.id),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true});await app.page.evaluate(()=>openCloudAuth());await app.page.locator('#cloudEmail').fill('user@example.test');await app.page.locator('#cloudPassword').fill('validpass1');await app.page.locator('#cloudSignIn').click();await app.page.waitForFunction(()=>cloudSession&&loadCloudMeta().lastSyncedAt);assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),true);assert.equal(await app.page.evaluate(()=>cloudSession.user.id),USERS.recovered.id);assert.equal(app.counters.rpc,0);await app.close();
    });

    await run('successful sign-in closes auth modal before first-sync choice', async () => {
      const local=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),remote=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE));local.notes.local='keep';remote.notes.cloud='keep';const app=await openApp({stateRaw:JSON.stringify(local),cloudRecord:{state:remote,revision:3,updated_at:new Date().toISOString()},autoSync:true});await app.page.evaluate(()=>openCloudAuth());await app.page.locator('#cloudEmail').fill('user@example.test');await app.page.locator('#cloudPassword').fill('validpass1');await app.page.locator('#cloudSignIn').click();await app.page.getByText('☁️ Первая синхронизация').waitFor();assert.equal(await app.page.locator('#cloudAuthForm').count(),0);assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),false);assert.equal(app.counters.rpc,0);await app.close();
    });

    await run('sign-up uses the mocked Auth endpoint and stores its returned session', async () => {
      const app = await openApp();await app.page.evaluate(() => openCloudAuth());
      await app.page.locator('#cloudEmail').fill('new@example.test');await app.page.locator('#cloudPassword').fill('validpass1');await app.page.locator('#cloudSignUp').click();
      await app.page.waitForFunction(key => !!localStorage.getItem(key), SESSION_KEY);const stored=JSON.parse(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY));
      assert.equal(app.counters.signup,1);assert.equal(stored.access_token,'signup-access');await app.close();
    });

    await run('recovery request is non-enumerating for a mocked unknown account', async () => {
      const app = await openApp({auth:{recoverStatus:404}});await app.page.evaluate(() => openCloudRecoveryRequest());await app.page.locator('#cloudRecoveryEmail').fill('unknown@example.test');await app.page.locator('#cloudRecoverySend').click();
      await app.page.getByText('Письмо отправлено. Если аккаунт существует, ссылка придёт на указанный email.').waitFor();assert.equal(app.counters.recover,1);await app.close({expectedConsoleErrors:[/status of 404/]});
    });

    await run('recovery request surfaces a localized mocked network failure', async () => {
      const app = await openApp({auth:{recoverNetwork:true}});await app.page.evaluate(() => openCloudRecoveryRequest());await app.page.locator('#cloudRecoveryEmail').fill('user@example.test');await app.page.locator('#cloudRecoverySend').click();
      await app.page.getByText(/Не удалось связаться|Сервер не ответил/).waitFor();assert.equal(app.counters.recover,1);await app.close({expectedConsoleErrors:[/ERR_FAILED/]});
    });

    await run('direct library detail route renders the requested item', async () => {
      const id = encodeURIComponent('M::Тестовый фильм::2024'), app = await openApp({pathName: `/#detail/library/${id}`});
      await app.page.locator('#view-detail.active').waitFor();assert.equal(await app.page.locator('#detailTitle').innerText(), 'Тестовый фильм');await app.close();
    });

    await run('invalid route is replaced by canonical Home', async () => {
      const app = await openApp({pathName: '/#not-a-route'});assert.equal(new URL(app.page.url()).hash, '#home');await app.page.locator('#view-home.active').waitFor();await app.close();
    });

    await run('recovery route without a session becomes Home', async () => {
      const app = await openApp({pathName: '/#recovery'});assert.equal(new URL(app.page.url()).hash, '#home');assert.match(await app.page.locator('#modal').innerText(), /Ссылка не подходит/);await app.close();
    });

    await run('valid mocked recovery callback opens recovery UI and uses sessionStorage only', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'});
      assert.equal(new URL(app.page.url()).hash, '#recovery');assert.match(await app.page.locator('#modal').innerText(), /Новый пароль/);
      const storage = await app.page.evaluate(([key, normal]) => ({recovery: sessionStorage.getItem(key), localRecovery: localStorage.getItem(key), normal: localStorage.getItem(normal)}), [RECOVERY_KEY, SESSION_KEY]);
      assert.ok(storage.recovery);assert.equal(storage.localRecovery, null);assert.equal(storage.normal, null);await app.close();
    });

    await run('recovery callback without refresh token is rejected without promoting a session', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&type=recovery'});assert.equal(new URL(app.page.url()).hash,'#home');assert.match(await app.page.locator('#modal').innerText(),/Ссылка не подходит/);
      assert.equal(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY),null);assert.equal(await app.page.evaluate(key => sessionStorage.getItem(key), RECOVERY_KEY),null);await app.close();
    });

    await run('retryable recovery callback failure preserves callback URL for retry', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery',auth:{userStatus:503}});
      await app.page.getByText('Не удалось проверить recovery-ссылку').waitFor();assert.match(app.page.url(),/access_token=recovery-access/);assert.equal(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY),null);await app.close({expectedConsoleErrors:[/status of 503/]});
    });

    await run('cloud sync stays blocked while recovery is pending', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'});
      await app.page.evaluate(() => syncCloudNow());assert.equal(app.counters.rest, 0);assert.match(await app.page.locator('#syncCard').innerText(), /Завершите смену пароля/);await app.close();
    });

    await run('expired recovery session is removed and reload canonicalizes Home', async () => {
      const expired = {phase: 'password', session: session(USERS.recovered, 'recovery'), userId: USERS.recovered.id, startedAt: Date.now() - 31 * 60 * 1000, existingUserId: null};
      const app = await openApp({pathName: '/#recovery', recoverySession: expired});assert.equal(new URL(app.page.url()).hash, '#home');assert.equal(await app.page.evaluate(key => sessionStorage.getItem(key), RECOVERY_KEY), null);await app.close();
    });

    await run('TTL expiry while the form is open returns Home before requesting a new link', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'});
      await app.page.evaluate(key => {const value = JSON.parse(sessionStorage.getItem(key));value.startedAt = Date.now() - 31 * 60 * 1000;sessionStorage.setItem(key, JSON.stringify(value))}, RECOVERY_KEY);
      await app.page.locator('#cloudNewPassword').fill('validpass1');await app.page.locator('#cloudRepeatPassword').fill('validpass1');await app.page.locator('#cloudPasswordSave').click();
      await app.page.locator('#cloudRecoveryRequestForm').waitFor();assert.equal(new URL(app.page.url()).hash, '#home');assert.equal(app.counters.update, 0);await app.close();
    });

    await run('cancel clears recovery state without touching watchlist state', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'}), before = await app.page.evaluate(key => localStorage.getItem(key), STATE_KEY);
      await app.page.locator('#cloudPasswordCancel').click();await app.page.waitForFunction(() => location.hash === '#home');assert.equal(await app.page.evaluate(key => sessionStorage.getItem(key), RECOVERY_KEY), null);assert.equal(await app.page.evaluate(key => localStorage.getItem(key), STATE_KEY), before);await app.close();
    });

    await run('password mismatch and short password never call Supabase update', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'});
      await app.page.locator('#cloudNewPassword').fill('short');await app.page.locator('#cloudRepeatPassword').fill('short');await app.page.locator('#cloudPasswordSave').click();assert.match(await app.page.locator('#cloudPasswordRecoveryStatus').innerText(), /не менее 8/);
      await app.page.locator('#cloudNewPassword').fill('validpass1');await app.page.locator('#cloudRepeatPassword').fill('validpass2');await app.page.locator('#cloudPasswordSave').click();assert.match(await app.page.locator('#cloudPasswordRecoveryStatus').innerText(), /не совпадают/);assert.equal(app.counters.update, 0);await app.close();
    });

    await run('successful password update stores only the fresh login session', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'});
      await app.page.locator('#cloudNewPassword').fill('validpass1');await app.page.locator('#cloudRepeatPassword').fill('validpass1');await app.page.locator('#cloudPasswordSave').click();await app.page.locator('#cloudRecoveryContinueSync').waitFor();
      const stored = JSON.parse(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY));assert.equal(stored.access_token, 'fresh-access');assert.equal(await app.page.evaluate(key => sessionStorage.getItem(key), RECOVERY_KEY), null);assert.equal(app.counters.rest, 0);await app.close();
    });

    await run('fresh login failure still completes password recovery safely', async () => {
      const app = await openApp({pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery', auth: {freshLoginFails: true}});
      await app.page.locator('#cloudNewPassword').fill('validpass1');await app.page.locator('#cloudRepeatPassword').fill('validpass1');await app.page.locator('#cloudPasswordSave').click();await app.page.getByText('Пароль изменён. Войдите с новым паролем.').waitFor();
      assert.equal(await app.page.evaluate(key => sessionStorage.getItem(key), RECOVERY_KEY), null);assert.equal(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY), null);await app.close({expectedConsoleErrors:[/status of 503/]});
    });

    await run('different-user session conflict requires an explicit choice', async () => {
      const existing = session(USERS.existing, 'existing'), app = await openApp({normalSession: existing, pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'});
      await app.page.locator('#cloudNewPassword').fill('validpass1');await app.page.locator('#cloudRepeatPassword').fill('validpass1');await app.page.locator('#cloudPasswordSave').click();await app.page.getByText('Выберите аккаунт').waitFor();
      const stored = JSON.parse(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY)), recovery = JSON.parse(await app.page.evaluate(key => sessionStorage.getItem(key), RECOVERY_KEY));assert.equal(stored.user.id, USERS.existing.id);assert.equal(recovery.phase, 'account-choice');assert.equal(app.counters.rest, 0);await app.close();
    });

    await run('normal auth callback remains separate from recovery', async () => {
      const app = await openApp({pathName: '/#access_token=normal-access&refresh_token=normal-refresh&expires_in=3600&type=signup'}), stored = JSON.parse(await app.page.evaluate(key => localStorage.getItem(key), SESSION_KEY));
      assert.equal(stored.user.id, USERS.normal.id);assert.equal(await app.page.evaluate(key => sessionStorage.getItem(key), RECOVERY_KEY), null);assert.equal(new URL(app.page.url()).hash, '#home');await app.close();
    });

    await run('auth flows do not mutate watchlist_v3 or the TMDB token', async () => {
      const raw = JSON.stringify(Object.assign({}, STATE_FIXTURE, {notes: {'M::Тестовый фильм::2024': 'не менять'}})), app = await openApp({stateRaw: raw, pathName: '/#access_token=recovery-access&refresh_token=recovery-refresh&expires_in=3600&type=recovery'});
      await app.page.locator('#cloudPasswordCancel').click();assert.equal(await app.page.evaluate(key => localStorage.getItem(key), STATE_KEY), raw);assert.equal(await app.page.evaluate(key => localStorage.getItem(key), TOKEN_KEY), 'fixture-tmdb-token');await app.close();
    });

    await run('unrelated local backup data survives reload', async () => {
      const app = await openApp({backupValue: '{"fixture":true}'});await app.page.reload();await app.page.waitForFunction(() => typeof applyAppRoute === 'function' && typeof addDetailsCache !== 'undefined' && !!document.querySelector('#heroCount') && !document.querySelector('#heroCount').textContent.includes('Загрузка'));assert.equal(await app.page.evaluate(() => localStorage.getItem('fixture_backup')), '{"fixture":true}');await app.close();
    });

    await run('null or malformed watchlist state boots without overwriting stored data', async () => {
      for (const raw of ['null', JSON.stringify({watched:{},pins:'bad',addedItems:{},tmdbMeta:[],ratings:[],notes:[]}), JSON.stringify({addedItems:[null,{title:'Валидная позиция',year:2024,type:'M',genres:{}}],identities:{'M::Тестовый фильм::2024':{aliases:{}}},titleAliases:{'M::Тестовый фильм::2024':{}},tmdbMeta:{broken:'bad'}})]) {
        const app = await openApp({stateRaw: raw});
        assert.doesNotMatch(await app.page.locator('#heroCount').innerText(), /Ошибка загрузки/);
        assert.equal(await app.page.evaluate(key => localStorage.getItem(key), STATE_KEY), raw);
        const shape = await app.page.evaluate(() => ({watched:Array.isArray(state.watched),pins:Array.isArray(state.pins),addedItems:Array.isArray(state.addedItems),tmdbMeta:!!state.tmdbMeta&&!Array.isArray(state.tmdbMeta),ratings:!!state.ratings&&!Array.isArray(state.ratings),notes:!!state.notes&&!Array.isArray(state.notes)}));
        assert.deepEqual(shape, {watched:true,pins:true,addedItems:true,tmdbMeta:true,ratings:true,notes:true});
        assert.equal(await app.page.evaluate(() => items.every(item => typeof searchableText(item)==='string')),true);
        assert.deepEqual(app.errors, []);await app.close();
      }
    });

    await run('imported titles cannot execute inline handlers and unsafe external URLs are omitted', async () => {
      const title = "Карточка');globalThis.__watchlistInjected=true;//";
      const item = {title,year:2024,type:'M',rating:7,desc:'Безопасная проверка',kp_url:'javascript:globalThis.__watchlistInjected=true'};
      const unsafeYear = '2024<img src=x onerror="globalThis.__watchlistYearInjected=true">';
      const raw = JSON.stringify(Object.assign({}, STATE_FIXTURE, {addedItems:[item,{title:'Год из импорта',year:unsafeYear,type:'M',rating:6}]})), id = `M::${title}::2024`;
      const app = await openApp({stateRaw: raw});
      assert.equal(await app.page.evaluate(() => globalThis.__watchlistYearInjected === true), false);
      await app.page.evaluate(value => openDetails(value), id);
      await app.page.locator('#modalFavAction').click();
      assert.equal(await app.page.evaluate(() => globalThis.__watchlistInjected === true), false);
      assert.equal(await app.page.locator('#modal a[href^="javascript:"]').count(), 0);
      await app.close();
    });

    await run('390px layout has no horizontal document overflow', async () => {
      const app = await openApp({viewport: {width: 390, height: 844}}), size = await app.page.evaluate(() => ({inner: innerWidth, scroll: document.documentElement.scrollWidth}));assert.ok(size.scroll <= size.inner + 1, JSON.stringify(size));await app.close();
    });

    await run('major navigation and action buttons are keyboard focusable', async () => {
      const app = await openApp(), result = await app.page.evaluate(() => [...document.querySelectorAll('[data-view],#randomBtn,#addBtn')].filter(element => element.getClientRects().length > 0).map(element => {element.focus();return {tag: element.tagName, focused: document.activeElement === element}}));assert.ok(result.length >= 5);assert.ok(result.every(item => item.tag === 'BUTTON' && item.focused));await app.close();
    });

    await run('playback thresholds, ordering, duplicates and cloud payload invariants hold', async () => {
      const app = await openApp(), values = await app.page.evaluate(() => {
        const now = Date.now();state.playbackProgress = {
          old: {kind:'movie',identityKey:'library:old',libraryId:'M::Тестовый фильм::2024',mediaType:'movie',currentTime:20,duration:100,updatedAt:now-1000,title:'Old'},
          recent: {kind:'movie',identityKey:'library:recent',libraryId:'M::Тестовый фильм::2024',mediaType:'movie',currentTime:30,duration:100,updatedAt:now,title:'Recent'},
        };
        const order = continuePlaybackEntries().map(([, entry]) => entry.title);
        const first = saveAddedTmdbItem({title:'Дубль',year:2024,type:'M',tmdb_id:55,tmdb_type:'movie'}), second = saveAddedTmdbItem({title:'Другой заголовок',year:2024,type:'M',tmdb_id:55,tmdb_type:'movie'});
        const payload = canonicalSyncState({ok:true,tmdbToken:'secret',watchlist_tmdb_key:'secret2',access_token:'auth-secret',nested:{refresh_token:'refresh-secret',sourceUrl:'https://private.example/video'}});
        return {complete95:isPlaybackProgressComplete(95,100),complete94:isPlaybackProgressComplete(94,100),shortMin:playbackResumeMinimum(10.8),order,first,second,payload};
      });
      assert.equal(values.complete95,true);assert.equal(values.complete94,false);assert.ok(values.shortMin >= 2 && values.shortMin < 10);assert.deepEqual(values.order,['Recent','Old']);assert.equal(values.first,true);assert.equal(values.second,false);assert.deepEqual(values.payload,{ok:true,nested:{}});await app.close();
    });

    await run('equal local and cloud state performs no write', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString(),updated_by:'phone'},autoSync:false});
      await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,0);assert.match(await app.page.locator('#syncCard').innerText(),/Синхронизировано/);await app.close();
    });

    await run('newer cloud with clean local state auto-pulls with undo and no push loop', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),remote=JSON.parse(JSON.stringify(base));remote.notes.movie='cloud';const app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:remote,revision:2,updated_at:new Date().toISOString(),updated_by:'phone'},autoSync:false});
      await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(await app.page.evaluate(()=>state.notes.movie),'cloud');assert.ok(await app.page.evaluate(()=>localStorage.getItem(CLOUD_PULL_UNDO_KEY)));assert.equal(app.counters.rpc,0);await app.page.waitForTimeout(2200);assert.equal(app.counters.rpc,0);await app.close();
    });

    await run('dirty local state pushes once against the known revision', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base));local.notes.movie='local';const meta=syncMeta(base,1);meta.dirty=true;const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString(),updated_by:'phone'},autoSync:false});
      await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,1);assert.equal(app.cloud.record.state.notes.movie,'local');assert.equal(app.counters.rpcBodies[0].p_expected_revision,1);await app.close();
    });

    await run('conflict-free three-way merge is automatic and does not open a modal', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base)),remote=JSON.parse(JSON.stringify(base));local.notes.movie='local note';remote.ratings.movie=9;const meta=syncMeta(base,1);meta.dirty=true;const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,cloudRecord:{state:remote,revision:2,updated_at:new Date().toISOString(),updated_by:'phone'},autoSync:false});
      await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,1);assert.equal(app.cloud.record.state.notes.movie,'local note');assert.equal(app.cloud.record.state.ratings.movie,9);assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),true);await app.close();
    });

    await run('overlapping and unknown-field changes require conflict UI', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base)),remote=JSON.parse(JSON.stringify(base));base.future={value:'base'};local.future={value:'local'};remote.future={value:'cloud'};const meta=syncMeta(base,1);meta.dirty=true;const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,cloudRecord:{state:remote,revision:2,updated_at:new Date().toISOString(),updated_by:'phone'},autoSync:false});
      await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,0);assert.match(await app.page.locator('#modal').innerText(),/Конфликт/);assert.equal(await app.page.evaluate(()=>state.future.value),'local');await app.close();
    });

    await run('failed CAS preserves local state and never silently pulls cloud', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base)),remote=JSON.parse(JSON.stringify(base));local.notes.movie='local';remote.notes.movie='remote';const meta=syncMeta(base,1);meta.dirty=true;const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},sync:{forceConflictOnce:true,conflictRecord:{state:remote,revision:2,updated_at:new Date().toISOString(),updated_by:'phone'}},autoSync:false});
      await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,1);assert.equal(await app.page.evaluate(()=>state.notes.movie),'local');assert.match(await app.page.locator('#modal').innerText(),/Конфликт/);await app.close({expectedConsoleErrors:[/status of 409/]});
    });

    await run('sync metadata quota failure never loses watchlist_v3', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),sync:{quotaFail:true},autoSync:false});
      await app.page.evaluate(()=>{state.pins=['M::Тестовый фильм::2024'];saveState({origin:SYNC_ORIGINS.LOCAL,reason:'quota-test'})});const stored=JSON.parse(await app.page.evaluate(key=>localStorage.getItem(key),STATE_KEY));assert.deepEqual(stored.pins,['M::Тестовый фильм::2024']);assert.match(await app.page.locator('#syncCard').innerText(),/служебные данные не сохранены/);await app.close();
    });

    await run('active lease is respected and stale lease is recovered', async () => {
      const app=await openApp({autoSync:false}),values=await app.page.evaluate(()=>{initCloudTabId();localStorage.setItem(CLOUD_LEASE_KEY,JSON.stringify({owner:'other',expiresAt:Date.now()+60000}));const active=acquireCloudLease();localStorage.setItem(CLOUD_LEASE_KEY,JSON.stringify({owner:'other',expiresAt:Date.now()-1}));const stale=acquireCloudLease();releaseCloudLease();return {active,stale}});assert.deepEqual(values,{active:false,stale:true});await app.close();
    });

    await run('dirty tab merges independent storage changes and never overwrites overlap silently', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base)),external=JSON.parse(JSON.stringify(base));local.notes.movie='local';external.ratings.movie=8;const meta=syncMeta(base,1);meta.dirty=true;const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,autoSync:false});
      const merged=await app.page.evaluate(({external,key})=>{localStorage.setItem(key,JSON.stringify(external));handleCloudStorageEvent({key,newValue:JSON.stringify(external)});return {notes:state.notes.movie,rating:state.ratings.movie}}, {external,key:STATE_KEY});assert.deepEqual(merged,{notes:'local',rating:8});
      const overlap=JSON.parse(JSON.stringify(base));overlap.notes.movie='external';await app.page.evaluate(({overlap,key})=>{state.notes.movie='local-2';const meta=loadCloudMeta();meta.dirty=true;meta.baseSnapshot=JSON.parse(JSON.stringify(meta.baseSnapshot));storeCloudMeta(meta);localStorage.setItem(key,JSON.stringify(overlap));handleCloudStorageEvent({key,newValue:JSON.stringify(overlap)})},{overlap,key:STATE_KEY});assert.equal(await app.page.evaluate(()=>state.notes.movie),'local-2');assert.equal(await app.page.evaluate(()=>cloudConflictContext?.kind),'tab');await app.close();
    });

    await run('feature switch disables background sync but keeps manual sync', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:false});await app.page.waitForTimeout(100);assert.equal(app.counters.rest,0);await app.page.evaluate(()=>syncCloudNow());assert.ok(app.counters.rest>=1);await app.close();
    });

    await run('logout cancels every automatic sync timer', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:false});await app.page.evaluate(()=>{cloudSyncTimer=setTimeout(()=>{},60000);cloudPlaybackTimer=setTimeout(()=>{},60000);cloudRetryTimer=setTimeout(()=>{},60000);cloudPollTimer=setInterval(()=>{},60000);cloudLeaseTimer=setInterval(()=>{},60000);return signOutCloud()});const timers=await app.page.evaluate(()=>({sync:cloudSyncTimer,playback:cloudPlaybackTimer,retry:cloudRetryTimer,poll:cloudPollTimer,lease:cloudLeaseTimer}));assert.deepEqual(timers,{sync:0,playback:0,retry:0,poll:0,lease:0});await app.close();
    });

    await run('logout immediately aborts sync and stays signed out when server logout fails', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},sync:{restDelay:500},auth:{logoutDelay:300,logoutNetwork:true},autoSync:false});
      await app.page.evaluate(()=>{window.__pendingSync=runCloudSync({manual:true})});await app.page.waitForFunction(()=>!!cloudSyncAbortController);
      const immediate=await app.page.evaluate(({sessionKey,leaseKey})=>{const controller=cloudSyncAbortController;window.__pendingLogout=signOutCloud();return {aborted:controller.signal.aborted,session:localStorage.getItem(sessionKey),lease:localStorage.getItem(leaseKey),timers:[cloudSyncTimer,cloudPlaybackTimer,cloudRetryTimer,cloudPollTimer,cloudLeaseTimer]}} ,{sessionKey:SESSION_KEY,leaseKey:'watchlist_supabase_sync_lease'});
      assert.equal(immediate.aborted,true);assert.equal(immediate.session,null);assert.equal(immediate.lease,null);assert.deepEqual(immediate.timers,[0,0,0,0,0]);await app.page.waitForTimeout(650);assert.equal(app.counters.rpc,0);assert.equal(await app.page.evaluate(key=>localStorage.getItem(key),SESSION_KEY),null);await app.close({expectedConsoleErrors:[/ERR_FAILED/]});
    });

    await run('logout during delayed expired-session refresh cannot resurrect session', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),expired=session(USERS.normal,'expired');expired.expires_at=Math.floor(Date.now()/1000)-60;
      const app=await openApp({stateRaw:JSON.stringify(base),normalSession:expired,syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},auth:{refreshDelay:350},autoSync:false});
      await app.page.evaluate(()=>{window.__refreshingSync=runCloudSync({manual:true})});await app.page.waitForFunction(()=>cloudSyncAbortController&&cloudSyncBusy);while(app.counters.refresh<1)await app.page.waitForTimeout(10);
      await app.page.evaluate(()=>signOutCloud());await app.page.waitForTimeout(500);const result=await app.page.evaluate(({sessionKey,leaseKey})=>({session:cloudSession,stored:localStorage.getItem(sessionKey),lease:localStorage.getItem(leaseKey),timers:[cloudSyncTimer,cloudPlaybackTimer,cloudRetryTimer,cloudPollTimer,cloudLeaseTimer]}),{sessionKey:SESSION_KEY,leaseKey:'watchlist_supabase_sync_lease'});
      assert.equal(result.session,null);assert.equal(result.stored,null);assert.equal(result.lease,null);assert.deepEqual(result.timers,[0,0,0,0,0]);assert.equal(app.counters.rest,0);assert.equal(app.counters.rpc,0);await app.page.waitForTimeout(250);assert.equal(await app.page.evaluate(key=>localStorage.getItem(key),SESSION_KEY),null);await app.close({expectedConsoleErrors:[/ERR_FAILED|ERR_ABORTED/]});
    });

    await run('expired auth survives a transient refresh failure and concurrent retries share one rotation',async()=>{
      const expired=session(USERS.normal,'expired');expired.expires_at=Math.floor(Date.now()/1000)-60;
      const app=await openApp({autoSync:false});
      try{
        const result=await app.page.evaluate(async ({expired,fresh})=>{
          let requests=0;
          authRequest=async()=>{requests++;throw Object.assign(new Error('Unavailable'),{status:503})};
          cloudSession=expired;localStorage.setItem(CLOUD_SESSION_KEY,JSON.stringify(expired));
          await ensureCloudSession().catch(()=>{});
          const retained=loadCloudSession()?.refresh_token;
          let finish;
          authRequest=()=>{requests++;return new Promise(resolve=>{finish=resolve})};
          const abort=new AbortController(),first=ensureCloudSession({signal:abort.signal}),second=ensureCloudSession();
          abort.abort();finish(fresh);
          return {retained,requests,callers:(await Promise.all([first,second])).map(value=>value?.access_token||null),stored:loadCloudSession()?.refresh_token};
        },{expired,fresh:session(USERS.normal,'rotated')});
        assert.deepEqual(result,{retained:'expired-refresh',requests:2,callers:[null,'rotated-access'],stored:'rotated-refresh'});
      }finally{await app.close()}
    });

    await run('foreign-user sync metadata is ignored conservatively', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base));local.notes.movie='local';const foreign=syncMeta(base,7,'another-user'),app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:foreign,cloudRecord:{state:base,revision:7,updated_at:new Date().toISOString()},autoSync:false});await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,0);assert.match(await app.page.locator('#modal').innerText(),/Первая синхронизация/);await app.close();
    });

    await run('undo cloud pull stays dirty and pushes instead of downloading again', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),remote=JSON.parse(JSON.stringify(base));remote.notes.movie='cloud';const app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:remote,revision:2,updated_at:new Date().toISOString()},autoSync:false});await app.page.evaluate(()=>runCloudSync({manual:true}));await app.page.evaluate(()=>{window.confirm=()=>true;undoLastCloudPull()});await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,1);assert.equal(app.cloud.record.state.notes.movie,undefined);await app.close();
    });

    await run('three-way resolver is conservative for equal, playback, scalar and delete/edit cases', async () => {
      const app=await openApp({autoSync:false}),result=await app.page.evaluate(()=>{
        const base={notes:{a:'base'},playbackProgress:{ep:{updatedAt:1,currentTime:10}}};
        const equal=resolveThreeWayState(base,{...base,notes:{a:'same'}},{...base,notes:{a:'same'}});
        const playback=resolveThreeWayState(base,{...base,playbackProgress:{ep:{updatedAt:3,currentTime:30}}},{...base,playbackProgress:{ep:{updatedAt:2,currentTime:20}}});
        const scalar=resolveThreeWayState(base,{...base,notes:{a:'local'}},{...base,notes:{a:'cloud'}});
        const deleted=resolveThreeWayState({addedItems:[{title:'A',year:2020,type:'M',desc:'base'}]}, {addedItems:[]}, {addedItems:[{title:'A',year:2020,type:'M',desc:'edited'}]});
        return {equal:equal.ok,playback:playback.value.playbackProgress.ep.currentTime,scalar:scalar.ok,deleted:deleted.ok};
      });assert.deepEqual(result,{equal:true,playback:30,scalar:false,deleted:false});await app.close();
    });

    await run('automatic conflict resolution performs exactly one controlled CAS', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base)),remote=JSON.parse(JSON.stringify(base));local.notes.a='local';remote.ratings.b=7;const meta=syncMeta(base,1);meta.dirty=true;const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,cloudRecord:{state:remote,revision:2,updated_at:new Date().toISOString()},autoSync:true});await app.page.waitForFunction(()=>loadCloudMeta().dirty===false);await app.page.waitForTimeout(2200);assert.equal(app.counters.rpc,1);assert.equal(await app.page.evaluate(()=>cloudSyncTimer),0);await app.close();
    });

    await run('missing conflict rollback capacity disables automatic merge', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base)),remote=JSON.parse(JSON.stringify(base));local.notes.a='local';remote.ratings.b=7;const meta=syncMeta(base,1);meta.dirty=true;const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,cloudRecord:{state:remote,revision:2,updated_at:new Date().toISOString()},sync:{conflictQuotaFail:true},autoSync:false});await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,0);assert.match(await app.page.locator('#modal').innerText(),/Конфликт/);await app.close();
    });

    await run('cloud, tab and startup origins never schedule a network push', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true});await app.page.waitForTimeout(100);const before=app.counters.rpc;await app.page.evaluate(()=>{saveState({origin:SYNC_ORIGINS.CLOUD});saveState({origin:SYNC_ORIGINS.TAB});saveState({origin:SYNC_ORIGINS.STARTUP});state.tmdbUnresolvedExpanded=true;saveState()});await app.page.waitForTimeout(2200);assert.equal(app.counters.rpc,before);assert.equal(await app.page.evaluate(()=>loadCloudMeta().dirty),false);await app.close();
    });

    await run('confirmed import is dirty only after its final state write', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),autoSync:false});const meta=await app.page.evaluate(()=>{state.notes.imported='yes';saveState({origin:SYNC_ORIGINS.IMPORT,reason:'backup-merge'});return loadCloudMeta()});assert.equal(meta.dirty,true);assert.equal(meta.dirtyKind,'import');assert.equal(meta.dirtyReason,'backup-merge');await app.close();
    });

    await run('ordinary mutations debounce into one upload and playback uses its longer timer', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true});await app.page.waitForTimeout(100);await app.page.evaluate(()=>{state.notes.a='one';saveState();state.ratings.b=8;saveState()});await app.page.waitForTimeout(2500);assert.equal(app.counters.rpc,1);await app.page.evaluate(()=>{state.playbackProgress.test={kind:'movie',identityKey:'test',mediaType:'movie',currentTime:20,duration:100,updatedAt:Date.now(),completed:false};saveState({origin:SYNC_ORIGINS.PLAYBACK,reason:'playback-progress'})});const timerActive=await app.page.evaluate(()=>cloudPlaybackTimer!==0);assert.equal(timerActive,true);await app.page.waitForTimeout(2200);assert.equal(app.counters.rpc,1);await app.close();
    });

    await run('repeated playback saves cannot postpone the first cloud deadline', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true,playbackSyncMs:180});await app.page.waitForTimeout(100);const before=app.counters.rpc;
      const timers=await app.page.evaluate(()=>[20,25,30].map(seconds=>{
        state.playbackProgress.test={kind:'movie',identityKey:'test',mediaType:'movie',currentTime:seconds,duration:100,updatedAt:Date.now(),completed:false};
        saveState({origin:SYNC_ORIGINS.PLAYBACK,reason:'playback-progress'});
        return cloudPlaybackTimer;
      }));
      assert.ok(timers[0]);assert.deepEqual(timers,[timers[0],timers[0],timers[0]]);
      await app.page.waitForFunction(()=>loadCloudMeta().dirty===false);
      assert.equal(app.counters.rpc,before+1);await app.page.waitForTimeout(200);assert.equal(app.counters.rpc,before+1);await app.close();
    });

    await run('clean poll failure followed by remote update retries as pull without RPC', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),remote=JSON.parse(JSON.stringify(base)),meta=syncMeta(base,1),app=await openApp({stateRaw:JSON.stringify(base),syncMetaValue:meta,cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},sync:{readFailures:1},autoSync:true,retrySteps:[500]});await app.page.evaluate(value=>storeCloudSession(value),session(USERS.normal));await app.page.evaluate(()=>runCloudSync({reason:'poll'}));assert.equal(await app.page.evaluate(()=>loadCloudMeta().dirty),false);remote.notes.remote='newer';app.cloud.record={state:remote,revision:2,updated_at:new Date().toISOString(),updated_by:'other-device'};await app.page.evaluate(()=>runCloudSync({reason:'retry'}));assert.equal(await app.page.evaluate(()=>state.notes.remote),'newer');assert.equal(app.counters.rpc,0);assert.equal(await app.page.evaluate(()=>cloudConflictContext),null);assert.equal(await app.page.evaluate(()=>cloudRetryTimer),0);await app.close({expectedConsoleErrors:[/status of 503/]});
    });

    await run('successful sync cancels a stale retry timer', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true,retrySteps:[150]});await app.page.evaluate(value=>storeCloudSession(value),session(USERS.normal));await app.page.evaluate(()=>scheduleCloudRetry(new Error('temporary')));assert.notEqual(await app.page.evaluate(()=>cloudRetryTimer),0);const before=app.counters.rest;await app.page.evaluate(()=>runCloudSync({reason:'online'}));assert.equal(await app.page.evaluate(()=>cloudRetryTimer),0);await app.page.waitForTimeout(250);assert.equal(app.counters.rest,before+1);assert.equal(await app.page.evaluate(()=>loadCloudMeta().retryAttempt),0);await app.close();
    });

    await run('offline mutation remains pending and reconnect retries it', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true});await app.page.waitForTimeout(100);await app.context.setOffline(true);await app.page.evaluate(()=>{state.notes.offline='pending';saveState()});await app.page.waitForTimeout(2200);assert.equal(app.counters.rpc,0);assert.equal(await app.page.evaluate(()=>loadCloudMeta().dirty),true);await app.context.setOffline(false);await app.page.evaluate(()=>window.dispatchEvent(new Event('online')));await app.page.waitForFunction(()=>loadCloudMeta().dirty===false);assert.equal(app.counters.rpc,1);await app.close();
    });

    await run('visibility restore triggers a check while hidden state does not', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true});await app.page.waitForTimeout(100);const before=app.counters.rest;await app.page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'))});await app.page.waitForTimeout(100);assert.equal(app.counters.rest,before);await app.page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'))});await app.page.waitForTimeout(100);assert.ok(app.counters.rest>before);await app.close();
    });

    await run('first sync pulls only an effectively empty local state', async () => {
      const empty=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),remote=JSON.parse(JSON.stringify(empty));remote.notes.a='cloud';const app=await openApp({stateRaw:JSON.stringify(empty),normalSession:session(USERS.normal),cloudRecord:{state:remote,revision:4,updated_at:new Date().toISOString()},autoSync:false});await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(await app.page.evaluate(()=>state.notes.a),'cloud');assert.equal(app.counters.rpc,0);await app.close();
    });

    await run('first sync uploads non-empty local state only when cloud is absent', async () => {
      const local=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE));local.notes.a='local';const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),cloudRecord:null,autoSync:false});await app.page.evaluate(()=>runCloudSync({manual:true}));assert.equal(app.counters.rpc,1);assert.equal(app.counters.rpcBodies[0].p_expected_revision,0);assert.equal(app.cloud.record.state.notes.a,'local');await app.close();
    });

    await run('startup retries a durable pending mutation after reload', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base));local.notes.pending='reload';const meta=syncMeta(base,1);meta.dirty=true;meta.dirtyKind='local-user';const app=await openApp({stateRaw:JSON.stringify(local),normalSession:session(USERS.normal),syncMetaValue:meta,cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:true});await app.page.waitForFunction(()=>loadCloudMeta().dirty===false);assert.equal(app.counters.rpc,1);assert.equal(app.cloud.record.state.notes.pending,'reload');await app.close();
    });

    await run('large-screen sync controls remain focusable without horizontal overflow', async () => {
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),app=await openApp({viewport:{width:1920,height:1080},stateRaw:JSON.stringify(base),normalSession:session(USERS.normal),syncMetaValue:syncMeta(base,1),cloudRecord:{state:base,revision:1,updated_at:new Date().toISOString()},autoSync:false});await app.page.locator('[data-view="profile"]:visible').first().click();await app.page.locator('#cloudSyncNow').focus();assert.equal(await app.page.evaluate(()=>document.activeElement?.id),'cloudSyncNow');const size=await app.page.evaluate(()=>({inner:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(size.scroll<=size.inner+1,JSON.stringify(size));await app.close();
    });

    await run('Continue Watching asks for resume and seeks only after media readiness', async () => {
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>fixtureSeed(fixtureTarget));
      await page.locator('#continueCarousel .continue-open').first().click();
      await chooseUrl(page);
      assert.equal(await page.locator('#playerResume').innerText(),'Продолжить с 0:34');
      assert.equal(await page.locator('media-player').count(),0);
      await page.locator('#playerResume').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),0);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
      const saved=await page.evaluate(()=>{
        fixtureSignal('pause',42);
        return JSON.stringify([localStorage.getItem(STORAGE_KEY),cloudPayload(),makeFullBackup(false)]);
      });
      assert.doesNotMatch(saved,/private-stream|signature=fixture/);
      await app.close();
    });

    await run('restart preserves old progress on failure and retry clears it only on ready', async () => {
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      await page.evaluate(()=>{fixtureSeed(fixtureTarget);openPlaybackSourceSetup(fixtureTarget)});
      await chooseUrl(page);await page.locator('#playerRestart').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>{window.firstSource=activePlayerElement().fixtureSource;fixtureSignal('error')});
      assert.equal(await page.evaluate(()=>resumablePlaybackProgress(fixtureTarget)?.currentTime),34);
      assert.doesNotMatch(await page.locator('#playerStage').innerText(),/private-stream|signature/);
      await page.locator('#playerRetry').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      assert.deepEqual(await page.evaluate(()=>activePlayerElement().fixtureSource),await page.evaluate(()=>firstSource));
      assert.equal(await page.locator('#playerRestart:visible').count(),0);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.deepEqual(await page.evaluate(()=>[activePlayerElement().currentTime,resumablePlaybackProgress(fixtureTarget)]),[0,null]);
      await page.locator('#playerChangeSource').click();await chooseUrl(page,'https://media.example.test/replacement.webm');
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/webm');
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),0);
      assert.match(await page.locator('#playerSubtitle').innerText(),/WebM/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await app.close();
    });

    for(const [mode,position] of [['resume',70],['fresh',45],['restart',50]]){
      await run(`same-target source change restores the current position after ${mode}`,async()=>{
        const app=await playerApp(),{page}=app;
        await page.evaluate(mode=>{
          if(mode!=='fresh')fixtureSeed(fixtureTarget);
          openPlaybackSourceSetup(fixtureTarget);
        },mode);
        await chooseUrl(page);
        if(mode!=='fresh')await page.locator(mode==='resume'?'#playerResume':'#playerRestart').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),mode==='resume'?34:0);
        await page.evaluate(position=>{activePlayerElement().currentTime=position},position);
        await page.locator('#playerChangeSource').click();await chooseUrl(page,'https://media.example.test/replacement.webm');
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/webm');
        assert.equal(await page.locator('#playerResume:visible').count(),0);
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.deepEqual(await page.evaluate(()=>[activePlayerElement().currentTime,playbackProgressForTarget(fixtureTarget)?.currentTime]),[position,position]);
        await app.close();
      });
    }

    await run('Retry before readiness restores the original resume and leaves the old progress intact',async()=>{
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{fixtureSeed(fixtureTarget);openPlaybackSourceSetup(fixtureTarget)});
      await chooseUrl(page);await page.locator('#playerResume').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>fixtureSignal('error'));
      assert.equal(await page.evaluate(()=>playbackProgressForTarget(fixtureTarget).currentTime),34);
      await page.locator('#playerRetry').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
      await app.close();
    });

    for(const duration of [120,NaN])await run(`Retry preserves the checkpoint after a clock reset with duration ${duration}`,async()=>{
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{fixtureSeed(fixtureTarget);openPlaybackSourceSetup(fixtureTarget)});
      await chooseUrl(page);await page.locator('#playerResume').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(duration=>{
        fixtureSignal('can-play');fixtureSignal('timeupdate',55);fixtureSignal('timeupdate',70);
        const media=activePlayerElement();media.duration=duration;media.currentTime=0;
        media.dispatchEvent(new Event('pause'));
        fixtureSignal('error');
      },duration);
      assert.equal(await page.evaluate(()=>playbackProgressForTarget(fixtureTarget).currentTime),70);
      await page.locator('#playerRetry').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),70);
      await app.close();
    });

    await run('an intentional seek to zero is honored by source replacement and Retry',async()=>{
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{fixtureSeed(fixtureTarget);openPlaybackSourceSetup(fixtureTarget)});
      await chooseUrl(page);await page.locator('#playerResume').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>{
        fixtureSignal('can-play');fixtureSignal('timeupdate',70);
        fixtureSignal('seeking',0);fixtureSignal('seeked',0);
      });
      await page.locator('#playerChangeSource').click();await chooseUrl(page,'https://media.example.test/new.webm');
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/webm');
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),0);
      await page.evaluate(()=>{
        fixtureSignal('timeupdate',51);fixtureSignal('seeking',0);fixtureSignal('seeked',0);fixtureSignal('error');
      });
      await page.locator('#playerRetry').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),0);
      await app.close();
    });

    await run('episode replacement keeps targets separate and ignores late events from retired media',async()=>{
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>openPlaybackSourceSetup(fixtureEpisode));
      await chooseUrl(page);await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>{fixtureSignal('can-play');activePlayerElement().currentTime=73;window.retiredMedia=activePlayerElement()});
      await page.getByRole('button',{name:'Следующая серия →',exact:true}).click();
      await chooseUrl(page,'https://media.example.test/next.webm');
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/webm');
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),0);
      await page.evaluate(()=>{
        fixtureSignal('timeupdate',46);
        retiredMedia.currentTime=110;
        for(const type of ['can-play','timeupdate','pause','error','ended'])retiredMedia.dispatchEvent(new Event(type));
        fixtureSignal('error');
      });
      await page.locator('#playerRetry').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.deepEqual(await page.evaluate(()=>[activePlayerElement().currentTime,activePlaybackTarget.episodeNumber,playbackProgressForTarget(fixtureEpisode).currentTime]),[46,3,73]);
      await app.close();
    });

    await run('replacement clamps recovery to the new duration and reset clears cached recovery',async()=>{
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));
      await chooseUrl(page);await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('timeupdate',70)});
      await page.locator('#playerChangeSource').click();await chooseUrl(page,'https://media.example.test/short.webm');
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/webm');
      await page.evaluate(()=>{activePlayerElement().duration=40;fixtureSignal('can-play')});
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),39);
      await page.locator('#playerChangeSource').click();
      page.once('dialog',dialog=>dialog.accept());
      await page.locator('#playerResetProgress').click();
      await page.evaluate(()=>fixtureSignal('pause'));
      await chooseUrl(page,'https://media.example.test/after-reset.mp4');
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='video/mp4');
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.deepEqual(await page.evaluate(()=>[activePlayerElement().currentTime,playbackProgressForTarget(fixtureTarget)]),[0,null]);
      await app.close();
    });

    await run('source drafts are target-scoped, disappear on reload and stay outside snapshots', async () => {
      const app=await playerApp(),{page}=app,url='https://media.example.test/unique-stream.m3u8?credential=fixture';
      await page.evaluate(()=>openPlaybackSourceSetup(fixtureEpisode));
      await selectSourceTab(page,'url');
      await page.locator('#playbackUrl').fill(url);await page.locator('#playbackFormat').selectOption('hls');
      await page.locator('#modalBack').click();
      await page.evaluate(()=>openPlaybackSourceSetup(fixtureEpisode));
      assert.equal(await page.locator('#playbackUrl').inputValue(),url);
      assert.equal(await page.locator('#playbackFormat').inputValue(),'hls');
      await page.evaluate(()=>openPlaybackSourceSetup({...fixtureEpisode,episodeNumber:3}));
      assert.equal(await page.locator('#playbackUrl').inputValue(),'');
      const snapshots=await page.evaluate(()=>{
        storeConflictEnvelope({base:state,local:state,cloud:state});
        return JSON.stringify([localStorage.getItem(STORAGE_KEY),localStorage.getItem(CLOUD_CONFLICT_KEY),cloudPayload(),makeFullBackup(false),sessionStorage,state]);
      });
      assert.ok(!snapshots.includes(url));assert.ok(!snapshots.includes('unique-stream'));
      await page.reload();
      await page.evaluate(()=>openPlaybackSourceSetup({kind:'episode',identityKey:'tmdb:tv:8',tmdbId:'8',mediaType:'tv',title:'Fixture series',seasonNumber:1,episodeNumber:1}));
      assert.equal(await page.locator('#playbackUrl').inputValue(),'');
      await app.close();
    });

    await run('episode badges, current state and neighbors use per-episode progress and TMDB ordering', async () => {
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      const neighbors=await page.evaluate(async()=>{
        const third={...fixtureEpisode,episodeNumber:3},last={...fixtureEpisode,seasonNumber:2};
        fixtureSeed(fixtureEpisode);fixtureSeed(third,120,true);
        const results=await Promise.all([previousEpisodeTarget(fixtureEpisode),nextEpisodeTarget(fixtureEpisode),nextEpisodeTarget(third),previousEpisodeTarget(last),nextEpisodeTarget(last)]);
        openPlaybackSourceSetup(fixtureEpisode);
        return results.map(target=>target&&episodeCode(target.seasonNumber,target.episodeNumber));
      });
      assert.deepEqual(neighbors,[null,'S01E03','S02E01','S01E03',null]);
      await chooseUrl(page);await page.locator('#playerResume').click();
      const current=page.locator('#playerPanelEpisodes [data-episode="1"]');
      await current.waitFor();assert.equal(await current.getAttribute('aria-current'),'true');
      assert.match(await current.innerText(),/Продолжить · 0:34/);
      assert.match(await page.locator('#playerPanelEpisodes [data-episode="3"]').innerText(),/✓ Просмотрено/);
      assert.equal(await page.locator('#playerPanelSeasons [data-season="0"]').count(),0);
      await page.getByRole('button',{name:'Следующая серия →',exact:true}).click();
      assert.match(await page.locator('#playbackSetupTarget').innerText(),/S01E03 · Third/);
      assert.equal(await page.locator('#playbackUrl').inputValue(),'');
      await app.close();
    });

    await run('episode ended prompts once, opens the next target and handles the last episode', async () => {
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>openPlaybackSourceSetup(fixtureEpisode));await chooseUrl(page);
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('ended',120);fixtureSignal('ended',120)});
      await page.locator('#playerCompletionPrimary').waitFor();
      assert.equal(await page.locator('.player-next-prompt').count(),1);
      await page.locator('#playerCompletionPrimary').click();
      assert.match(await page.locator('#playbackSetupTarget').innerText(),/S01E03/);
      assert.equal(await page.locator('#playbackUrl').inputValue(),'');
      await page.evaluate(()=>openPlaybackSourceSetup({...fixtureEpisode,seasonNumber:2,episodeTitle:'Final'}));await chooseUrl(page);
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('ended',120)});
      await page.locator('#playerCompletionClose').waitFor();
      assert.match(await page.locator('.player-next-prompt').innerText(),/Последняя серия завершена/);
      assert.equal(await page.locator('#playerCompletionPrimary').count(),0);
      await page.locator('#playerCompletionClose').click();assert.equal(await page.locator('.player-next-prompt').count(),0);
      await app.close();
    });

    await run('movie completion removes Continue Watching and keeps the watched flag independent', async () => {
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{fixtureSeed(fixtureTarget,120,true);openPlaybackSourceSetup(fixtureTarget)});
      await chooseUrl(page);await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      assert.equal(await page.locator('#playerResume:visible').count(),0);
      await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('pause',40)});
      assert.equal(await page.locator('#continueCarousel .continue-open').count(),2);
      await page.evaluate(()=>fixtureSignal('ended',120));
      assert.match(await page.locator('.player-next-prompt').innerText(),/Просмотр завершён/);
      assert.equal(await page.locator('#continueCarousel .continue-open').count(),0);
      assert.deepEqual(await page.evaluate(()=>[playbackProgressForTarget(fixtureTarget).completed,state.watched]),[true,[]]);
      await page.locator('#playerCompletionPrimary').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.deepEqual(await page.evaluate(()=>[activePlayerElement().currentTime,playbackProgressForTarget(fixtureTarget)]),[0,null]);
      await app.close();
    });

    await run('confirmed reset clears only the selected episode and uses playback origin', async () => {
      const app=await playerApp({viewport:{width:1920,height:1080}}),{page}=app;
      await page.evaluate(()=>{
        fixtureSeed(fixtureEpisode);fixtureSeed({...fixtureEpisode,episodeNumber:3});
        window.fixtureOrigins=[];
        const originalSave=saveState;
        saveState=options=>{fixtureOrigins.push(options.origin);return originalSave(options)};
        openPlaybackSourceSetup(fixtureEpisode);
      });
      page.once('dialog',dialog=>dialog.dismiss());
      await page.locator('#playerResetProgress').click();
      assert.equal(await page.evaluate(()=>playbackProgressForTarget(fixtureEpisode)?.currentTime),34);
      page.once('dialog',dialog=>dialog.accept());
      await page.locator('#playerResetProgress').click();
      assert.deepEqual(await page.evaluate(()=>[playbackProgressForTarget(fixtureEpisode),playbackProgressForTarget({...fixtureEpisode,episodeNumber:3})?.currentTime,fixtureOrigins]),[null,34,['playback']]);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await app.close();
    });

    await run('stale source creation, errors and next-episode responses cannot replace the current player', async () => {
      const app=await playerApp(),{page}=app;
      const result=await page.evaluate(async()=>{
        const realCreate=playerBackend.create.bind(playerBackend);
        let resumeOldCreate,oldError,resolveNext;
        const blocked=new Promise(resolve=>{resumeOldCreate=resolve});
        const oldNext=nextEpisodeTarget;
        nextEpisodeTarget=()=>new Promise(resolve=>{resolveNext=resolve});
        playerBackend.create=async(...args)=>{
          if(!oldError){oldError=args[2].onError;await blocked;return false}
          return realCreate(...args);
        };
        const source={kind:'user-url',url:'https://media.example.test/fixture.mp4'};
        const old=startPlayer(fixtureEpisode,source);
        while(!oldError)await Promise.resolve();
        await startPlayer(fixtureEpisode,source);
        fixtureSignal('can-play');fixtureSignal('ended',120);
        const finishOld=resolveNext;
        await startPlayer(fixtureTarget,source);
        const latest=activePlayerElement();
        resumeOldCreate();oldError(new Error('stale'));finishOld({...fixtureEpisode,episodeNumber:3});await old;
        nextEpisodeTarget=oldNext;
        return [latest===activePlayerElement(),!!document.querySelector('.player-next-prompt'),!!document.querySelector('#playerRetry')];
      });
      assert.deepEqual(result,[true,false,false]);await app.close();
    });

    await run('local file uses native media, keeps runtime-only data and revokes each object URL', async () => {
      const app=await openApp({viewport:{width:844,height:390}}),{page}=app;
      await page.evaluate(()=>{
        const target={kind:'movie',identityKey:'tmdb:movie:9',tmdbId:'9',mediaType:'movie',title:'Local fixture'};
        openPlaybackSourceSetup(target);
        window.revoked=[];const revoke=URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL=url=>{revoked.push(url);revoke(url)};
      });
      const samples=8000*15,wave=Buffer.alloc(44+samples,128);
      wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);
      wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
      wave.writeUInt32LE(8000,24);wave.writeUInt32LE(8000,28);wave.writeUInt16LE(1,32);wave.writeUInt16LE(8,34);
      wave.write('data',36);wave.writeUInt32LE(samples,40);
      await selectSourceTab(page,'file');
      await page.locator('#playbackFile').setInputFiles({name:'private-fixture.wav',mimeType:'audio/wav',buffer:wave});
      await page.locator('#playbackOpenFile').click();
      await page.waitForFunction(()=>nativeLocalFileSession?.video.readyState>=3);
      const src=await page.locator('video').getAttribute('src');assert.match(src,/^blob:/);
      await page.locator('.native-local-play').focus();await page.keyboard.press('Space');
      await page.waitForFunction(()=>!nativeLocalFileSession.video.paused);
      await page.keyboard.press('Enter');
      await page.waitForFunction(()=>nativeLocalFileSession.video.paused);
      await page.evaluate(()=>{nativeLocalFileSession.video.currentTime=0;nativeLocalFileSession.frame.requestFullscreen=undefined});
      await page.locator('video').focus();await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('video').evaluate(video=>video.currentTime),5);
      await page.waitForFunction(()=>playbackProgressSession?.checkpoint?.currentTime===5);
      await page.keyboard.press('ArrowLeft');assert.equal(await page.locator('video').evaluate(video=>video.currentTime),0);
      assert.equal(await page.evaluate(()=>playbackProgressSession.checkpoint.currentTime),0);
      await page.keyboard.press('f');await page.locator('.native-local-pseudo-fullscreen').waitFor();
      await page.evaluate(()=>{window.fixturePerformanceNow=performance.now;performance.now=()=>1});
      await page.keyboard.press('Escape');await page.locator('.native-local-pseudo-fullscreen').waitFor({state:'detached'});
      await page.evaluate(()=>{performance.now=window.fixturePerformanceNow;delete window.fixturePerformanceNow});
      await page.locator('#playerChangeSource').focus();await page.keyboard.press('Enter');
      await page.locator('#modal.tv-source-screen').waitFor();
      await selectSourceTab(page,'url');
      await page.locator('#playbackUrl').waitFor();await page.keyboard.press('Escape');
      await page.locator('#modalBg').waitFor({state:'hidden'});
      await page.keyboard.press('Escape');await page.locator('#view-home.active').waitFor();
      assert.deepEqual(await page.evaluate(()=>revoked),[src]);
      assert.deepEqual(await page.evaluate(()=>[nativeLocalFileSession,playbackProgressSession,document.querySelector('#playerStage video')]),[null,null,null]);
      const snapshots=await page.evaluate(()=>JSON.stringify([localStorage.getItem(STORAGE_KEY),cloudPayload(),makeFullBackup(false),state]));
      assert.doesNotMatch(snapshots,/private-fixture|blob:/);
      await app.close();
    });

    await run('home shelves deduplicate across rails and keep each episode progress record', async () => {
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{
        const first={...fixtureEpisode,episodeNumber:1},second={...fixtureEpisode,episodeNumber:3};
        items.push({title:'Series copy',type:'S',tmdb_id:8,year:2024,rating:10});
        items.push({title:'Series alternative title',type:'S',tmdb_id:8,year:2024,rating:9});
        state.pins=items.map(idFor);
        fixtureSeed(first,20);fixtureSeed(second,40);
        state.playbackProgress[playbackProgressKey(first)].updatedAt-=10000;
        renderContinueWatching();
      });
      assert.equal(await page.locator('#continueCarousel .continue-card').count(),1);
      assert.match(await page.locator('#continueCarousel').innerText(),/S01E03/);
      assert.doesNotMatch(await page.locator('#topCarousel').innerText(),/Series copy|alternative/);
      assert.doesNotMatch(await page.locator('#favoritesCarousel').innerText(),/Series copy|alternative/);
      await page.locator('#continueCarousel .continue-reset').click();
      assert.match(await page.locator('#continueCarousel').innerText(),/S01E01/);
      assert.equal(await page.evaluate(()=>Object.keys(state.playbackProgress).length),1);
      await app.close();
    });

    await run('home catalogue playback is scoped to the exact episode and stays out of storage and backups', async () => {
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      const secret='https://media.example.test/episode.m3u8?sig=private-home-catalogue';
      const manifest={name:'home-library.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,sources:[
        {targetKey:'episode|tmdb:tv:8|1|1',url:secret},
        {targetKey:'episode|tmdb:tv:8|1|1',url:secret}
      ]}))};
      await page.evaluate(()=>fixtureSeed(fixtureEpisode));
      await page.locator('#continueCarousel .continue-open').first().click();
      await selectSourceTab(page,'home');
      await page.locator('#homeEngineFile').setInputFiles(manifest);
      await page.locator('#homeEngineOpen').waitFor();
      await page.waitForFunction(()=>!document.querySelector('#homeEngineOpen').disabled);
      assert.equal(await page.locator('#homeEngineSource option').count(),1);
      assert.doesNotMatch(await page.locator('#modal').innerText(),/private-home-catalogue/);
      await page.locator('#homeEngineOpen').click();
      await page.locator('#playerResume').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.type==='application/vnd.apple.mpegurl');
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),34);
      const payload=await page.evaluate(()=>{
        fixtureSignal('pause',60);storeConflictEnvelope({base:state,local:state,cloud:state});
        return JSON.stringify([Object.values(localStorage),Object.values(sessionStorage),cloudPayload(),makeFullBackup(false),location.href]);
      });
      assert.doesNotMatch(payload,/private-home-catalogue|home-library\.json/);
      await page.getByRole('button',{name:'Следующая серия →',exact:true}).click();
      assert.equal(await page.locator('#homeEngineOpen').isDisabled(),true);
      assert.equal(await page.locator('#playbackUrl').inputValue(),'');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.reload();
      assert.equal(await page.evaluate(()=>homeEngineSources.size),0);
      await app.close();
    });

    await run('invalid, expired or replaced catalogue sources leave the manual picker usable', async () => {
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{
        const key=playbackProgressKey(fixtureTarget);
        importHomeEngineCatalogue(JSON.stringify({version:1,sources:[
          {targetKey:key,url:'https://media.example.test/expired.mp4',expiresAt:'2000-01-01T00:00:00Z'},
          {targetKey:key,url:'https://media.example.test/valid.mp4'}
        ]}));
        openPlaybackSourceSetup(fixtureTarget);
      });
      assert.equal(await page.locator('#homeEngineSource option:disabled').count(),1);
      const unsafe={version:1,sources:[{targetKey:'movie|tmdb:movie:7',url:'javascript:alert(1)'}]};
      await selectSourceTab(page,'home');
      await page.locator('#homeEngineFile').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(unsafe))});
      await page.waitForFunction(()=>document.querySelector('#homeEngineStatus').textContent.includes('не загружен'));
      assert.equal(await page.locator('#homeEngineSource option').count(),2);
      await page.evaluate(()=>importHomeEngineCatalogue('{"version":1,"sources":[]}'));
      // Beta 37 proactively disables stale catalogue actions instead of waiting for a click.
      await page.waitForFunction(()=>document.querySelector('#homeEngineOpen')?.disabled&&
        document.querySelector('#homeEngineSource')?.options.length===0);
      assert.equal(await page.locator('#homeEngineOpen').isDisabled(),true);
      assert.equal(await page.locator('#b18SourceCards button').count(),0);
      assert.match(await page.locator('#homeEngineStatus').innerText(),/нет источников в каталоге/);
      await chooseUrl(page,'https://media.example.test/manual.mp4');
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src.endsWith('/manual.mp4'));
      await app.close();
    });

    await run('an expiring catalogue source lets active playback continue and rejects Retry after expiry', async () => {
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{
        const now=Date.now();
        window.fixtureNow=now;
        Date.now=()=>fixtureNow;
        const item={targetKey:playbackProgressKey(fixtureTarget),url:'https://media.example.test/expiring.mp4'};
        const earlier={...item,expiresAt:new Date(now+60000).toISOString()};
        const later={...item,expiresAt:new Date(now+120000).toISOString()};
        for(const sources of [[later,earlier,item],[item,earlier,later]]){
          importHomeEngineCatalogue(JSON.stringify({version:1,sources}));
          if(homeEngineSources.size!==1||[...homeEngineSources.values()][0].expiresAt!==now+60000)throw new Error('Expected inclusive earliest deadline');
        }
        openPlaybackSourceSetup(fixtureTarget);
      });
      await page.locator('#homeEngineOpen').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>{
        fixtureSignal('can-play');fixtureSignal('playing');fixtureSignal('timeupdate',35);
        fixtureNow+=61000;fixtureSignal('timeupdate',50);
      });
      assert.equal(await page.evaluate(()=>playerAttempt.phase),'playing');
      await page.evaluate(()=>fixtureSignal('error'));
      await page.locator('#playerRetry').click();
      await page.waitForFunction(()=>document.querySelector('#playerStage').textContent.includes('Срок действия ссылки истёк'));
      assert.deepEqual(await page.evaluate(()=>[activePlayerElement(),playbackProgressForTarget(fixtureTarget).currentTime]),[null,50]);
      await page.locator('#playerPickAgain').click();assert.equal(await page.locator('#homeEngineOpen').isDisabled(),true);
      await chooseUrl(page);await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
      await page.evaluate(()=>fixtureSignal('can-play'));
      assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),50);
      await app.close();
    });

    await run('home deduplication follows reassigned TMDB identity and keeps focus through rebuild',async()=>{
      const app=await playerApp(),{page}=app;
      const id=await page.evaluate(()=>{
        const library=items.find(item=>item.type==='M'),libraryId=idFor(library);
        state.identities[libraryId]={tmdb_id:7,tmdb_type:'movie'};
        fixtureSeed({...fixtureTarget,libraryId});
        return libraryId;
      });
      await page.locator('#continueCarousel .detail-title').focus();
      await page.evaluate(libraryId=>{
        const alias={title:'New identity alias',type:'M',tmdb_id:21,year:2024,rating:10};
        items.push(alias);state.pins.push(idFor(alias));
        state.identities[libraryId]={tmdb_id:21,tmdb_type:'movie'};
        renderContinueWatching();
      },id);
      assert.equal(await page.locator('#continueCarousel .continue-card').count(),1);
      assert.doesNotMatch(await page.locator('#favoritesCarousel').innerText(),/New identity alias/);
      assert.doesNotMatch(await page.locator('#topCarousel').innerText(),/New identity alias/);
      assert.equal(await page.locator('#continueCarousel .detail-title').evaluate(el=>document.activeElement===el),true);
      await page.keyboard.press('Enter');
      await selectSourceTab(page,'home');
      assert.equal(await page.locator('#homeEngineFile').isVisible(),true);
      await app.close();
    });

    await run('explicit HTTPS Home Engine pairing refreshes in memory without credentials', async()=>{
      const app=await playerApp({viewport:{width:390,height:844}}),{page}=app;
      let calls=0,requestHeaders;
      const endpoint='https://engine.example.test/catalogue.json?code=private-pairing-fixture';
      await page.route('https://engine.example.test/**',async route=>{
        calls++;requestHeaders=await route.request().allHeaders();
        await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({version:1,sources:[
          {targetKey:'movie|tmdb:movie:7',url:`https://media.example.test/cut${calls}.mp4?sig=private-stream-fixture`}
        ]})});
      });
      await page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));
      await selectSourceTab(page,'home');
      await page.locator('#homeEngineAddress').fill('http://engine.example.test/catalogue.json');
      await page.locator('#homeEngineConnect').click();
      assert.match(await page.locator('#homeEngineConnectionStatus').innerText(),/Укажите HTTPS/);
      assert.equal(calls,0);
      await selectSourceTab(page,'home');
      await page.locator('#homeEngineAddress').fill(endpoint);
      await page.locator('#homeEngineConnect').click();
      await page.locator('#homeEngineRefresh').waitFor();
      assert.equal(calls,1);assert.equal(requestHeaders.cookie,undefined);assert.equal(requestHeaders.referer,undefined);
      assert.equal(await page.locator('#homeEngineAddress').inputValue(),'');
      await page.locator('#homeEngineRefresh').click();
      await page.waitForFunction(()=>[...homeEngineSources.values()].some(row=>row.url.includes('/cut2.mp4')));
      const snapshots=await page.evaluate(()=>JSON.stringify([Object.values(localStorage),Object.values(sessionStorage),cloudPayload(),makeFullBackup(false),location.href]));
      assert.doesNotMatch(snapshots,/private-pairing-fixture|private-stream-fixture/);
      await page.locator('#homeEngineOpen').click();
      await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src.includes('/cut2.mp4'));
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await page.reload();
      assert.deepEqual(await page.evaluate(()=>[homeEnginePairedUrl,homeEngineSources.size]),['',0]);
      await app.close();
    });

    await run('oversized and stale pairing responses preserve the previous valid catalogue',async()=>{
      const app=await playerApp(),{page}=app;
      await page.evaluate(()=>{
        importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:playbackProgressKey(fixtureTarget),url:'https://media.example.test/old.mp4'}]}));
        openPlaybackSourceSetup(fixtureTarget);
      });
      await page.route('https://engine.example.test/large',route=>route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:' '.repeat(262145)}));
      await selectSourceTab(page,'home');
      await page.locator('#homeEngineAddress').fill('https://engine.example.test/large');
      await page.locator('#homeEngineConnect').click();
      await page.waitForFunction(()=>document.querySelector('#homeEngineConnectionStatus').textContent.includes('Прежний каталог сохранён'));
      assert.equal(await page.locator('#homeEngineOpen').isEnabled(),true);
      await page.evaluate(()=>{
        const original=window.fetch;
        window.fetch=(url,options)=>String(url).endsWith('/delayed')?new Promise(resolve=>{window.fixturePairResolve=resolve;window.fixturePairSignal=options.signal}):original(url,options);
      });
      await selectSourceTab(page,'home');
      await page.locator('#homeEngineAddress').fill('https://engine.example.test/delayed');
      await page.locator('#homeEngineConnect').click();
      await page.waitForFunction(()=>!!window.fixturePairResolve);
      await page.locator('#modal .close').click();
      await page.waitForFunction(()=>fixturePairSignal.aborted);
      await page.evaluate(()=>fixturePairResolve(new Response('{"version":1,"sources":[]}',{headers:{'Content-Type':'application/json'}})));
      await page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));
      assert.deepEqual(await page.evaluate(()=>[homeEnginePairedUrl,[...homeEngineSources.values()][0]?.url]),['','https://media.example.test/old.mp4']);
      assert.equal(await page.locator('#homeEngineOpen').isEnabled(),true);
      await app.close();
    });

    await run('TV D-pad traverses carousel cards and moves down to the next section', async () => {
      const fixture=JSON.parse(JSON.stringify(STATE_FIXTURE));fixture.pins=['M::Тестовый фильм::2024'];fixture.addedItems=[{title:'Ещё один фильм',year:2022,type:'M',rating:8.4}];const app=await openApp({stateRaw:JSON.stringify(fixture),viewport:{width:1280,height:720}});
      const cards=app.page.locator('#topCarousel .detail-poster');await cards.first().focus();const first=await cards.first().getAttribute('data-id');await app.page.keyboard.press('ArrowRight');const second=await app.page.evaluate(()=>document.activeElement?.dataset?.id);assert.notEqual(second,first);assert.equal(await app.page.evaluate(()=>document.activeElement?.closest('#topCarousel')!==null),true);
      await cards.first().focus();await app.page.keyboard.press('ArrowDown');const downTarget=await app.page.evaluate(()=>({favorites:document.activeElement?.closest('#favoritesCarousel')!==null,id:document.activeElement?.id||'',classes:document.activeElement?.className||'',text:document.activeElement?.textContent?.trim().slice(0,80)||'',container:document.activeElement?.closest('.carousel,.section,.quick-actions,.desktop-side')?.id||document.activeElement?.closest('.carousel,.section,.quick-actions,.desktop-side')?.className||''}));assert.equal(downTarget.favorites,true,JSON.stringify(downTarget));await app.close();
    });

    await run('TV D-pad skips an unavailable card in both directions within the shelf', async()=>{
      const app=await openApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.evaluate(()=>{
          document.documentElement.dataset.watchlistNativeTv='true';window.__watchlist27Installed=true;
          document.querySelector('#view-home').insertAdjacentHTML('beforeend',`<div class="carousel" id="skipTvShelf">
            <article class="media-card"><button id="shelfFirst">First</button></article>
            <article class="media-card" hidden><button>Hidden</button></article>
            <article class="media-card"><button disabled>Disabled</button></article>
            <article class="media-card"><button id="shelfLast">Last</button></article>
          </div>`);
        });
        const tvPatch=fs.readFileSync(path.join(ROOT,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
        assert.equal(await page.evaluate(tvPatch),'installed');
        await page.locator('#shelfFirst').focus();
        await page.keyboard.press('ArrowRight');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'shelfLast');
        await page.keyboard.press('ArrowLeft');
        assert.equal(await page.evaluate(()=>document.activeElement.id),'shelfFirst');
      }finally{await app.close()}
    });

    await run('TV carousel navigation reveals offscreen cards without losing focus', async () => {
      const fixture=JSON.parse(JSON.stringify(STATE_FIXTURE));fixture.addedItems=Array.from({length:14},(_,index)=>({title:`Добавленный ${index}`,year:2000+index,type:'M',rating:7+index/100,desc:'Карточка для D-pad'}));const app=await openApp({stateRaw:JSON.stringify(fixture),viewport:{width:1280,height:720}});
      await app.page.locator('#topCarousel .detail-poster').first().focus();for(let index=0;index<8;index+=1)await app.page.keyboard.press('ArrowRight');const result=await app.page.evaluate(()=>({scroll:document.querySelector('#topCarousel').scrollLeft,inside:document.activeElement?.closest('#topCarousel')!==null,visible:document.activeElement?.getBoundingClientRect().right<=innerWidth+2}));assert.ok(result.scroll>0,JSON.stringify(result));assert.equal(result.inside,true);assert.equal(result.visible,true);await app.close();
    });

    await run('TV Detail Back restores the exact originating card control', async () => {
      const app=await openApp({viewport:{width:1280,height:720}}),trigger=app.page.locator('#topCarousel .detail-poster').first();await trigger.focus();const id=await trigger.getAttribute('data-id');await app.page.keyboard.press('Enter');await app.page.locator('#view-detail.active').waitFor();await app.page.keyboard.press('Escape');await app.page.locator('#view-home.active').waitFor();await app.page.waitForFunction(expected=>document.activeElement?.dataset?.id===expected&&document.activeElement?.classList.contains('detail-poster'),id);const restored=await app.page.evaluate(()=>({id:document.activeElement?.dataset?.id,poster:document.activeElement?.classList.contains('detail-poster')}));assert.deepEqual(restored,{id,poster:true});await app.close();
    });

    await run('TV modal traps spatial focus, skips unavailable controls and restores its trigger', async () => {
      const app=await openApp({viewport:{width:1280,height:720}});await app.page.locator('[data-view="profile"]:visible').first().click();const trigger=app.page.locator('#profileAbout');await trigger.focus();await app.page.evaluate(()=>openModal('<div class="action-sheet"><button class="primary" id="tvFirst">Первый</button><button id="tvDisabled" disabled>Недоступен</button><button id="tvHidden" class="hidden">Скрыт</button><button id="tvSecond">Второй</button></div>'));await app.page.locator('#tvFirst').focus();await app.page.keyboard.press('ArrowDown');assert.equal(await app.page.evaluate(()=>document.activeElement?.id),'tvSecond');assert.equal(await app.page.evaluate(()=>document.querySelector('#modal').contains(document.activeElement)),true);await app.page.keyboard.press('Escape');await app.page.waitForFunction(()=>document.activeElement?.id==='profileAbout');
      await app.page.evaluate(()=>openModal('<button id="protectedControl">Защищено</button>',{dismissible:false}));await app.page.locator('#protectedControl').focus();await app.page.keyboard.press('Escape');assert.equal(await app.page.locator('#modalBg').evaluate(node=>node.classList.contains('hidden')),false);await app.page.evaluate(()=>closeModal({force:true,route:false}));await app.close();
    });

    await run('TV global navigation follows the visible desktop rail in both directions', async () => {
      const app=await openApp({viewport:{width:1920,height:1080}}),home=app.page.locator('.desktop-side [data-view="home"]');await home.focus();const down=[{view:'list'},{id:'deskAdd'},{view:'search'},{view:'profile'}];for(const expected of down){await app.page.keyboard.press('ArrowDown');const actual=await app.page.evaluate(()=>({view:document.activeElement?.dataset?.view||'',id:document.activeElement?.id||'',desktop:!!document.activeElement?.closest('.desktop-side')}));assert.equal(actual.desktop,true);if(expected.view)assert.equal(actual.view,expected.view);if(expected.id)assert.equal(actual.id,expected.id)}
      const up=[{view:'search'},{id:'deskAdd'},{view:'list'},{view:'home'}];for(const expected of up){await app.page.keyboard.press('ArrowUp');const actual=await app.page.evaluate(()=>({view:document.activeElement?.dataset?.view||'',id:document.activeElement?.id||'',desktop:!!document.activeElement?.closest('.desktop-side')}));assert.equal(actual.desktop,true);if(expected.view)assert.equal(actual.view,expected.view);if(expected.id)assert.equal(actual.id,expected.id)}
      await app.page.locator('#topCarousel .detail-poster').first().focus();await app.page.keyboard.press('ArrowLeft');assert.equal(await app.page.evaluate(()=>document.activeElement?.closest('.desktop-side')?.querySelector('[data-view="home"]')===document.activeElement),true);await app.page.keyboard.press('ArrowDown');await app.page.keyboard.press('Enter');await app.page.locator('#view-list.active').waitFor();await app.page.waitForFunction(()=>document.activeElement?.id==='listSearch');await app.page.locator('#listSearch').fill('abc');await app.page.locator('#listSearch').press('ArrowLeft');assert.equal(await app.page.evaluate(()=>document.activeElement?.id),'listSearch');await app.close();
    });

    await run('TV modal autofocus follows keyboard modality and ignores unavailable controls', async () => {
      const app=await openApp({viewport:{width:1280,height:720}}),tonight=app.page.locator('#tonightAction');await tonight.click();await app.page.locator('#modalBg:not(.hidden)').waitFor();assert.equal(await app.page.evaluate(()=>document.querySelector('#modal').contains(document.activeElement)),false);await app.page.locator('#modal .close').click();
      await tonight.focus();await app.page.keyboard.press('Enter');await app.page.waitForFunction(()=>document.querySelector('#modal')?.contains(document.activeElement));assert.equal(await app.page.evaluate(()=>document.querySelector('#modal').contains(document.activeElement)),true);await app.page.keyboard.press('Escape');
      await app.page.evaluate(()=>{tvKeyboardMode=true;openModal('<button id="hiddenAuto" class="hidden" autofocus>Скрыт</button><button id="disabledAuto" autofocus disabled>Недоступен</button><button id="visibleAuto" class="primary">Доступен</button>')});await app.page.waitForFunction(()=>document.activeElement?.id==='visibleAuto');assert.equal(await app.page.evaluate(()=>document.activeElement?.id),'visibleAuto');await app.page.evaluate(()=>closeModal({route:false}));await app.close();
    });

    await run('TV dialogs cancel stale autofocus and restore rebuilt opener focus',async()=>{
      const app=await openApp({viewport:{width:1280,height:720}}),{page}=app;
      try{
        await page.locator('#b16PickBtn').focus();
        await page.keyboard.press('Tab');
        await page.evaluate(()=>{
          document.getElementById('b16PickBtn').focus();
          openModal('<h2>Remote test</h2><button type="button">Remote control</button>');
          document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'touch'}));
          openModal('<h2>Pointer test</h2><button id="pointerFixture" type="button">Pointer control</button>');
        });
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        assert.equal(await page.evaluate(()=>document.querySelector('#modal').contains(document.activeElement)),false);
        await page.evaluate(()=>{
          const prior=document.getElementById('b16PickBtn');
          prior.replaceWith(prior.cloneNode(true));
        });
        await page.getByRole('button',{name:'Закрыть',exact:true}).click();
        await page.waitForFunction(()=>document.activeElement?.id==='b16PickBtn');
        assert.equal(await page.evaluate(()=>document.querySelector('main').inert),false);
      }finally{await app.close()}
    });

    await run('TV large-screen layouts keep strong focus and avoid horizontal overflow', async () => {
      for(const viewport of [{width:1280,height:720},{width:1920,height:1080}]){const app=await openApp({viewport});const target=app.page.locator('#topCarousel .detail-poster').first();await target.focus();const result=await app.page.evaluate(()=>({inner:innerWidth,scroll:document.documentElement.scrollWidth,outline:getComputedStyle(document.activeElement).outlineWidth,nav:getComputedStyle(document.querySelector('.desktop-side')).display}));assert.ok(result.scroll<=result.inner+1,JSON.stringify({viewport,result}));assert.equal(result.outline,'4px');assert.equal(result.nav,'flex');await app.close()}
    });

    await run('compatibility redirect preserves query and hash', async () => {
      const app = await openApp({pathName: '/v6-beta15.html?probe=1#search'});await app.page.waitForFunction(() => location.pathname === '/' && location.search === '?probe=1' && location.hash === '#search');await app.page.locator('#view-search.active').waitFor();await app.close();
    });

    await run('account pairing requires consent, encrypts the locator, and connects via a one-use QR link',async()=>{
      const sender=await playerApp({normalSession:session(USERS.normal),autoSync:false,viewport:{width:390,height:844}});
      const endpoint='https://engine.example.test/home?access=private-pairing-locator';
      const media='https://media.example.test/cut.mp4?sig=private-pairing-media';
      let offer=null,creates=0,redeems=0,engineCalls=0;
      const mockOffers=async page=>page.route('https://'+SUPABASE_HOST+'/rest/v1/watchlist_home_invites?*',async route=>{
        const request=route.request();
        assert.equal(request.headers().authorization,'Bearer '+session(USERS.normal).access_token);
        let rows=[];
        if(request.method()==='POST'){
          creates++;
          offer={...request.postDataJSON(),expires_at:new Date(Date.now()+300000).toISOString()};
          rows=[{expires_at:offer.expires_at}];
        }else if(request.method()==='DELETE'){
          redeems++;
          if(offer){assert.equal(new URL(request.url()).searchParams.get('id'),'eq.'+offer.id);rows=[offer];offer=null}
        }else if(offer)rows=[{expires_at:offer.expires_at}];
        await route.fulfill({json:rows});
      });
      const mockEngine=async page=>page.route(endpoint,async route=>{
        engineCalls++;
        await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{version:1,sources:[{targetKey:'movie|tmdb:movie:7',url:media}]}});
      });
      await mockOffers(sender.page);await mockEngine(sender.page);
      await sender.page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));
      await selectSourceTab(sender.page,'home');
      await sender.page.locator('#homeEngineAddress').fill(endpoint);
      await sender.page.locator('#homeEngineConnect').click();
      await sender.page.locator('#homeEngineRefresh').waitFor();
      await sender.page.locator('#homeEngineAccountPairing').click();
      assert.equal(creates,0);
      await capturePairingQr(sender.page);
      await sender.page.locator('#homeInviteCreate').click();
      await sender.page.locator('#homeInviteQr canvas').waitFor();
      const code=await sender.page.locator('#homeInviteCode').inputValue();
      assert.match(code,/^[A-Za-z0-9_-]{43}$/);
      assert.notEqual(offer.id,code);
      assert.doesNotMatch(JSON.stringify(offer),/private-pairing|https:/);
      assert.deepEqual(Object.keys(offer).sort(),['ciphertext','expires_at','id','iv']);
      assert.equal(await sender.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);

      const qrPayload=new URL(await sender.page.evaluate(()=>window.fixtureQrPayload));
      assert.equal(qrPayload.origin,origin);
      assert.equal(qrPayload.hash,'#home-pair/'+code);
      const receiver=await openApp({pathName:qrPayload.pathname+qrPayload.hash,normalSession:session(USERS.normal),autoSync:false});
      await mockOffers(receiver.page);await mockEngine(receiver.page);
      await receiver.page.locator('#homeInviteInput').waitFor();
      assert.equal(new URL(receiver.page.url()).hash,'#home');
      assert.equal(await receiver.page.locator('#homeInviteInput').inputValue(),code);
      assert.equal(redeems,0);
      assert.equal(engineCalls,1);
      await receiver.page.locator('#homeInviteList').click();
      await receiver.page.getByText(/Есть ожидающее подключение/).waitFor();
      await receiver.page.locator('#homeInviteAccept').click();
      await receiver.page.getByText('Домашний каталог подключён на время вкладки.').waitFor();
      assert.equal(engineCalls,2);
      assert.deepEqual(await receiver.page.evaluate(()=>[homeEnginePairedUrl,[...homeEngineSources.values()][0]?.url]),[endpoint,media]);
      const snapshot=await receiver.page.evaluate(()=>JSON.stringify([Object.values(localStorage),Object.values(sessionStorage),cloudPayload(),makeFullBackup(false),history.state,location.href]));
      assert.doesNotMatch(snapshot,/private-pairing/);
      assert.equal(snapshot.includes(code),false);
      await receiver.page.locator('#homeInviteInput').fill(code);
      await receiver.page.locator('#homeInviteAccept').click();
      await receiver.page.getByText(/Код истёк, уже использован/).waitFor();
      assert.equal(engineCalls,2);
      await receiver.page.locator('#homeInviteDisconnect').click();
      assert.deepEqual(await receiver.page.evaluate(()=>[homeEnginePairedUrl,homeEngineSources.size]),['',0]);
      await receiver.close();await sender.close();
    });

    await run('pairing revocation and cancelled redemption do not change the catalogue',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      let revoked=false;
      await page.route('https://'+SUPABASE_HOST+'/rest/v1/watchlist_home_invites?owner_id=*&select=id',async route=>{
        revoked=route.request().method()==='DELETE';await route.fulfill({json:[]});
      });
      await page.locator('[data-view="profile"]:visible').first().click();
      await page.locator('#profileHomePairing').focus();
      await page.keyboard.press('Enter');
      await page.locator('#homeInviteRevoke').click();
      await page.getByText('Ожидающие коды отозваны.').waitFor();
      assert.equal(revoked,true);
      const code='A'.repeat(43);
      await page.evaluate(()=>{
        const original=window.fetch;
        window.fetch=(url,options)=>String(url).includes('watchlist_home_invites?id=eq.')?new Promise(resolve=>{
          window.fixtureInviteResolve=resolve;window.fixtureInviteSignal=options.signal;
        }):original(url,options);
      });
      await page.locator('#homeInviteInput').fill(code);
      await page.locator('#homeInviteAccept').click();
      await page.waitForFunction(()=>!!window.fixtureInviteResolve);
      await page.locator('#modal .close').click();
      await page.waitForFunction(()=>fixtureInviteSignal.aborted);
      await page.evaluate(()=>fixtureInviteResolve(new Response('[]')));
      assert.deepEqual(await page.evaluate(()=>[homeEnginePairedUrl,homeEngineSources.size]),['',0]);
      await app.close();
    });

    await run('signed-out pairing link is scrubbed and leaves the manual source picker available',async()=>{
      const app=await playerApp({pathName:'/#home-pair/'+'A'.repeat(43)});
      await app.page.getByText(/Для подключения через аккаунт нужен вход/).waitFor();
      assert.equal(new URL(app.page.url()).hash,'#home');
      assert.equal(await app.page.locator('#homeInviteAccept').isEnabled(),false);
      await app.page.locator('#modal .close').click();
      await app.page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));
      assert.equal(await app.page.locator('#homeEngineConnect').isEnabled(),true);
      await selectSourceTab(app.page,'home');
      assert.equal(await app.page.locator('#homeEngineFile').isVisible(),true);
      await app.close();
    });

    await run('TV QR connects a phone-approved catalogue and plays it without entering a code on TV',async()=>{
      const normal=session(USERS.normal),tv=await playerApp({normalSession:normal,autoSync:false,viewport:{width:1920,height:1080}});
      const endpoint='https://engine.example.test/tv?access=private-tv-locator',media='https://media.example.test/tv.mp4';
      let invite=null,posts=0,approvals=0,redemptions=0,connections=0;
      const database=async page=>page.route('https://'+SUPABASE_HOST+'/rest/v1/watchlist_home_invites?*',async route=>{
        const request=route.request(),params=new URL(request.url()).searchParams;
        assert.equal(request.headers().authorization,'Bearer '+normal.access_token);
        let rows=[];
        if(request.method()==='POST'){
          posts++;
          invite={...request.postDataJSON(),expires_at:new Date(Date.now()+300000).toISOString()};
          assert.equal(invite.awaiting_sender,true);
          assert.equal(invite.ciphertext,'A'.repeat(22));
          rows=[{expires_at:invite.expires_at}];
        }else if(invite&&params.get('id')==='eq.'+invite.id){
          if(request.method()==='PATCH'&&invite.awaiting_sender){
            approvals++;
            assert.doesNotMatch(JSON.stringify(request.postDataJSON()),/engine\.example|private-tv/);
            Object.assign(invite,request.postDataJSON());rows=[{id:invite.id}];
          }else if(request.method()==='GET'&&!invite.awaiting_sender)rows=[{id:invite.id}];
          else if(request.method()==='DELETE'&&!invite.awaiting_sender){
            redemptions++;rows=[invite];invite=null;
          }
        }
        await route.fulfill({json:rows});
      });
      await database(tv.page);await capturePairingQr(tv.page);
      await tv.page.route(endpoint,async route=>{
        connections++;
        await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{version:1,sources:[{targetKey:'movie|tmdb:movie:7',url:media}]}});
      });
      await tv.page.locator('[data-view="profile"]:visible').first().click();
      await tv.page.locator('#profileHomePairing').focus();await tv.page.keyboard.press('Enter');
      assert.equal(await tv.page.evaluate(()=>document.activeElement.id),'homeInviteTv');
      await tv.page.keyboard.press('ArrowDown');assert.equal(await tv.page.evaluate(()=>document.activeElement.id),'homeInviteList');
      await tv.page.keyboard.press('ArrowUp');await tv.page.keyboard.press('Enter');
      await tv.page.locator('#homeInviteQr canvas').waitFor();
      assert.equal(posts,1);assert.equal(redemptions,0);
      await tv.page.waitForFunction(()=>document.activeElement.id==='homeInviteTvCancel');
      const link=new URL(await tv.page.evaluate(()=>fixtureQrPayload));
      assert.match(link.hash,/^#home-send\/[A-Za-z0-9_-]{43}$/);
      assert.notEqual(link.hash.split('/')[1],invite.id);
      const phone=await openApp({normalSession:normal,autoSync:false,pathName:link.pathname+link.hash,viewport:{width:390,height:844}});
      await database(phone.page);
      assert.equal(new URL(phone.page.url()).hash,'#home');
      assert.equal(await phone.page.locator('#homeInvitePhoneApprove').isVisible(),true);
      assert.equal(approvals,0);
      await phone.page.locator('#homeInvitePhoneUrl').fill(endpoint);
      await phone.page.locator('#homeInvitePhoneApprove').click();
      await phone.page.getByText(/Передача разрешена/).waitFor();
      assert.equal(approvals,1);
      await tv.page.waitForFunction(()=>document.activeElement.id==='homeInviteTvAccept');
      assert.equal(connections,0);
      await tv.page.keyboard.press('Enter');
      await tv.page.getByText('Домашний каталог подключён на время вкладки.').waitFor();
      assert.equal(redemptions,1);assert.equal(connections,1);
      assert.equal(await tv.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      assert.equal(await phone.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await tv.page.evaluate(()=>openPlaybackSourceSetup(fixtureTarget));
      await tv.page.locator('#homeEngineOpen').click();
      await tv.page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src==='https://media.example.test/tv.mp4');
      await tv.close();await phone.close();
    });

    await run('account switch during phone approval aborts the old request and scrubs pending data',async()=>{
      const code='A'.repeat(43),app=await openApp({normalSession:session(USERS.normal),autoSync:false,pathName:'/#home-send/'+code}),{page}=app;
      await page.evaluate(()=>{
        const original=window.fetch;
        window.fetch=(url,options)=>options?.method==='PATCH'&&String(url).includes('watchlist_home_invites')?new Promise(resolve=>{
          window.fixtureOldApproval=resolve;window.fixtureOldApprovalSignal=options.signal;
        }):original(url,options);
      });
      await page.locator('#homeInvitePhoneUrl').fill('https://engine.example.test/distinct');
      await page.locator('#homeInvitePhoneApprove').click();
      await page.waitForFunction(()=>!!window.fixtureOldApproval);
      await page.evaluate(({other,normal})=>{
        storeCloudSession(other);storeCloudSession(normal);
        fixtureOldApproval(new Response('[{"id":"stale"}]'));
      },{other:session(USERS.existing),normal:session(USERS.normal)});
      assert.equal(await page.evaluate(()=>fixtureOldApprovalSignal.aborted),true);
      assert.equal(await page.locator('#homeInvitePhoneUrl').inputValue(),'');
      assert.equal(await page.locator('#homeInvitePhoneApprove').isDisabled(),true);
      assert.match(await page.locator('#homeInviteStatus').innerText(),/Сессия изменилась/);
      await page.reload();
      assert.equal(new URL(page.url()).hash,'#home');
      assert.equal(await page.locator('#homeInvitePhoneApprove').isVisible(),false);
      assert.equal(await page.evaluate(()=>cloudSession.user.id),USERS.normal.id);
      await app.close();
    });

    await run('TV expires a pending QR locally before polling and can start again',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      let creates=0,reads=0;
      await page.route('https://'+SUPABASE_HOST+'/rest/v1/watchlist_home_invites?*',async route=>{
        if(route.request().method()==='POST'){
          creates++;
          await route.fulfill({json:[{expires_at:new Date(Date.now()+900).toISOString()}]});
        }else{reads++;await route.fulfill({json:[]})}
      });
      await page.locator('[data-view="profile"]:visible').first().click();
      await page.locator('#profileHomePairing').click();
      await page.locator('#homeInviteTv').click();
      await page.getByText(/Срок запроса истёк/).waitFor();
      assert.equal(await page.locator('#homeInviteQr canvas').count(),0);
      assert.equal(await page.locator('#homeInviteTvAccept').isVisible(),false);
      assert.equal(await page.locator('#homeInviteTv').isEnabled(),true);
      await page.locator('#homeInviteTv').click();
      await page.locator('#homeInviteTvCancel').waitFor();
      assert.equal(creates,2);assert.equal(reads,0);
      await app.close();
    });

    await run('authenticated TMDB details, library and backup round-trip feed the same cloud snapshot',async()=>{
      const app=await playerApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      const calls=[];
      await page.route('https://'+SUPABASE_HOST+'/functions/v1/tmdb',async route=>{
        const request=route.request(),body=request.postDataJSON();
        assert.equal(request.headers().authorization,'Bearer '+session(USERS.normal).access_token);
        calls.push(body.operation);
        const movie={id:7,media_type:'movie',title:'Тест импорта TMDB',release_date:'2024-01-01',vote_average:8};
        await route.fulfill({json:body.operation==='search/multi'?{results:[movie]}:
          body.operation==='tv/season/details'?{episodes:[{episode_number:1,name:'Пилот'}]}:movie});
      });
      const result=await page.evaluate(async()=>{
        const results=await tmdbSearch('Тест импорта');
        const button=document.createElement('button');
        const rejected=await addTmdbSelection('movie',results.results[0].id,button,{closeOnSuccess:false});
        if(rejected!==false)throw new Error('Detached add button must be rejected');
        document.body.append(button);
        let added;
        try{added=await addTmdbSelection('movie',results.results[0].id,button,{closeOnSuccess:false});}
        finally{button.remove();}
        const season=await tmdbSeasonDetails(8,1);
        fixtureSeed(fixtureTarget,42);
        return {added,season,backup:makeFullBackup(false)};
      });
      assert.equal(result.added,true);
      assert.equal(result.season.episodes[0].name,'Пилот');
      assert.deepEqual(calls,['search/multi','movie/details','tv/season/details']);
      assert.equal(result.backup.state.addedItems[0].tmdb_id,7);
      assert.equal('tmdbToken' in result.backup,false);
      await page.evaluate(()=>{state.addedItems=[];state.playbackProgress={};saveState();rebuild();openDataPanel()});
      await page.locator('#backupFileInput').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(result.backup))});
      await page.locator('#mergeBackupData').click();
      await page.getByText('Резервная копия объединено').waitFor();
      assert.equal(await page.evaluate(()=>state.addedItems[0].tmdb_id),7);
      assert.equal(await page.evaluate(()=>playbackProgressForTarget(fixtureTarget).currentTime),42);
      await page.evaluate(()=>runCloudSync({manual:true}));
      assert.equal(app.counters.rpc,1);
      assert.equal(app.cloud.record.state.addedItems[0].tmdb_id,7);
      assert.equal(app.cloud.record.state.playbackProgress['movie|tmdb:movie:7'].currentTime,42);
      assert.doesNotMatch(JSON.stringify(app.cloud.record),/fixture-tmdb-token|fresh-access/);
      await app.close();
    });

    await run('TMDB catalog scopes requests, removes known titles, ignores stale responses and caches pages',async()=>{
      const app=await openApp({pathName:'/#search',normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      const calls=[];
      try{
        await page.route('https://'+SUPABASE_HOST+'/functions/v1/tmdb',async route=>{
          const body=route.request().postDataJSON();
          if(body.operation!=='catalog/list'){await route.fulfill({json:{id:612,name:'Series fixture'}});return}
          calls.push(body);
          if(body.media==='movie'&&body.list==='trending')await new Promise(resolve=>setTimeout(resolve,400));
          const results=body.media==='tv'?[{id:612,name:'Series fixture'}]:[
            {id:611,title:'Movie fixture '+body.page},{id:611,title:'Duplicate'},{id:613,title:'Adult',adult:true}];
          try{await route.fulfill({json:{total_pages:2,results}})}catch(error){if(!/abort|closed/i.test(error.message))throw error}
        });
        await page.locator('#catalogDiscovery').click();
        const results=page.locator('#catalogDiscoveryResults');
        await results.getByRole('button',{name:'Movie fixture 1'}).waitFor();
        const cards=results.locator('.b23-discovery-row');
        assert.equal(await cards.count(),1);
        assert.equal(await cards.getByRole('button',{name:'Movie fixture 1',exact:true}).count(),1);
        assert.equal(await cards.getByRole('button',{name:'В список',exact:true}).count(),1);
        assert.equal(await cards.getByRole('button',{name:'В очередь',exact:true}).count(),1);
        await page.locator('#catalogDiscoveryNext').click();
        await results.getByRole('button',{name:'Movie fixture 2'}).waitFor();
        await page.locator('#catalogDiscoveryPrevious').click();
        await results.getByRole('button',{name:'Movie fixture 1'}).waitFor();
        assert.equal(calls.filter(req=>req.media==='movie'&&req.page===1).length,1);
        await page.locator('#catalogDiscoveryList').selectOption('trending');
        await page.waitForFunction(()=>document.querySelector('#catalogDiscoveryStatus').textContent==='Загрузка…');
        await page.locator('#catalogDiscoveryMedia').selectOption('tv');
        await results.getByRole('button',{name:'Series fixture'}).waitFor();
        await page.waitForTimeout(450);
        assert.equal(await results.getByRole('button',{name:/Movie/}).count(),0);
        await page.evaluate(()=>{
          b20Write({queue:[],hidden:['tmdb:tv:612']});
        });
        await page.locator('#catalogDiscoveryMedia').selectOption('movie');
        await page.locator('#catalogDiscoveryMedia').selectOption('tv');
        await page.waitForFunction(()=>document.querySelector('#catalogDiscoveryStatus').textContent.includes('Нет новых позиций'));
        assert.equal(await results.locator('button').count(),0);
      }finally{await app.close()}
    });

    await run('CAS protection rejection preserves local writes and stops automatic retry',async()=>{
      const base=JSON.parse(JSON.stringify(SYNC_STATE_FIXTURE)),local=JSON.parse(JSON.stringify(base));
      local.notes.movie='Pending note';
      const meta=syncMeta(base,1);meta.dirty=true;
      const app=await openApp({normalSession:session(USERS.normal),stateRaw:JSON.stringify(local),
        syncMetaValue:meta,cloudRecord:{state:base,revision:1},sync:{rejectWrite:'watchlist_client_update_required'},autoSync:false});
      try{
        await app.page.evaluate(async()=>{window.alert=()=>{};await runCloudSync({manual:true})});
        assert.equal(app.counters.rpc,1);
        assert.equal(await app.page.evaluate(()=>cloudRetryTimer),0);
        assert.equal(await app.page.evaluate(()=>cloudWriteRejectedForActiveUser()),true);
        await app.page.evaluate(()=>runCloudSync({reason:'retry'}));
        assert.equal(app.counters.rpc,1);
        assert.match(await app.page.locator('#syncCard').innerText(),/Обновите приложение/);
        assert.equal(await app.page.evaluate(()=>JSON.parse(localStorage.getItem(STORAGE_KEY)).notes.movie),'Pending note');
      }finally{await app.close({expectedConsoleErrors:[/status of 409/]})}
    });

    await run('library display rename retains route, rating and favorite across reload',async()=>{
      const app=await openApp({stateRaw:null}),{page}=app;
      try{
        const id=await page.evaluate(()=>{
          const item=items.find(x=>x.type==='M'),id=idFor(item);
          state.ratings[id]=8;state.pins=[id];saveState();openLibraryDetail(id);
          return id;
        });
        const hash=new URL(page.url()).hash;
        await page.locator('#libraryDisplayTitle').click();
        await page.locator('#libraryDisplayName').fill('Новое название');
        await page.locator('#libraryDisplaySave').click();
        assert.equal(await page.evaluate(id=>byId(id).title,id),'Новое название');
        assert.equal(new URL(page.url()).hash,hash);
        await page.reload();
        await page.locator('#view-detail.active').waitFor();
        assert.deepEqual(await page.evaluate(id=>[idFor(byId(id)),byId(id).title,state.ratings[id],state.pins.includes(id)],id),[id,'Новое название',8,true]);
      }finally{await app.close()}
    });

    await run('duplicate preview rejects different TMDB titles and retains linked records',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      try{
        const keys=await page.evaluate(()=>{
          const target={type:'M',title:'Canonical fixture',year:2024,tmdb_id:711,tmdb_type:'movie'};
          const source={...target,title:'Duplicate fixture'},different={...target,title:'Different fixture',tmdb_id:712};
          const id=idFor(target),old=idFor(source),other=idFor(different);
          state.addedItems.push(target,source,different);
          state.notes[old]='Synthetic linked note';state.ratings[old]=7;state.pins=[old];
          rebuild();b20Write({queue:['library:'+old],hidden:[]});openLibraryDetail(id);
          return {id,old,other};
        });
        await page.locator('#libraryDuplicatePreview').click();
        assert.equal(await page.locator('#duplicateLibrarySource option').count(),1);
        assert.match(await page.locator('#duplicateLibraryImpact').innerText(),/оценка — есть.*заметка — есть/);
        await page.locator('#duplicateLibraryApply').click();
        const result=await page.evaluate(({id,old,other})=>({
          title:byId(old)?.title,remaining:state.addedItems.length,other:byId(other)?.title,
          note:state.notes[id],rating:state.ratings[id],pin:state.pins.includes(id),queue:b20Read().queue,
        }),keys);
        assert.deepEqual(result,{title:'Canonical fixture',remaining:2,other:'Different fixture',
          note:'Synthetic linked note',rating:7,pin:true,queue:['library:'+keys.id]});
      }finally{await app.close()}
    });

    await run('external Discovery uses positive local signals and excludes known, hidden and duplicate candidates',async()=>{
      const app=await openApp({viewport:{width:390,height:844},normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      const calls=[];
      try{
        await page.route('https://'+SUPABASE_HOST+'/functions/v1/tmdb',async route=>{
          const req=route.request().postDataJSON();if(req.operation==='catalog/list')return route.fulfill({json:{results:[],total_pages:1}});calls.push(req);
          const drama={id:710,title:'Recommended drama',genre_ids:[18],release_date:'2022-02-01',vote_average:7};
          const rows=[drama,{...drama,id:700,title:'Known'},{...drama,id:711,title:'Hidden'},
            {...drama,id:712,adult:true,title:'Adult content'},
            {...drama,id:714,title:'Unrelated',genre_ids:[35],release_date:'1980-05-01'}];
          await route.fulfill({json:{results:rows,total_pages:2}});
        });
        await page.evaluate(()=>{
          const item={type:'M',title:'Favorite synthetic title',year:2020,tmdb_id:700,tmdb_type:'movie',genres:['Драма'],runtime:112};
          state.addedItems.push(item);state.ratings[idFor(item)]=9;state.pins=[idFor(item)];
          rebuild();b20Write({queue:[],hidden:['tmdb:movie:711']});
        });
        await page.locator('#personalDiscovery').click();
        const rows=page.locator('#externalDiscoveryRows');
        await rows.getByRole('button',{name:/Recommended drama/}).waitFor();
        assert.equal(await rows.getByRole('button',{name:/Recommended drama/}).count(),1);
        assert.doesNotMatch(await rows.innerText(),/Known|Hidden|Adult content/);
        assert.match(await rows.getByRole('button').first().innerText(),/Recommended drama.*\n.*Драма/);
        assert.ok(calls.some(call=>call.operation==='catalog/related'&&call.id===700&&call.relation==='recommendations'));
        assert.ok(calls.some(call=>call.operation==='catalog/theme'&&call.genre===18));
        assert.doesNotMatch(JSON.stringify(calls),/Favorite synthetic title|ratings|history|watched|notes/);
        const coverage=await page.evaluate(()=>{
          const dramas=Array.from({length:8},(_,i)=>({id:100+i,title:'Drama '+i,genre_ids:[18],vote_average:8}));
          const choice={id:1000,title:'Comedy',genre_ids:[35],vote_average:8};
          const pages=[{media:'movie',reason:{kind:'theme',label:'Fixture theme'},response:{results:[...dramas,choice]}}];
          return rankDiscoveryCandidates(pages,{weights:new Map([[18,4]])},new Set(),5).map(row=>row.genre);
        });
        assert.ok(coverage.includes(35),'a diverse alternative should appear before repetitive results');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }finally{await app.close()}
    });

    await run('external Discovery empty profile offers themes and recovers from a failed request',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      let requests=0;
      try{
        await page.route('https://'+SUPABASE_HOST+'/functions/v1/tmdb',async route=>{
          const req=route.request().postDataJSON();if(req.operation==='catalog/list')return route.fulfill({json:{results:[],total_pages:1}});assert.equal(req.operation,'catalog/theme');
          requests++;
          if(requests===1)await route.fulfill({status:503,json:{message:'fixture'}});
          else await route.fulfill({json:{results:[{id:800,title:'Light fixture'}],total_pages:1}});
        });
        await page.locator('#personalDiscovery').click();
        assert.equal(await page.locator('#externalDiscoveryMode option[value="personal"]').count(),0);
        await page.locator('#externalDiscoveryRetry').click();
        await page.getByRole('button',{name:/Light fixture/}).waitFor();
        assert.equal(requests,2);
      }finally{await app.close({expectedConsoleErrors:[/status of 503/]})}
    });

    await run('detail media hero separates ratings and exposes a resumable episode at TV width',async()=>{
      const app=await openApp({viewport:{width:1920,height:1080}}),{page}=app;
      try{
        await page.route('https://image.tmdb.org/**',route=>route.fulfill({status:204,body:''}));
        await page.evaluate(()=>{
          const item=items.find(item=>item.type==='S'),id=idFor(item);
          state.identities[id]={tmdb_id:8,tmdb_type:'tv'};
          state.ratings[id]=8;
          const details={id:8,name:item.title,media_type:'tv',status:'Returning Series',vote_average:9.1,backdrop_path:'/fixture.jpg',seasons:[]};
          addDetailsCache.set(tmdbDetailsCacheKey('tv',8),details);
          const target=playbackTargetFromDetail(libraryDetailModel(item,details),{seasonNumber:1,episodeNumber:2});
          state.playbackProgress[playbackProgressKey(target)]=playbackProgressEntry(target,50,120);
          openLibraryDetail(id);
        });
        await page.locator('.detail-page-backdrop img').waitFor();
        assert.match(await page.locator('.detail-page-meta').innerText(),/TMDB ★ 9\.1.*Моя оценка 8\/10.*Продолжается/s);
        assert.equal(await page.evaluate(()=>libraryDetailModel(items.find(item=>item.type==='M')).ratingLabel),'Рейтинг каталога');
        assert.match(await page.locator('#detailPlay').innerText(),/Продолжить · S01E02/);
        assert.equal(await page.locator('#detailSimilar').count(),1);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }finally{await app.close()}
    });

    await run('nested Tonight dialog closes top frame and keeps parent layout and focus',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.evaluate(()=>{
          const item=items.find(item=>item.type==='S');
          item.seasons=[{season_number:1,episode_count:3}];
          state.identities[idFor(item)]={tmdb_id:8,tmdb_type:'tv'};
          openSeriesTonightSelector(item);
        });
        await page.locator('#tonightSeason1').focus();
        await page.keyboard.press('Enter');
        await page.getByRole('button',{name:/S01E01/}).waitFor();
        assert.equal(await page.evaluate(()=>modalFrames.length),1);
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>document.activeElement?.id==='tonightSeason1');
        assert.equal(await page.evaluate(()=>[modalFrames.length,document.querySelector('main').inert].join()),'0,true');
        await page.locator('#tonightSeason1').click();
        await page.getByRole('button',{name:/S01E01/}).click();
        await page.locator('#modalBg').waitFor({state:'hidden'});
        assert.equal(await page.evaluate(()=>state.tonightSelection.episodeNumber),1);
        assert.equal(await page.evaluate(()=>document.querySelector('main').inert),false);
      }finally{await app.close()}
    });

    await run('expired paired Home Engine retries the same refreshed version and restores the position',async()=>{
      const app=await playerApp(),{page}=app;
      try{
        await page.route('https://catalog.example.test/catalogue.json',async route=>{
          const payload=await page.evaluate(()=>({version:1,sources:[{targetKey:playbackProgressKey(fixtureTarget),url:'https://media.example.test/stable.mp4?rev=2',format:'mp4',expiresAt:new Date(fixtureNow+60000).toISOString()}]}));
          await route.fulfill({json:payload});
        });
        await page.evaluate(()=>{
          window.fixtureNow=Date.now();Date.now=()=>fixtureNow;
          homeEnginePairedUrl='https://catalog.example.test/catalogue.json';
          importHomeEngineCatalogue(JSON.stringify({version:1,sources:[{targetKey:playbackProgressKey(fixtureTarget),
            url:'https://media.example.test/stable.mp4?rev=1',format:'mp4',expiresAt:new Date(fixtureNow+10000).toISOString()}]}));
          openPlaybackSourceSetup(fixtureTarget);
        });
        await page.locator('#homeEngineOpen').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource);
        await page.evaluate(()=>{fixtureSignal('can-play');fixtureSignal('playing');fixtureSignal('timeupdate',45);fixtureNow+=11000;fixtureSignal('error')});
        await page.locator('#playerRetry').click();
        await page.waitForFunction(()=>activePlayerElement()?.fixtureSource?.src?.includes('rev=2'));
        await page.evaluate(()=>fixtureSignal('can-play'));
        assert.equal(await page.evaluate(()=>activePlayerElement().currentTime),45);
      }finally{await app.close()}
    });

    await run('release calendar uses favorite series dates and remains separate from playback and history',async()=>{
      const app=await openApp({viewport:{width:390,height:844},normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      try{
        await page.evaluate(()=>{
          const show={title:'Synthetic airing',type:'S',year:2024,tmdb_id:807,tmdb_type:'tv'};
          state.addedItems.push(show);state.pins=[idFor(show)];rebuild();
          const next=new Date(Date.now()+86400000),last=new Date(Date.now()-86400000);
          addDetailsCache.set(tmdbDetailsCacheKey('tv',807),{
            next_episode_to_air:{air_date:b17DateKey(+next),season_number:1,episode_number:2,name:'Tomorrow'},
            last_episode_to_air:{air_date:b17DateKey(+last),season_number:1,episode_number:1,name:'Yesterday'}
          });
        });
        await page.locator('#seriesReleaseCalendar').click();
        const result=page.locator('#seriesReleaseResults');
        await result.getByRole('button',{name:/S01E02.*Tomorrow/}).waitFor();
        assert.match(await result.innerText(),/Будущие серии[\s\S]*Tomorrow[\s\S]*Вышедшие серии[\s\S]*Yesterday/);
        assert.equal(await result.getByRole('button',{name:/Смотреть/}).count(),0);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        assert.equal(await page.evaluate(()=>Object.keys(b21ViewingEvents(state)).length),0);
      }finally{await app.close()}
    });

    await run('identity aliases preserve imported references and refuse cycles and conflicting TMDB identities',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      try{
        const result=await page.evaluate(()=>{
          const before={type:'S',title:'Current fixture',year:2019,tmdb_id:700,tmdb_type:'tv'};
          const old={...before,title:'Older fixture'},older={...before,title:'First fixture'};
          const id=idFor(before),oldId=idFor(old),olderId=idFor(older);
          const owner=organizerOwner();
          const local={addedItems:[before],notes:{[id]:'Current note'}};
          const entry={kind:'episode',mediaType:'tv',identityKey:'tmdb:tv:700',libraryId:oldId,tmdbId:700,seasonNumber:1,episodeNumber:2,currentTime:33,duration:120,updatedAt:1234};
          const inherited={addedItems:[old],watched:[oldId],pins:[olderId],ratings:{[olderId]:8},notes:{[olderId]:'Prior note'},
            libraryAliases:{[olderId]:oldId},playbackProgress:{old:entry},
            organizerV1:{...emptyOrganizer(owner),queue:{'r-old':{key:'library:'+olderId}},order:['r-old']}};
          const merged=mergeWatchlistState(local,inherited);
          const repeat=mergeWatchlistState(merged,inherited);
          const cycle=identityAliases({[oldId]:olderId,[olderId]:oldId});
          const collision={...before,tmdb_id:701};
          const conflict=resolveThreeWayState({},local,{addedItems:[collision]});
          state=attachOrganizerSnapshot(merged);rebuild();
          const oldRoute=byId(olderId)?.title;
          setIdentity(byId(id),{status:'confirmed',tmdb_id:702,tmdb_type:'tv'});
          return {id,olderId,cycle,repeat:repeat.addedItems.length,oldRoute,conflict:conflict.ok,
            watched:state.watched,pins:state.pins,ratings:state.ratings,notes:state.notes,queue:b20Read().queue,
            progress:Object.values(state.playbackProgress)[0]};
        });
        assert.deepEqual(result.cycle,{});
        assert.equal(result.conflict,false);
        assert.equal(result.repeat,1);
        assert.equal(result.oldRoute,'Current fixture');
        assert.deepEqual(result.watched,[result.id]);
        assert.deepEqual(result.pins,[result.id]);
        assert.equal(result.ratings[result.id],8);
        assert.equal(result.notes[result.id],'Current note');
        assert.ok(Object.values(result.notes).includes('Prior note'));
        assert.deepEqual(result.queue,['library:'+result.id]);
        assert.equal(result.progress.libraryId,result.id);
        assert.equal(result.progress.identityKey,'tmdb:tv:702');
        assert.equal(result.progress.currentTime,33);
      }finally{await app.close()}
    });

    await run('Discovery release filters reset paging and label premieres as TMDB dates',async()=>{
      const app=await openApp({pathName:'/#search',viewport:{width:390,height:844},normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      const calls=[];
      try{
        await page.route('https://'+SUPABASE_HOST+'/functions/v1/tmdb',async route=>{
          const req=route.request().postDataJSON();calls.push(req);
          const fixture={id:630,title:'Synthetic premiere',release_date:'2026-12-18'};
          await route.fulfill({json:{total_pages:2,results:[fixture]}});
        });
        await page.locator('#catalogDiscovery').click();
        await page.locator('#catalogDiscoveryList').selectOption('upcoming');
        await page.getByRole('button',{name:/Synthetic premiere .*Дата премьеры по TMDB/}).waitFor();
        await page.locator('#catalogDiscoveryNext').click();
        await page.waitForFunction(()=>document.querySelector('#catalogDiscoveryStatus').textContent==='Страница 2');
        await page.locator('#catalogGenre').selectOption('18');
        await page.waitForFunction(()=>document.querySelector('#catalogDiscoveryStatus').textContent==='Страница 1');
        await page.locator('#catalogRating').selectOption('7');
        await page.waitForFunction(()=>document.querySelector('#catalogDiscoveryStatus').textContent==='Страница 1');
        assert.deepEqual(calls.at(-1),{operation:'catalog/list',media:'movie',list:'upcoming',page:1,genre:18,min_rating:7});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.locator('#catalogDiscoveryList').selectOption('popular');
        assert.equal(await page.locator('#catalogReleaseFilters').isVisible(),false);
      }finally{await app.close()}
    });

    await run('Organizer migrates legacy rows, preserves library identity, and exports only the active account',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      try{
        const result=await page.evaluate(other=>{
          const item=items.find(x=>x.type==='M'),key=organizerItemKey(item);
          localStorage.setItem(b19Key(),JSON.stringify([{id:'c-legacy',name:'Legacy',keys:[homeLibraryIdentity(item)]}]));
          localStorage.setItem(b20Key(),JSON.stringify({queue:[homeLibraryIdentity(item)],hidden:[]}));
          const old=b19Read()[0].keys[0];
          const wrote=b20Write({queue:[key],hidden:[key]});
          state.identities[idFor(item)]={tmdb_id:777,tmdb_type:'movie',status:'confirmed'};
          rebuild();
          const stable=b20Item(key)?.title===item.title,backup=makeFullBackup(),payload=cloudPayload();
          storeCloudSession(other);
          return {old,key,wrote,stable,backup,payload,other:b20Read(),otherPayload:cloudPayload()};
        },session(USERS.existing));
        assert.equal(result.old,result.key);
        assert.equal(result.wrote,true);
        assert.equal(result.stable,true);
        assert.equal(result.payload.organizerV1.owner,USERS.normal.id);
        assert.equal(result.backup.state.organizerV1.owner,USERS.normal.id);
        assert.equal('organizerAccounts' in result.backup.state,false);
        assert.equal('organizerAccounts' in result.payload,false);
        assert.equal('organizerV1' in result.otherPayload,false);
        assert.deepEqual(result.other,{queue:[],hidden:[]});
      }finally{await app.close()}
    });

    await run('Organizer merges independent collection changes and preserves deletions against stale snapshots',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      try{
        const result=await page.evaluate(()=>{
          const owner=organizerOwner(),base=emptyOrganizer(owner);
          const key=n=>'library:M::Synthetic '+n+'::2024';
          base.collections['c-shared']={name:'Shared',members:{'r-a':{key:key(1)}}};
          base.queue={'r-a':{key:key(1)},'r-b':{key:key(2)},'r-c':{key:key(3)}};
          base.order=['r-a','r-b','r-c'];
          const local=cloneJSON(base),remote=cloneJSON(base),conflicts=[];
          local.collections['c-shared'].members['r-local']={key:key(2)};
          local.collections['c-shared'].members['r-a']={deleted:true};
          remote.collections['c-shared'].members['r-remote']={key:key(3)};
          const merged=mergeOrganizerSnapshots(base,local,remote,conflicts);
          state.organizerAccounts={[owner]:merged};
          const restore=attachOrganizerSnapshot({organizerV1:base}).organizerAccounts[owner];
          local.order=['r-b','r-a','r-c'];remote.order=['r-a','r-c','r-b'];
          const reorder=[];mergeOrganizerSnapshots(base,local,remote,reorder);
          const unsafe=cloneJSON(base);unsafe.queue['r-secret']={key:'library:M::https://example.test/private::2020'};
          return {conflicts,reorder,merged,restore,clean:normalizeOrganizer(unsafe,owner)};
        });
        assert.deepEqual(result.conflicts,[]);
        assert.deepEqual(result.reorder,['organizerV1.order']);
        const members=result.merged.collections['c-shared'].members;
        assert.deepEqual(members['r-a'],{deleted:true});
        assert.ok(members['r-local']&&members['r-remote']);
        assert.deepEqual(result.restore.collections['c-shared'].members['r-a'],{deleted:true});
        assert.equal('r-secret' in result.clean.queue,false);
      }finally{await app.close()}
    });

    await run('Organizer uploads by CAS and pulls on a second synthetic device without an echo push',async()=>{
      const options={stateRaw:JSON.stringify(SYNC_STATE_FIXTURE),normalSession:session(USERS.normal),autoSync:false};
      const first=await openApp(options);
      let record;
      try{
        await first.page.evaluate(()=>{
          const key=organizerItemKey(items.find(item=>item.type==='M'));
          b19Write([{id:'c-one',name:'One',keys:[key]},{id:'c-two',name:'Two',keys:[key]}]);
          b20Write({queue:[key],hidden:[key]});
          return runCloudSync({manual:true});
        });
        assert.equal(first.counters.rpc,1);
        assert.equal(first.counters.rpcBodies[0].p_expected_revision,0);
        record=first.cloud.record;
        assert.equal(Object.keys(record.state.organizerV1.collections).length,2);
        assert.doesNotMatch(JSON.stringify(record),/fixture-tmdb-token|fresh-access|organizerAccounts/);
      }finally{await first.close()}
      const second=await openApp({...options,cloudRecord:record});
      try{
        await second.page.evaluate(()=>runCloudSync({manual:true}));
        const values=await second.page.evaluate(()=>({collections:b19Read(),experience:b20Read()}));
        assert.equal(values.collections.length,2);
        assert.equal(values.experience.queue.length,1);
        assert.equal(values.experience.hidden.length,1);
        assert.equal(second.counters.rpc,0);
      }finally{await second.close()}
    });

    await run('Viewing events preserve rewatches, edits and deletion separately from watched and progress',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      try{
        const prepared=await page.evaluate(()=>{
          const item=items.find(it=>it.type==='M'),id=idFor(item),key=b17Key(id);
          const now=new Date(),at=+new Date(now.getFullYear(),now.getMonth(),1,1);
          state.watched=[id];
          state.b17Marks={[key]:{id,type:'M',season:0,episode:0,at,title:item.title,source:'manual',watched:true}};
          const legacy=b21ViewingEvents(state);
          const added=b21AddViewing({...Object.values(legacy)[0],at:at+3600000,source:'player'});
          const duplicate=b21AddViewing({...Object.values(legacy)[0],at:at+3600050,source:'player'});
          saveState();b17OpenJournal();
          return {legacy,added,duplicate,id};
        });
        assert.equal(Object.keys(prepared.legacy).length,1);
        assert.equal(prepared.added,true);
        assert.equal(prepared.duplicate,false);
        await page.waitForFunction(()=>document.querySelectorAll('[data-viewing-edit]').length===2);
        await page.evaluate(()=>{const now=new Date();window.prompt=()=>b17DateKey(+new Date(now.getFullYear(),now.getMonth(),2));window.confirm=()=>true});
        await page.locator('[data-viewing-edit]').first().click();
        const before=await page.evaluate(()=>({events:b21ViewingEvents(state),backup:makeFullBackup().state.viewingEvents}));
        assert.deepEqual(before.events,before.backup);
        assert.equal(new Date(Object.values(before.events).find(row=>row.source==='player').at).getDate(),2);
        await page.locator('[data-viewing-delete]').first().click();
        const result=await page.evaluate(({stale,id})=>{
          const local=b21ViewingEvents(state),merge=b21MergeViewingEvents(stale,local,stale,[]);
          return {local,merge,watched:state.watched.includes(id),progress:state.playbackProgress};
        },{stale:before.events,id:prepared.id});
        assert.ok(Object.values(result.local).some(row=>row.deleted));
        assert.deepEqual(result.local,result.merge);
        assert.equal(result.watched,true);
        assert.deepEqual(result.progress,{});
      }finally{await app.close()}
    });

    await run('Beta 20 history and personal data round-trip while account-local queues and public exports stay isolated',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      const data=await page.evaluate(()=>{
        const film=items.find(it=>it.type==='M'),show=items.find(it=>it.type==='S'),id=idFor(film);
        state.notes[id]='fixture-private-note';state.ratings[id]=9;
        b17MakeMark(show,1,2,true,'manual','Synthetic episode');
        b20Write({queue:[homeLibraryIdentity(film)],hidden:[]});
        saveState();
        const first=b20Read().queue.length;
        const exported=b19Share(items);
        const backup=makeFullBackup();
        const synced=cloudPayload();
        const restored=normalizeWatchlistStateShape(validateBackup(backup).state);
        return {first,exported,backup,synced,restored};
      });
      assert.equal(data.first,1);
      assert.equal(Object.values(data.restored.b17Marks)[0].episode,2);
      assert.equal(Object.values(data.synced.ratings)[0],9);
      assert.equal(Object.values(data.synced.notes)[0],'fixture-private-note');
      assert.equal('tmdbToken' in data.backup,false);
      assert.doesNotMatch(JSON.stringify(data.exported),/fixture-private-note|fixture-tmdb-token|fresh-access|Synthetic episode/);
      assert.ok(data.exported.items.length);
      await page.evaluate(other=>storeCloudSession(other),session(USERS.existing));
      assert.equal(await page.evaluate(()=>b20Read().queue.length),0);
      await page.evaluate(normal=>storeCloudSession(normal),session(USERS.normal));
      assert.equal(await page.evaluate(()=>b20Read().queue.length),1);
      await app.close();
    });

    await run('TV shelf editor traps focus and prevents background scroll',async()=>{
      const app=await openApp({viewport:{width:1280,height:720}}),{page}=app;
      await page.evaluate(()=>b16OpenHomeSettings());
      await page.locator('#tvxShelfPage').waitFor();
      const initial=await page.evaluate(()=>({window:scrollY,background:document.querySelector('main').inert}));
      assert.equal(initial.background,true);
      await page.locator('#tvxNextShelf').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('ArrowDown');
      assert.equal(await page.evaluate(()=>document.querySelector('#modal').contains(document.activeElement)),true);
      assert.equal(await page.evaluate(()=>scrollY),initial.window);
      await page.locator('#modal .close').click();
      assert.equal(await page.evaluate(()=>document.querySelector('main').inert),false);
      assert.equal(await page.evaluate(()=>scrollY),initial.window);
      await app.close();
    });

    await run('device poster size and list density persist independently on mobile, desktop and TV',async()=>{
      for(const viewport of [{width:390,height:844},{width:1024,height:768},{width:1920,height:1080}]){
        const app=await openApp({pathName:'/#profile/settings',viewport,normalSession:session(USERS.normal),autoSync:false}),{page}=app;
        try{
          await page.locator('#watchlistPosterSize').selectOption('small');
          await page.locator('#watchlistListDensity').selectOption('compact');
          await page.reload();
          assert.equal(await page.locator('#watchlistPosterSize').inputValue(),'small');
          assert.equal(await page.locator('#watchlistListDensity').inputValue(),'compact');
          await page.keyboard.press('Escape');
          await page.locator('[data-view="home"]:visible').first().click();
          const small=await page.locator('#view-home .carousel:visible').first().evaluate(node=>parseFloat(getComputedStyle(node).gridAutoColumns));
          await page.evaluate(()=>applyDeviceLayout({posterSize:'large',listDensity:'comfortable'}));
          const large=await page.locator('#view-home .carousel:visible').first().evaluate(node=>parseFloat(getComputedStyle(node).gridAutoColumns));
          assert.ok(large>small);
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          await page.locator('[data-view="list"]:visible').first().click();
          assert.equal(await page.locator('#list').evaluate(node=>getComputedStyle(node).gap),'16px');
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          const data=await page.evaluate(()=>[cloudPayload(),makeFullBackup(),devicePreferencesBackup()]);
          assert.doesNotMatch(JSON.stringify(data.slice(0,2)),/posterSize|listDensity/);
          assert.deepEqual(data[2].layout,{posterSize:'small',listDensity:'compact'});
        }finally{await app.close()}
      }
    });

    await run('device settings transfer is explicit and leaves library and session untouched',async()=>{
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      const snapshot=await page.evaluate(()=>[localStorage.getItem(STORAGE_KEY),localStorage.getItem(CLOUD_SESSION_KEY)]);
      await page.evaluate(()=>{window.confirm=()=>true;openDataPanel()});
      await page.locator('#openDevicePrefsBackup').click();
      const config={format:'watchlist-device-preferences',version:1,theme:'warm',keyboard:'builtin',
        shelves:{order:['recommend','top'],hidden:['favorites']},presets:[{rating:8},null,null]};
      await page.locator('#importDevicePrefs').setInputFiles({name:'device.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(config))});
      await page.getByText('Настройки устройства восстановлены.').waitFor();
      const [prefs,after]=await page.evaluate(()=>[devicePreferencesBackup(),[localStorage.getItem(STORAGE_KEY),localStorage.getItem(CLOUD_SESSION_KEY)]]);
      assert.equal(prefs.theme,'warm');
      assert.equal(prefs.keyboard,'builtin');
      assert.equal(prefs.shelves.order[0],'recommend');
      assert.equal(prefs.presets[0].rating,8);
      assert.deepEqual(after,snapshot);
      await app.close();
    });

    await run('staging build and production on one origin keep account and library keys separate',async()=>{
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watchlist-staging-test-'));
      const app=await openApp({normalSession:session(USERS.normal),autoSync:false}),{page}=app;
      try{
        buildStaging(dir,'sb_publishable_isolated_fixture');
        await page.evaluate(key=>{const value=JSON.parse(localStorage.getItem(key));value.notes={onlyProd:'private'};localStorage.setItem(key,JSON.stringify(value))},STATE_KEY);
        const prod=await page.evaluate(key=>localStorage.getItem(key),STATE_KEY);
        await page.evaluate(()=>b16Save(B24_PROVIDER_KEY,['https://production-fixture.example/sources']));
        await page.evaluate(()=>b25SaveProfiles({mode:'local',local:'http://127.0.0.1:8090'}));
        await page.route('**/watchlist-staging/**',async route=>{
          const name=new URL(route.request().url()).pathname.split('/').pop()||'index.html';
          if(name==='staging-base.js')return route.fulfill({body:BASE_DOCUMENT,contentType:'text/javascript'});
          const file=path.join(dir,name);
          if(!fs.existsSync(file))return route.fulfill({status:404});
          await route.fulfill({path:file,contentType:contentType(file)});
        });
        await page.goto(origin+'/watchlist-staging/#home');
        await page.locator('#view-home.active').waitFor();
        await page.waitForFunction(()=>!document.querySelector('#heroCount').textContent.includes('Загрузка'));
        const result=await page.evaluate(()=>{
          state.notes={onlyStage:'demo'};saveState();
          return {session:cloudSession,stageKey:STORAGE_KEY,stageState:JSON.parse(localStorage.getItem(STORAGE_KEY)),prod:localStorage.getItem('watchlist_v3')};
        });
        assert.equal(result.session,null);
        assert.equal(result.stageKey,'watchlist_staging_v3');
        assert.equal(result.stageState.notes.onlyStage,'demo');
        assert.equal(result.stageState.notes.onlyProd,undefined);
        assert.equal(result.prod,prod);
        assert.deepEqual(await page.evaluate(()=>b24Endpoints()),[]);
        assert.equal(await page.evaluate(()=>b25Profiles().local),'');
        await page.evaluate(()=>b25SaveProfiles({mode:'online'}));
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('watchlist_b25_profiles')).mode),'local');
        await page.evaluate(()=>b16Save(B24_PROVIDER_KEY,['https://stage-fixture.example/sources']));
        assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('watchlist_b24_provider_endpoint'))),['https://production-fixture.example/sources']);
        assert.deepEqual(await page.evaluate(()=>b24Endpoints()),['https://stage-fixture.example/sources']);
        const sw=fs.readFileSync(path.join(dir,'sw.js'),'utf8');
        assert.match(sw,/CACHE_PREFIX = 'staging-watchlist-beta15-'/);
        const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.webmanifest'),'utf8'));
        assert.deepEqual([manifest.id,manifest.start_url,manifest.scope],['./?staging=1','./?staging=1','./']);
      }finally{await app.close();fs.rmSync(dir,{recursive:true,force:true})}
    });

    for(const [baseline,oldMarker] of [[PRODUCTION_BASELINE,'beta15-pwa-1'],[BETA20_BASELINE,'beta20-integration-1'],['a692f5659e8d65f97db340d4c90497a537b559ea','beta24-online-candidate-5'],['772e206f745665d2250e90b9ab2ec08d555c2f77','beta25-torrent-candidate-6'],['8c3bf3f20e8bef112c3b5af9e23039af237eee60','beta252-playback-candidate-1'],['5107b5d11e99940338bdc557c6b363ae4a41bca7','beta29-native-media-1'],['d547c09f3624ac903aae496f1e0b212e4e071965','beta30-native-playback-1'],['5c8ec9383c7aedf31941d7c1a43c0030ebbfc74d','beta31-media-experience-1'],['78ed2b5e364972714b2f25e45f9cd0ded682f75e','beta32-connected-media-1'],['ca3ec5fda17582bb4c9afebb8717f356d56a2793','beta33-media-platform-1'],['920ce6149474852bdc0d141f16a22867fa36af90','beta34-native-control-1'],['fc49365100d38dd289221197ea4c47de4ad03b90','beta112-native-cinema-1'],['a08ff5d51d152a7fe31cc6e17c546b74037246b5','beta140-release-readiness-1']]){
    await run(`PWA upgrades from ${oldMarker} offline with saved state, session and isolated cache cleanup`,async()=>{
      let generation=1;
      const pwaServer=createServer({pwaGeneration:()=>generation,baseline});
      await new Promise(resolve=>pwaServer.listen(0,'127.0.0.1',resolve));
      const pwaOrigin=`http://127.0.0.1:${pwaServer.address().port}`;
      const context=await browser.newContext({viewport:{width:1280,height:720},serviceWorkers:'allow'});
      try{
        await context.route('**/*',route=>new URL(route.request().url()).origin===pwaOrigin?route.continue():route.abort());
        const saved=JSON.stringify({...STATE_FIXTURE,notes:{film:'Сохранено до RC'},watched:['M::Тестовый фильм::2024'],pins:['S::Тестовый сериал::2023']});
        const entries={[STATE_KEY]:saved,[SESSION_KEY]:JSON.stringify(session(USERS.normal)),[TOKEN_KEY]:'fixture-token',
          watchlist_v3_import_undo:'{"fixture":true}',watchlist_device_id:'fixture-existing-device'};
        await context.addInitScript(({entries,origin})=>{
          if(location.origin!==origin)return;
          globalThis.__WATCHLIST_AUTO_SYNC_V1_ENABLED__=false;
          if(!sessionStorage.getItem('fixture-session-seeded')){
            for(const [key,value] of Object.entries(entries))localStorage.setItem(key,value);
            sessionStorage.setItem('fixture-session-seeded','true');
          }
        },{entries,origin:pwaOrigin});
        const page=await context.newPage(),errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.goto(pwaOrigin+'/#home');
        await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
        assert.equal(await page.locator('meta[name="watchlist-build"]').getAttribute('content'),oldMarker);
        if(baseline===BETA20_BASELINE){
          await page.evaluate(()=>{
            const key=homeLibraryIdentity(items.find(item=>item.type==='M'));
            localStorage.setItem(b20Key(),JSON.stringify({queue:[key],hidden:[key]}));
          });
        }
        await page.evaluate(async()=>{
          await caches.open('watchlist-v5-6-3');await caches.open('unrelated-site-cache');
        });
        // Update one registration in this history fixture. The staging upgrade test
        // separately covers changing the public worker URL across releases.
        generation=2;
        await page.evaluate(async()=>{
          const previous=navigator.serviceWorker.controller;
          const registered=await navigator.serviceWorker.getRegistration();
          await registered.update();
          if(navigator.serviceWorker.controller!==previous)return;
          await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
        });
        await page.goto(pwaOrigin+'/?fixture=rc#home-send/'+'A'.repeat(43));
        await page.locator('#homeInvitePhoneApprove').waitFor();
        assert.equal(new URL(page.url()).hash,'#home');
        // A cache is created at install time. Wait for activation and for cleanup,
        // which may happen after a worker update at either registration URL.
        const newCache='watchlist-'+BUILD_MARKER;
        await page.evaluate(async cache=>{
          const deadline=performance.now()+30000;
          while(performance.now()<deadline){
            const controller=navigator.serviceWorker.controller;
            const keys=await caches.keys();
            if(controller?.state==='activated'&&
              keys.includes(cache)&&keys.filter(key=>key.startsWith('watchlist-')).length===1)return;
            await new Promise(resolve=>setTimeout(resolve,100));
          }
          throw new Error('RC Service Worker did not finish clearing old caches: '+JSON.stringify(await caches.keys()));
        },newCache);
        assert.deepEqual((await page.evaluate(()=>caches.keys())).sort(),['unrelated-site-cache',newCache]);
        await context.setOffline(true);
        await page.reload({waitUntil:'domcontentloaded'});
        await page.waitForFunction(()=>cloudSession?.user.id&&document.querySelector('#view-home.active')&&!document.querySelector('#heroCount').textContent.includes('Загрузка'));
        assert.equal(await page.locator('meta[name="pairing-fixture"]').getAttribute('content'),'pairing-fixture-2');
        assert.equal(await page.locator('#homeInvitePhoneApprove').isVisible(),false);
        assert.deepEqual(await page.evaluate(keys=>Object.fromEntries(keys.map(key=>[key,localStorage.getItem(key)])),Object.keys(entries)),entries);
        assert.equal(await page.evaluate(()=>state.notes.film),'Сохранено до RC');
        if(baseline===BETA20_BASELINE)assert.deepEqual(await page.evaluate(()=>[b20Read().queue.length,b20Read().hidden.length]),[1,1]);
        assert.deepEqual(errors,[]);
      }finally{
        await context.close();
        await new Promise(resolve=>pwaServer.close(resolve));
      }
    });
    }

    console.log(`\n${passed} browser regression checks passed.`);
  } finally {
    await browser.close();await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {console.error(error.stack || error);process.exitCode = 1});
