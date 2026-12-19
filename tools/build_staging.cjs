// The staging Pages path shares an origin with production. Compile disjoint
// storage/worker namespaces and an explicit staging backend before publication.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const URL = 'https://wrzzovcutvugibduwwjm.supabase.co';
const APP_URL = 'https://aganunu.github.io/watchlist-staging/';
const MARKER = 'beta150-staging-dynamic-discovery-1';
const FILES = ['icon-180.png','icon-512.png','qrcode-generator-1.4.4.js','v6-beta15.html'];
const read = file => fs.readFileSync(path.join(ROOT,file),'utf8');

const STORAGE_KEYS=new Set([
  'watchlist_v3','watchlist_v3_import_undo','watchlist_tmdb_key','watchlist_device_id',
  'watchlist_supabase_session','watchlist_supabase_sync','watchlist_supabase_pull_undo',
  'watchlist_supabase_conflict','watchlist_supabase_sync_lease','watchlist_supabase_recovery_session',
  'watchlist_native_reset_v1','watchlist_search_keyboard','watchlist_theme','watchlist_visual_layout',
  'watchlist_b16_shelves','watchlist_b16_search_history:','watchlist_b18_filters',
  'watchlist_b19_collections:','watchlist_b20:','watchlist_b23_auto_next','watchlist_b23_experience',
  'watchlist_b23_external_hidden:','watchlist_b23_source_format','watchlist_b24_provider_endpoint','watchlist_b106_providers','watchlist_b113_commons','watchlist_b120_registry','watchlist_b125_registry_backup',
  'watchlist_online_filters_v1','watchlist_b39_source_memory_v1','watchlist_b80_torrent_catalog','watchlist_b25_torrserver','watchlist_b25_profiles',
  'watchlist_b252_player_mode','watchlist_b34_provider_preferences','watchlist_trusted_receiver_v1:',
]);

function isolateStorageKeys(html){
  return html.replace(/'(?<key>watchlist_[a-z0-9_]+:?)'/g,(literal,key)=>
    STORAGE_KEYS.has(key)?"'watchlist_staging_"+key.slice('watchlist_'.length)+"'":literal);
}

function normalizeProviderRegistry(raw) {
  const {url,publicKey,channel,keys}=raw;
  const endpoint=new globalThis.URL(url);
  if(endpoint.protocol!=='https:'||endpoint.port||endpoint.username||endpoint.password||endpoint.hash||endpoint.search||
     !/^[a-z0-9][a-z0-9.-]*\.[a-z][a-z0-9-]*$/.test(endpoint.hostname)||endpoint.hostname.endsWith('.local'))
    throw new Error('Invalid HTTPS endpoint for the provider registry.');
  const publicOnly=key=>{
    if(key?.kty!=='EC'||key.crv!=='P-256'||'d' in key||
       ![key.x,key.y].every(value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value)))
      throw new Error('Invalid P-256 public key for the provider registry.');
    return {kty:'EC',crv:'P-256',x:key.x,y:key.y};
  };
  if(keys===undefined&&channel===undefined)return {url:endpoint.href,publicKey:publicOnly(publicKey)};
  if(!['staging','production'].includes(channel)||publicKey!==undefined||!Array.isArray(keys)||keys.length<1||keys.length>3)
    throw new Error('Supply a release channel and one to three registry public keys.');
  const ids=new Set();
  const normalized=keys.map(({id,publicKey})=>{
    if(typeof id!=='string'||!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)||ids.has(id))throw new Error('Invalid registry key ID.');
    ids.add(id);
    return {id,publicKey:publicOnly(publicKey)};
  });
  return {url:endpoint.href,channel,keys:normalized};
}
function registryElement(configFile) {
  if(!configFile)return '';
  const config=normalizeProviderRegistry(JSON.parse(fs.readFileSync(configFile,'utf8')));
  if(config.channel&&config.channel!=='staging')throw new Error('Staging shell requires a staging provider registry.');
  return '<script type="application/json" id="watchlist-provider-registry">'+JSON.stringify(config).replaceAll('<','\\u003c')+'</script>\n';
}

function buildStaging(output, key, sourceRef = '', {native = false} = {}) {
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key || '')) throw new Error('Set WATCHLIST_STAGING_PUBLISHABLE_KEY.');
  if (sourceRef && !/^[a-f0-9]{40}$/.test(sourceRef)) throw new Error('Unexpected staging source ref.');
  const dest = path.resolve(output);
  if (dest === ROOT || dest.startsWith(ROOT+path.sep) || (fs.existsSync(dest) && fs.readdirSync(dest).length)) {
    throw new Error('Use an empty output directory outside the checkout.');
  }
  const marker = read('index.html').match(/name="watchlist-build" content="([^"]+)"/)?.[1];
  if (!marker) throw new Error('Could not identify source build marker.');
  let html = isolateStorageKeys(read('index.html'))
    .replace(marker,MARKER)
    .replace(/const BASE_URLS=\[[\s\S]*?\];/,"const BASE_URLS=[new URL('./staging-base.js',location.href).href];")
    .replace(/const SUPABASE_URL='[^']+',SUPABASE_KEY='[^']+';/,`const SUPABASE_URL='${URL}',SUPABASE_KEY='${key}';`)
    .replace(/CLOUD_RECOVERY_REDIRECT='[^']+'/,`CLOUD_RECOVERY_REDIRECT='${APP_URL}'`)
    .replaceAll("sw.js?v="+marker,"sw.js?v="+MARKER)
    .replace('<head>','<head>\n'+registryElement(process.env.WATCHLIST_PROVIDER_REGISTRY_CONFIG)+'<meta name="watchlist-source-sha256" content="'+crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT,'index.html'))).digest('hex')+'">\n<meta name="robots" content="noindex, nofollow">'+
      (sourceRef?`\n<meta name="watchlist-source-ref" content="${sourceRef}">`:''))
    .replace('<body>',native?'<body>':'<body>\n<aside style="padding:8px 12px;background:#78350f;color:white">Watchlist Beta 150 · STAGING · только тестовые данные</aside>')
    .replace('<script>','<script>\nif(location.href.startsWith("https://aganunu.github.io/")&&!location.pathname.startsWith("/watchlist-staging/"))throw new Error("Staging page served outside its assigned path");');
  if (native) {
    const discovery=read('integrations/torznab/workers/discovery.mjs').replace(/\nexport \{[^}]+\};\s*$/,'');
    const {commons,blender}=JSON.parse(read('integrations/torznab/open-index.json'));
    html=html.replace('const commonsHints={};',()=> 'const commonsHints='+JSON.stringify(commons).replaceAll('<','\\u003c')+';');
    const qrSource=read('node_modules/jsqr/dist/jsQR.js');
    if(/<\/script/i.test(qrSource))throw Error('Unexpected markup in QR decoder');
    const decoder="const providerQR=(()=>{const module={exports:{}},exports=module.exports;\n"+qrSource+"\nreturn module.exports;})();\n";
    const index=JSON.stringify({seriesImdb:JSON.parse(read('integrations/torznab/series-imdb.json')),...JSON.parse(read('integrations/torznab/identity-index.json')),labels:JSON.parse(read('integrations/torznab/archive-labels.json')),aliases:JSON.parse(read('integrations/torznab/archive-aliases.json')),blender}).replaceAll('<','\\u003c');
    html=html.replace('const b150DirectProviders=[];',()=> 'const b150DirectProviders=(()=>{\n'+discovery+'\n'+decoder+read('integrations/torznab/workers/parser-search.js')+'\n'+read('integrations/torznab/workers/provider-manager.js')+'\nb160FeedLookup=nativeFeed;b160Index='+index+';b161Manager=createProviderManager(b160Index);return nativeProviders(b160Index,bytes=>B25Torr.torrentMagnet(bytes));})();');
    const registration = html.split('\n').find(line => line.includes('navigator.serviceWorker.register(\'./sw.js?v='));
    if (!registration) throw new Error('Missing staged Service Worker registration.');
    html = html.replace(registration, '  // The APK bundles this shell and does not register a candidate web worker.');
  }
  const worker = read('sw.js').replaceAll(marker,MARKER)
    .replace(/const CACHE = '[^']+';/,`const CACHE = 'staging-watchlist-beta15-${MARKER}';`)
    .replace("const CACHE_PREFIX = 'watchlist-';","const CACHE_PREFIX = 'staging-watchlist-beta15-';")
    .replace(/const BASE_URLS = new Set\(\[[\s\S]*?\]\);/,"const BASE_URLS = new Set([new URL('./staging-base.js', self.location.href).href]);")
    .replace('  INDEX_URL,',"  INDEX_URL,\n  new URL('./staging-base.js', self.location.href).href,");
  if (!html.includes("const SUPABASE_URL='"+URL+"'") || !html.includes("'watchlist_staging_v3'") ||
      (!native && !html.includes(`sw.js?v=${MARKER}`)) || !worker.includes("'staging-watchlist-beta15-'") ||
      /owiqnzkavzjqbckstegc|watchlist_supabase_session|https:\/\/aganunu\.github\.io\/watchlist\//.test(html) ||
      /raw\.githubusercontent\.com|cdn\.jsdelivr\.net/.test(worker)) {
    throw new Error('Staging build isolation checks failed.');
  }
  const manifest = JSON.parse(read('manifest.webmanifest'));
  Object.assign(manifest,{name:'Watchlist STAGING',short_name:'WL Test',id:'./?staging=1',start_url:'./?staging=1',scope:'./'});
  fs.mkdirSync(dest,{recursive:true});
  fs.writeFileSync(path.join(dest,'index.html'),html);
  if (native && key === 'sb_publishable_local_fixture') {
    fs.writeFileSync(path.join(dest,'staging-base.js'),
      'const DATA = {"movies":[],"series":[]};\nconst GENRE_COLORS = {};\n');
  }
  fs.writeFileSync(path.join(dest,'sw.js'),worker);
  fs.writeFileSync(path.join(dest,'manifest.webmanifest'),JSON.stringify(manifest,null,2)+'\n');
  for (const file of FILES) fs.copyFileSync(path.join(ROOT,file),path.join(dest,file));
}

if (require.main === module) {
  if (!process.argv[2]) throw new Error('Usage: node tools/build_staging.cjs <empty output dir>');
  buildStaging(process.argv[2],process.env.WATCHLIST_STAGING_PUBLISHABLE_KEY,process.env.WATCHLIST_STAGING_SOURCE_REF,{native:process.argv[3]==='--native'});
}
module.exports = {buildStaging,isolateStorageKeys,normalizeProviderRegistry};
