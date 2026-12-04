const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const html = read('index.html');
const sw = read('sw.js');
const redirect = read('v6-beta15.html');
const manifest = JSON.parse(read('manifest.webmanifest'));

test('canonical shell contains the Beta 15 build marker and valid JavaScript', () => {
  assert.match(html, /name="watchlist-build"\s+content="beta108-media-integration-3"/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script, 'inline application script is present');
  assert.doesNotThrow(() => new Function(script[1]));
});

test('native TV compatibility hook accepts the staging bundle marker', () => {
  const marker = read('tools/build_staging.cjs').match(/const MARKER = '([^']+)'/)[1];
  const tv = read('android/app/src/main/assets/beta27-tv.js');
  assert.ok(tv.includes("'" + marker + "'"), 'current staging build must activate the native TV compatibility hook');
  assert.doesNotThrow(() => new Function(tv));
});

test('Android native backup hands off only selected backup formats by a single-use identifier', () => {
  const script=read('android/app/src/main/assets/watchlist-native-playback.js');
  const vm=require('node:vm');
  const sandbox={window:{},location:{href:''},TextEncoder,crypto:require('node:crypto').webcrypto,
    alert:()=>{},setTimeout:()=>0,clearTimeout:()=>{}};
  vm.runInNewContext(script,sandbox);
  const api=sandbox.window;
  assert.equal(api.watchlistNativeExportBackup({format:'unrelated',secret:'private'}),false);
  assert.equal(api.watchlistNativeExportBackup({format:'watchlist-full-backup',tmdbToken:'private'}),true);
  assert.equal(sandbox.location.href,'');
  const backup={format:'watchlist-full-backup',formatVersion:1,state:{notes:{id:'ordinary fixture'}}};
  assert.equal(api.watchlistNativeExportBackup(backup),true);
  const route=new URL(sandbox.location.href),id=route.searchParams.get('id');
  assert.equal(route.hostname,'backup');
  assert.match(id,/^[a-f0-9]{32}$/);
  assert.equal(api.watchlistNativeReadBackup('wrong',0),null);
  assert.deepEqual(JSON.parse(api.watchlistNativeReadBackup(id,0)),backup);
  api.watchlistNativeFinishBackup(id);
  assert.equal(api.watchlistNativeReadBackup(id,0),null);
});

test('Android backup rejects UTF-8 data over 4 MiB before opening a file', () => {
  const script=read('android/app/src/main/assets/watchlist-native-playback.js');
  const vm=require('node:vm'),alerts=[];
  const sandbox={window:{},location:{href:''},TextEncoder,alert:message=>alerts.push(message)};
  vm.runInNewContext(script,sandbox);
  const backup={format:'watchlist-full-backup',formatVersion:1,state:{notes:{id:'\u044f'.repeat(2200000)}}};
  const text=JSON.stringify(backup),limit=4*1024*1024;
  assert.ok(text.length<limit&&Buffer.byteLength(text,'utf8')>limit);
  assert.equal(sandbox.window.watchlistNativeExportBackup(backup),true);
  assert.equal(sandbox.location.href,'');
  assert.match(alerts[0],/слишком большая.*браузерную версию/);
  assert.match(read('android/app/src/main/java/io/github/aganunu/watchlistnative/MainActivity.java'),/if\(encoded.length>BACKUP_LIMIT\)/);
});
test('staging rewrites only approved storage identifiers and preserves every API path', () => {
  const {buildStaging,isolateStorageKeys}=require('../tools/build_staging.cjs');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'watchlist-native-rpc-'));
  try{
    buildStaging(dir,'sb_publishable_isolated_fixture','',{native:true});
    const bundled=fs.readFileSync(path.join(dir,'index.html'),'utf8');
    assert.match(bundled,/\/rest\/v1\/rpc\/watchlist_remote_media/);
    assert.match(bundled,/\/rest\/v1\/rpc\/watchlist_remote_control/);
    assert.doesNotMatch(bundled,/\/rpc\/watchlist_staging_remote_/);
    assert.match(bundled,/watchlist_staging_b34_provider_preferences/);
    assert.match(bundled,/'watchlist_staging_b39_source_memory_v1'/);
    assert.match(bundled,/'watchlist_staging_b113_commons'/);
    assert.doesNotMatch(bundled,/'watchlist_b113_commons'/);
    assert.doesNotMatch(bundled,/'watchlist_b39_source_memory_v1'/);
    assert.equal(isolateStorageKeys("'watchlist_b39_source_memory_v1'"),"'watchlist_staging_b39_source_memory_v1'");
    const paths=text=>[...new Set(text.match(/\/rest\/v1\/[a-z0-9_/]+/g))].sort();
    assert.deepEqual(paths(bundled),paths(html));
    assert.equal(isolateStorageKeys("'watchlist_remote_media' 'watchlist_state' 'watchlist_unknown'"),"'watchlist_remote_media' 'watchlist_state' 'watchlist_unknown'");
    assert.equal(isolateStorageKeys("'watchlist_v3' 'watchlist_b16_search_history:'"),"'watchlist_staging_v3' 'watchlist_staging_b16_search_history:'");
    for(const marker of ['watchlistNativeRemoteStep','watchlistNativeOffer','watchlistNativeExportBackup','online-provider','home-engine','torrserver']){
      assert.ok(bundled.includes(marker),marker+' remains unchanged in the native bundle');
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('manifest keeps the installed PWA identity', () => {
  assert.equal(manifest.id, './?appv=563');
  assert.equal(manifest.start_url, './?appv=563');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
});

test('service worker validates the canonical shell before caching it', () => {
  assert.match(sw, /const CACHE = 'watchlist-beta108-media-integration-3'/);
  assert.match(sw, /const BUILD_MARKER = 'beta108-media-integration-3'/);
  assert.match(sw, /responseHasCurrentBuild\(canonical\)/);
  assert.match(sw, /throw new Error\(`Canonical shell is missing build marker/);
  assert.match(sw, /response\.ok && isCanonical && await responseHasCurrentBuild\(response\)/);
});

test('service worker never handles Auth writes or arbitrary cross-origin traffic', () => {
  assert.match(sw, /if \(request\.method !== 'GET'\) return/);
  assert.match(sw, /if \(url\.origin !== self\.location\.origin \|\| !STATIC_PATHS\.has\(url\.pathname\)\) return/);
  assert.doesNotMatch(sw, /supabase\.co|auth\/v1|rest\/v1/);
});

test('compatibility entry preserves query and hash with location.replace', () => {
  assert.match(redirect, /target\.search = location\.search/);
  assert.match(redirect, /target\.hash = location\.hash/);
  assert.match(redirect, /location\.replace\(target\.href\)/);
  assert.doesNotMatch(redirect, /watchlist_v3|localStorage|sessionStorage/);
});

test('recovery state is isolated from localStorage and cloud payload', () => {
  assert.match(html, /sessionStorage\.setItem\(CLOUD_RECOVERY_SESSION_KEY/);
  assert.doesNotMatch(html, /localStorage\.setItem\(CLOUD_RECOVERY_SESSION_KEY/);
  assert.match(html, /SYNC_FORBIDDEN_KEYS=.*tmdbToken.*watchlist_tmdb_key.*access_token.*refresh_token/);
  assert.match(html, /if\(loadCloudRecoverySession\(\)\)\{openCloudPasswordRecovery\(\);return\}/);
});

test('invalid recovery routes are replaced with canonical Home', () => {
  assert.match(html, /function canonicalizeInvalidRecoveryRoute\(\)\{[\s\S]*?writeAppRoute\('#home',\{replace:true,force:true\}\)/);
  assert.match(html, /route\.view==='recovery'&&!recovery[\s\S]*?canonicalizeInvalidRecoveryRoute\(\)/);
});

test('repository contains no service-role key or committed environment file', () => {
  const files = fs.readdirSync(root, {withFileTypes: true});
  assert.equal(files.some(entry => entry.name === '.env' || entry.name.startsWith('.env.')), false);
  for (const name of ['index.html', 'sw.js', 'supabase/functions/tmdb/index.ts']) {
    assert.doesNotMatch(read(name).toLowerCase(), /service[_-]?role|supabase_service/);
  }
});

test('tracked text files contain no obvious committed secret values', () => {
  const names = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'}).split('\0').filter(Boolean);
  const textExtensions = new Set(['.html', '.js', '.cjs', '.ts', '.json', '.md', '.py', '.yml', '.yaml', '.bat', '.webmanifest']);
  for (const name of names.filter(name => textExtensions.has(path.extname(name)))) {
    const source = read(name);
    assert.doesNotMatch(source, /sb_secret_[A-Za-z0-9_-]{16,}/, `${name} contains a Supabase secret key`);
    assert.doesNotMatch(source, /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, `${name} contains a JWT-like token`);
    assert.doesNotMatch(source, /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, `${name} contains a private key`);
  }
});

test('browser harness uses a pinned public dependency without Codex runtime paths', () => {
  const pkg = JSON.parse(read('package.json')), harness = read('tests/browser-regression.cjs');
  assert.equal(pkg.devDependencies['playwright-core'], '1.62.1');
  assert.doesNotMatch(harness, /codex-runtimes|NODE_PATH|\.cache[\\/]codex/i);
});

test('TV spatial navigation stays runtime-only and protects editable controls', () => {
  assert.match(html, /const TV_FOCUSABLE=/);
  assert.match(html, /function tvDirectionalCandidate\(/);
  assert.match(html, /function tvVisibleGlobalNavigation\(/);
  assert.match(html, /function tvNavigationCandidates\([\s\S]*?tvVisibleGlobalNavigation\(\)/);
  assert.match(html, /function handleTvDirection\([\s\S]*?if\(isTvEditable\(event\.target\)\)return/);
  assert.match(html, /function handleTvBack\(/);
  assert.match(html, /const tvAutofocus=tvKeyboardMode/);
  assert.match(html, /function initialModalFocus\(\)\{const candidates=tvFocusableElements/);
  assert.match(html, /tvViewFocusMemory=new Map\(\)/);
  assert.doesNotMatch(html, /localStorage\.setItem\([^\n]*tv(?:Focus|Navigation)/i);
});

test('automatic sync has one rollback switch and explicit critical mutation origins', () => {
  assert.match(html, /const AUTO_SYNC_V1_ENABLED=/);
  assert.match(html, /SYNC_ORIGINS=Object\.freeze\([\s\S]*CONFLICT:'conflict-resolution'/);
  assert.match(html, /saveState\(\{origin:SYNC_ORIGINS\.CLOUD,reason:'cloud-pull'\}\)/);
  assert.match(html, /saveState\(\{origin:SYNC_ORIGINS\.PLAYBACK,reason:'playback-progress'\}\)/);
  assert.match(html, /saveState\(\{origin:SYNC_ORIGINS\.IMPORT,reason:`backup-\$\{mode\}`\}\)/);
  assert.match(html, /saveState\(\{origin:SYNC_ORIGINS\.UNDO_CLOUD,reason:'undo-cloud-pull'\}\)/);
  assert.match(html, /saveState\(\{origin:SYNC_ORIGINS\.TAB,reason:'storage-safe-merge'\}\)/);
  assert.match(html, /saveState\(\{origin:SYNC_ORIGINS\.CONFLICT,reason:'automatic-safe-merge'\}\)/);
});

test('sync writes user state before optional metadata and excludes sensitive fields', () => {
  const save = html.match(/function saveState\([\s\S]*?\n\}/)?.[0] || '';
  assert.ok(save.indexOf('localStorage.setItem(STORAGE_KEY') >= 0);
  assert.ok(save.indexOf('localStorage.setItem(STORAGE_KEY') < save.indexOf('markCloudDirty'));
  assert.match(html, /SYNC_FORBIDDEN_KEYS=.*tmdbToken.*watchlist_tmdb_key.*access_token.*refresh_token/);
  assert.doesNotMatch(html, /canonicalSyncState[\s\S]{0,500}(?:access_token|refresh_token|sourceUrl|blob:)/);
});

test('auto sync uses revision CAS, foreground polling, lease and recovery isolation', () => {
  assert.match(html, /p_expected_revision:Number\(expectedRevision\)\|\|0/);
  assert.match(html, /document\.visibilityState==='visible'/);
  assert.match(html, /AUTO_SYNC_POLL_MS=60000/);
  assert.match(html, /AUTO_SYNC_RETRY_STEPS=.*\[5000,15000,30000,60000,300000\]/);
  assert.match(html, /CLOUD_LEASE_KEY='watchlist_supabase_sync_lease'/);
  assert.match(html, /if\(loadCloudRecoverySession\(\)\)\{if\(manual\)openCloudPasswordRecovery\(\);return false\}/);
  assert.doesNotMatch(html, /BroadcastChannel|postgres_changes|realtime\.channel/);
});


test('Beta 23 experience module preserves UTF-8 labels', () => {
  assert.ok(html.includes("if(!it){host.hidden=true;delete host.dataset.itemId;return}host.dataset.itemId=idFor(it);$('#b23PreviewTitle').textContent=it.title||'Без названия';"));
  assert.ok(html.includes("const r=b16Rating(ratingOf(it)),personal=b20Rating(it),runtime=b16Duration(it),facts=[it.type==='S'?'Сериал':'Фильм',it.year,r===null?'':`${b16Rating(it.tmdb_rating)!==null?'TMDB':'Рейтинг каталога'} ${r.toFixed(1)}`,personal===null?'':`Моя оценка ${personal}/10`,runtime===null?'':`${runtime} мин`,...(b16Genres(it).slice(0,3))].filter(Boolean);"));
  assert.ok(html.includes("$('#b23PreviewFacts').textContent=facts.join(' · ');$('#b23PreviewDesc').textContent=String(it.desc||'Описание пока отсутствует.').slice(0,420);const next=it.type==='S'?b20NextEpisode(b17SeasonList(it),b23CEpisodeLookup(it)):null;$('#b23PreviewState').textContent=isWatched(it)?'Просмотрено':next?.kind==='episode'?'Следующая непросмотренная: '+episodeCode(next.season,next.episode):next?.kind==='complete'?'Все известные серии отмечены':'Не просмотрено';"));
  assert.ok(html.includes("function b23CSetupSettings(){const status=$('#watchlistLayoutStatus');for(const [id,key] of [['b23PreviewEnabled','preview'],['b23LightMode','light']]){const el=document.getElementById(id);if(!el)continue;el.checked=b23CLayout()[key];el.onchange=()=>{const next={...b23CLayout(),[key]:el.checked};if(!b16Save('watchlist_b23_experience',next)){el.checked=b23CLayout()[key];status.textContent='Не удалось сохранить настройку.';return}b23CApplyLayout();b23CRefreshPreview()}}}"));
  assert.ok(html.includes("function b23CDetailProgress(it){if(!it||it.type!=='S')return '';const rows=b23CSeasonProgress(b17SeasonList(it),b23CEpisodeLookup(it));if(!rows.length)return '';const known=rows.filter(x=>x.total!==null),total=known.reduce((n,x)=>n+x.total,0),watched=known.reduce((n,x)=>n+x.watched,0);if(!total)return '<p class=\"detail-viewing-note\">Число серий пока неизвестно.</p>';return `<div class=\"b23c-series-progress\"><b>Отмечено ${watched} из ${total} известных серий</b>${known.length!==rows.length?'<small>Часть сезонов без данных о числе серий.</small>':''}<progress max=\"${total}\" value=\"${watched}\" aria-label=\"Отмечено ${watched} из ${total} известных серий\"></progress><details><summary>По сезонам</summary>${rows.map(x=>`<div>Сезон ${x.season}: ${x.total===null?'число серий неизвестно':`${x.watched} / ${x.total}`}</div>`).join('')}</details></div>`}"));
  assert.ok(html.includes("function b23DHideButton(row,key,owner,active,onHide){const button=document.createElement('button');button.type='button';button.className='small-btn';button.textContent='Не интересует';const status=document.createElement('small');status.setAttribute('role','status');row.append(button,status);button.onclick=()=>{if(!active()||!row.isConnected)return;if(b23DHide(key,owner)){onHide();const next=row.nextElementSibling?.querySelector('button')||row.previousElementSibling?.querySelector('button')||$('#externalDiscoveryResetHidden')||$('#externalDiscoveryMore');row.remove();if(next)focusTvElement(next)}else status.textContent='Не удалось скрыть карточку.'};return row}"));
  assert.ok(html.includes("function b23ESetupPreference(){const el=$('#b23SourcePreference');if(!el)return;el.value=b23EFormatPreference();el.onchange=()=>{if(!b16Save('watchlist_b23_source_format',el.value)){el.value=b23EFormatPreference();$('#watchlistLayoutStatus').textContent='Не удалось сохранить предпочтение источника.'}}}"));
});
