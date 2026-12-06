'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(process.env.WATCHLIST_TEST_HTML||path.join(__dirname,'..','index.html'),'utf8');
const a=html.indexOf('// Beta80: explicit'),b=html.indexOf('const B25_SERVER_KEY=',a);assert(a>=0&&b>a);
const c=vm.createContext({URL,document:{documentElement:{dataset:{}}},b16Load:()=>'',b25Server:()=>'',B25Catalog:{candidates:()=>[]},b25CatalogEntries:()=>[],b141Connections:()=>[]});vm.runInContext(html.slice(a,b),c);
test('only opt-in public HTTPS catalogue URLs',()=>assert.equal(c.b80PublicCatalogUrl(' https://media.example.org/catalog.json '),'https://media.example.org/catalog.json'));
for(const v of ['http://example.org/cat','https://user:pass@example.org/cat','https://example.org/cat?token=x','https://example.org/cat#token','https://example.org:8443/cat','https://127.0.0.1/cat','https://localhost/cat','https://server.local/cat','https://[::1]/cat'])test('reject unsafe endpoint '+v,()=>assert.equal(c.b80PublicCatalogUrl(v),''));
test('no automatic configured endpoint by default',()=>assert.equal(c.b80CatalogSetting(),''));
test('only TV prioritizes torrent and only with a configured server',()=>{c.b25Server=()=> 'local';c.B25Catalog.candidates=()=>[{}];assert.equal(c.b80PreferredMode({},'all'),'all');c.document.documentElement.dataset.watchlistNativeTv='true';assert.equal(c.b80PreferredMode({},'all'),'torrent');c.b25Server=()=>'';assert.equal(c.b80PreferredMode({},'online'),'online')});
test('TV uses saved catalogue, not unrelated source when no matching file',()=>{c.b25Server=()=> 'local';c.B25Catalog.candidates=()=>[];c.b16Load=()=>'';assert.equal(c.b80PreferredMode({},'all'),'all');c.b16Load=()=> 'https://media.example.org/catalog.json';assert.equal(c.b80PreferredMode({},'all'),'torrent')});
test('missing catalogues explain TMDB is metadata rather than video',()=>{assert.match(c.b80NoSourcesHint(false,false,false),/TMDB/);assert.equal(c.b80NoSourcesHint(true,false,false),'');assert.equal(c.b80NoSourcesHint(false,true,false),'');assert.equal(c.b80NoSourcesHint(false,false,true),'')});

test('torrent connection file uses the same URL policy without silent activation',()=>{
  const base={format:'watchlist-torrent-connection',version:1,endpoint:'https://media.example.org/torznab/v1/catalog.json'};
  assert.equal(c.b108TorrentConnection(JSON.stringify(base)),base.endpoint);
  for(const entry of [{...base,credentials:'extra'},{...base,version:2},{...base,endpoint:base.endpoint+'?token=hidden'},null,[]]){
    assert.throws(()=>c.b108TorrentConnection(JSON.stringify(entry)));
  }
});
