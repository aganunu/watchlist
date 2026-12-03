// The staging Pages path shares an origin with production. Compile disjoint
// storage/worker namespaces and an explicit staging backend before publication.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const URL = 'https://wrzzovcutvugibduwwjm.supabase.co';
const APP_URL = 'https://aganunu.github.io/watchlist-staging/';
const MARKER = 'beta33-staging-platform-1';
const FILES = ['icon-180.png','icon-512.png','qrcode-generator-1.4.4.js','v6-beta15.html'];
const read = file => fs.readFileSync(path.join(ROOT,file),'utf8');

function buildStaging(output, key, sourceRef = '', {native = false} = {}) {
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key || '')) throw new Error('Set WATCHLIST_STAGING_PUBLISHABLE_KEY.');
  if (sourceRef && !/^[a-f0-9]{40}$/.test(sourceRef)) throw new Error('Unexpected staging source ref.');
  const dest = path.resolve(output);
  if (dest === ROOT || dest.startsWith(ROOT+path.sep) || (fs.existsSync(dest) && fs.readdirSync(dest).length)) {
    throw new Error('Use an empty output directory outside the checkout.');
  }
  const marker = read('index.html').match(/name="watchlist-build" content="([^"]+)"/)?.[1];
  if (!marker) throw new Error('Could not identify source build marker.');
  let html = read('index.html')
    .replace(marker,MARKER)
    .replace(/const BASE_URLS=\[[\s\S]*?\];/,"const BASE_URLS=[new URL('./staging-base.js',location.href).href];")
    .replace(/const SUPABASE_URL='[^']+',SUPABASE_KEY='[^']+';/,`const SUPABASE_URL='${URL}',SUPABASE_KEY='${key}';`)
    .replace(/CLOUD_RECOVERY_REDIRECT='[^']+'/,`CLOUD_RECOVERY_REDIRECT='${APP_URL}'`)
    .replace(/'watchlist_(?!staging_)(?=[a-z])/g,"'watchlist_staging_")
    .replaceAll("sw.js?v="+marker,"sw.js?v="+MARKER)
    .replace('<head>','<head>\n<meta name="robots" content="noindex, nofollow">'+
      (sourceRef?`\n<meta name="watchlist-source-ref" content="${sourceRef}">`:''))
    .replace('<body>','<body>\n<aside style="padding:8px 12px;background:#78350f;color:white">Тестовая сборка Watchlist · используйте только тестовые данные</aside>')
    .replace('<script>','<script>\nif(location.href.startsWith("https://aganunu.github.io/")&&!location.pathname.startsWith("/watchlist-staging/"))throw new Error("Staging page served outside its assigned path");');
  if (native) {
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
  fs.writeFileSync(path.join(dest,'sw.js'),worker);
  fs.writeFileSync(path.join(dest,'manifest.webmanifest'),JSON.stringify(manifest,null,2)+'\n');
  for (const file of FILES) fs.copyFileSync(path.join(ROOT,file),path.join(dest,file));
}

if (require.main === module) {
  if (!process.argv[2]) throw new Error('Usage: node tools/build_staging.cjs <empty output dir>');
  buildStaging(process.argv[2],process.env.WATCHLIST_STAGING_PUBLISHABLE_KEY,process.env.WATCHLIST_STAGING_SOURCE_REF,{native:process.argv[3]==='--native'});
}
module.exports = {buildStaging};
