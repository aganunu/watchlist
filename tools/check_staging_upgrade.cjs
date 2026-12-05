const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright-core');

const files = new Map(Object.entries({
  'index.html': 'text/html; charset=utf-8', 'v6-beta15.html': 'text/html; charset=utf-8',
  'sw.js': 'text/javascript', 'staging-base.js': 'text/javascript',
  'qrcode-generator-1.4.4.js': 'text/javascript', 'manifest.webmanifest': 'application/manifest+json',
  'icon-180.png': 'image/png', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png',
}));
const STAGING_CACHE = 'staging-watchlist-beta15-';

function readBuild(directory) {
  const root = path.resolve(directory);
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const marker = index.match(/name="watchlist-build" content="([^"<>]+)"/)?.[1];
  assert.match(marker || '', /^beta[\w-]*-staging-[\w-]+$/);
  assert.ok(index.includes('wrzzovcutvugibduwwjm.supabase.co') && !index.includes('owiqnzkavzjqbckstegc'), 'Expected only the staging project');
  const contents = new Map([...files.keys()].filter(file => fs.existsSync(path.join(root, file))).map(file => [file, fs.readFileSync(path.join(root, file))]));
  assert.ok(contents.get('sw.js')?.includes(STAGING_CACHE + marker), 'Worker must match the staging build');
  return {contents, marker};
}

async function run(previousPath, nextPath) {
  const previous = readBuild(previousPath), next = readBuild(nextPath);
  assert.notEqual(next.marker, previous.marker);
  let build = previous;
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!build.contents.has(file)) {response.writeHead(404).end();return}
    response.writeHead(200, {'Content-Type': files.get(file), 'Cache-Control': 'no-store'}).end(build.contents.get(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, headless: true,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
    const context = await browser.newContext({serviceWorkers:'allow'});
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const user = {id:'00000000-0000-4000-8000-000000000110', email:'fixture@example.invalid'};
    const data = {
      watchlist_staging_v3:JSON.stringify({notes:{fixture:'preserve'},watched:[],pins:[],addedItems:[],viewingEvents:{}}),
      watchlist_staging_supabase_session:JSON.stringify({access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,user}),
      watchlist_staging_device_id:'fixture-device',watchlist_staging_v3_import_undo:'{"fixture":true}',
      watchlist_staging_b23_experience:'{"preview":false,"light":true}',
      watchlist_v3:'{"unrelatedProductionFixture":true}',
    };
    await context.addInitScript(({data, origin}) => {
      if (location.origin !== origin || sessionStorage.getItem('stage-upgrade-fixture')) return;
      globalThis.__WATCHLIST_AUTO_SYNC_V1_ENABLED__ = false;
      for (const [key,value] of Object.entries(data)) localStorage.setItem(key,value);
      sessionStorage.setItem('stage-upgrade-fixture','1');
    }, {data, origin});
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    async function checkCurrentBuild() {
      const marker = build.marker;
      await page.waitForFunction(value => navigator.serviceWorker.controller?.state === 'activated' &&
        new URL(navigator.serviceWorker.controller.scriptURL).searchParams.get('v') === value, marker);
      const cache = STAGING_CACHE + marker;
      assert.deepEqual((await page.evaluate(() => caches.keys())).sort(), [cache,'watchlist-unrelated-fixture'].sort());
      await context.setOffline(true);
      await page.reload();
      await page.locator('#view-home.active').waitFor();
      await page.waitForFunction(id => typeof cloudSession !== 'undefined' && cloudSession?.user.id === id, user.id);
      assert.equal(await page.locator('meta[name=watchlist-build]').getAttribute('content'), marker);
      assert.deepEqual(await page.evaluate(keys => Object.fromEntries(keys.map(key => [key,localStorage.getItem(key)])), Object.keys(data)), data);
      await context.setOffline(false);
    }
    await page.goto(origin+'/?staging=1#home');
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await page.evaluate(() => caches.open('watchlist-unrelated-fixture').then(() => true));
    await checkCurrentBuild();
    for (const candidate of [next, previous]) {
      build = candidate;
      await page.reload();
      await checkCurrentBuild();
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${previous.marker} → ${next.marker} → rollback: offline shell, isolated caches, library, session and settings.`);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

if (process.argv.length !== 4) {
  console.error('Usage: node tools/check_staging_upgrade.cjs <previous site directory> <candidate site directory>');
  process.exitCode = 1;
} else run(...process.argv.slice(2)).catch(error => {console.error(error);process.exitCode = 1});
