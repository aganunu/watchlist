const assert = require('node:assert/strict');
const fs = require('node:fs');
const {test} = require('node:test');
const vm = require('node:vm');
const {generateKeyPairSync, sign, webcrypto} = require('node:crypto');

const html = fs.readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
const core = html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0];
const section = html.slice(html.indexOf('const B120_BUILTIN_PROVIDERS='), html.indexOf('const b108OnlineCache='));
const key = generateKeyPairSync('ec', {namedCurve:'prime256v1'});
const config = {url:'https://registry.example.org/catalogue.json',publicKey:key.publicKey.export({format:'jwk'})};
const second = {media:'tv',tmdbId:123,season:2,episode:2};
const licensed = {
  target:second, title:'An authorized episode', year:2020, license:'CC BY 4.0',
  sourcePage:'https://commons.wikimedia.org/wiki/File:Authorized_episode.webm',
  sources:[{url:'https://upload.wikimedia.org/wikipedia/commons/a/a0/episode.webm',format:'webm',attribution:'Fixture'}],
};

function signRegistry(revision, overrides={}) {
  const now=Date.now();
  const data={schema:1,revision,issuedAt:now-60000,expiresAt:now+60000,commons:false,
    providers:[{id:'open-episodes',name:'Open episodes',items:[licensed]}],...overrides};
  const payload=Buffer.from(JSON.stringify(data));
  return {alg:'ES256',payload:payload.toString('base64url'),
    signature:sign('sha256',payload,{key:key.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url')};
}

function fixture({initial=null,network=null}={}) {
  let stored=initial, invalidations=0, reads=0;
  const context=vm.createContext({
    URL, Date, TextDecoder, Uint8Array, atob, clearTimeout,DOMException,AbortController,crypto:webcrypto,
    setTimeout:(fn,delay)=>setTimeout(fn,delay).unref(), b100OpenRows:()=>[],
    document:{getElementById:()=>({textContent:JSON.stringify(config)}),addEventListener(){}},
    b16Load:()=>stored,b16Save:(_,value)=>{stored=value;return true},
    b109InvalidateProviders:()=>invalidations++,
    fetch:async(url,options)=>{
      reads++;assert.equal(url,config.url);
      assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
      return network?new Response(JSON.stringify(network),{headers:{'content-type':'application/json'}}):new Response(null,{status:503});
    },
  });
  vm.runInContext(core+'\n'+section,context);
  return {eval:code=>vm.runInContext(code,context), stored:()=>stored, invalidations:()=>invalidations, reads:()=>reads};
}

test('verifies ES256 and exact episode identity using existing catalogue index',async()=>{
  const f=fixture({network:signRegistry(2)});
  const first=f.eval('b120ProviderRefresh()');
  assert.equal(first,f.eval('b120ProviderRefresh()'));
  await first;
  assert.equal(f.reads(),1);
  assert.equal(f.invalidations(),1);
  assert.equal(f.eval("B24Online.openFilms({kind:'episode',mediaType:'tv',tmdbId:123,seasonNumber:2,episodeNumber:2}).length"),1);
  assert.equal(f.eval("B24Online.openFilms({kind:'episode',mediaType:'tv',tmdbId:123,seasonNumber:2,episodeNumber:3}).length"),0);
  assert.equal(f.eval('b120ManagedFilms().length'),3);
});

test('rejects older, corrupt, expired and unlicensed updates while retaining the last authenticated revision',async()=>{
  const good=signRegistry(5);
  const tampered={...signRegistry(6),signature:signRegistry(7).signature};
  const wrongOrigin=signRegistry(7,{providers:[{id:'other',name:'Other',items:[{...licensed,
    sources:[{...licensed.sources[0],url:'https://unapproved.example/episode.webm'}]}]}]});
  for(const network of [signRegistry(4),tampered,
    signRegistry(6,{issuedAt:Date.now()-4000,expiresAt:Date.now()-1000}),wrongOrigin,null]){
    const f=fixture({initial:good,network});
    await f.eval('b120ProviderRefresh()');
    assert.equal(f.eval('b120Registry.revision'),5);
    assert.equal(f.stored(),good);
  }
  const expired=signRegistry(9,{issuedAt:Date.now()-4000,expiresAt:Date.now()-1000});
  const f=fixture({initial:expired,network:signRegistry(8)});
  await f.eval('b120ProviderRefresh()');
  assert.equal(f.eval('b120Registry'),null);
  assert.equal(f.eval('b120ManagedFilms().length'),3);
  assert.equal(f.stored(),expired);
});

test('rolls content back only as a later signed revision',async()=>{
  const f=fixture({initial:signRegistry(8),network:signRegistry(9,{providers:[],commons:true})});
  await f.eval('b120ProviderRefresh()');
  assert.equal(f.eval('b120Registry.revision'),9);
  assert.equal(f.eval('b120Registry.entries.size'),0);
  assert.equal(f.eval('b120Registry.commons'),true);
  assert.equal(f.eval('b120ManagedFilms().length'),3);
});

test('device ranking keeps unknown sources and adapts to decoder, language and data saving',()=>{
  const rank = vm.runInNewContext(html.slice(html.indexOf('function b35ResPixels'),html.indexOf('// Beta 38: online chooser'))+'\nb120RankSources');
  const rows=[
    {label:'4K HDR',audio:'English',quality:'2160p',technical:{hdr:'HDR10',videoCodec:'HEVC',bitrateBps:12000000}},
    {label:'1080 English',audio:'English',quality:'1080p',technical:{videoCodec:'H.264',sizeBytes:200000000}},
    {label:'1080 Russian',audio:'Русский',quality:'1080p',technical:{videoCodec:'H.264',subtitleLanguages:['ru']}},
    {label:'economical',quality:'480p',technical:{bitrateBps:750000,sizeBytes:10000000}},
    {label:'unknown'},
  ];
  const device={hdr:false,heights:{hevc:1080,h264:1080},audio:'ru',text:'ru'};
  const ranked=rank(rows,{connection:{downlink:30},device});
  assert.equal(ranked[0].label,'1080 Russian');
  assert.equal(ranked.length,rows.length);
  assert.equal(rank(rows,{connection:{saveData:true,downlink:1.4},device})[0].label,'economical');
  assert.equal(rank(rows,{connection:{downlink:30},device:{hdr:true,heights:{hevc:2160}}})[0].label,'4K HDR');
});
