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

function fixture({initial=null,backup=null,network=null,trust=config}={}) {
  let stored=initial, recovery=backup, invalidations=0, reads=0;
  const context=vm.createContext({
    URL, Date, TextDecoder, Uint8Array, atob, clearTimeout,DOMException,AbortController,crypto:webcrypto,
    setTimeout:(fn,delay)=>setTimeout(fn,delay).unref(), b100OpenRows:()=>[],
    document:{getElementById:()=>({textContent:JSON.stringify(trust)}),addEventListener(){}},
    b16Load:key=>key.endsWith('_backup')?recovery:stored,
    b16Save:(key,value)=>{if(key.endsWith('_backup'))recovery=value;else stored=value;return true},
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
  assert.equal(f.eval('b120ManagedFilms().length'),10);
  assert.ok(f.eval('b120ManagedFilms().some(film=>film.id===253777)'));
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
  assert.equal(f.eval('b120ManagedFilms().length'),10);
  assert.equal(f.stored(),expired);
});

test('rolls content back only as a later signed revision',async()=>{
  const f=fixture({initial:signRegistry(8),network:signRegistry(9,{providers:[],commons:true})});
  await f.eval('b120ProviderRefresh()');
  assert.equal(f.eval('b120Registry.revision'),9);
  assert.equal(f.eval('b120Registry.entries.size'),0);
  assert.equal(f.eval('b120Registry.commons'),true);
  assert.equal(f.eval('b120ManagedFilms().length'),10);
});

test('stores bounded skip marks only with the verified exact rendition',async()=>{
  const marks={intro:{startMs:15000,endMs:65000},credits:{startMs:200000,endMs:1000000}};
  const f=fixture({network:signRegistry(2,{providers:[{id:'open-episodes',name:'Open episodes',items:[{
    ...licensed,sources:[{...licensed.sources[0],segments:marks}]
  }]}]})});
  await f.eval('b120ProviderRefresh()');
  const found=f.eval("b120SignedRows({media:'tv',tmdbId:123,season:2,episode:2},'open-episodes')[0]?.segments");
  assert.deepEqual(JSON.parse(JSON.stringify(found)),{intro:marks.intro});
  assert.equal(f.eval("b120SignedRows({media:'tv',tmdbId:123,season:2,episode:3},'open-episodes').length"),0);
});

test('signed dynamic lookup sends optional title hints and restricts exact sources to licensed approved origins',async()=>{
  const connection={id:'open-lookup',name:'Open lookup',adapter:'lookup',endpoint:'https://publisher.example.org/lookup',hints:true,
    mediaOrigins:['https://video.example.org'],evidenceOrigins:['https://publisher.example.org']};
  const f=fixture({network:signRegistry(2,{providers:[],connections:[connection]})});
  await f.eval('b120ProviderRefresh()');
  const declared=f.eval("b141Connections('lookup')[0]");
  assert.equal(declared.endpoint,connection.endpoint);
  const target={kind:'episode',mediaType:'tv',tmdbId:123,seasonNumber:2,episodeNumber:2,title:'Локальное название',originalTitle:'Original title',year:'2020'};
  const payload={version:1,target:second,license:'CC BY 4.0',sourcePage:'https://publisher.example.org/copyright',attribution:'Publisher',sources:[
    {url:'https://video.example.org/ep2.mp4',format:'mp4'},{url:'https://unapproved.example.org/ep2.mp4',format:'mp4'}]};
  const accept=f.eval('B120Registry.acceptLookup');
  const lookup=f.eval('B24Online.lookup');
  const rows=await lookup(declared.endpoint,target,async raw=>{
    const url=new URL(raw);assert.equal(url.searchParams.get('title'),target.title);assert.equal(url.searchParams.get('originalTitle'),target.originalTitle);
    assert.equal(url.searchParams.get('year'),'2020');assert.equal(url.searchParams.get('episode'),'2');
    return new Response(JSON.stringify(payload),{headers:{'content-type':'application/json'}});
  },undefined,{hints:declared.hints,accept:(value,id,work)=>accept(value,id,work,declared)});
  assert.equal(rows.length,1);assert.equal(rows.partial,true);assert.match(rows[0].attribution,/Publisher · CC BY 4.0/);
  assert.throws(()=>accept({...payload,target:{...second,episode:3}},second,target,declared),/identity/);
  assert.throws(()=>accept({...payload,license:null},second,target,declared),/rights/);
  const unsafe=fixture({network:signRegistry(3,{providers:[],connections:[{...connection,endpoint:'https://192.168.1.1/search'}]})});
  await unsafe.eval('b120ProviderRefresh()');assert.equal(unsafe.eval('b120Registry'),null);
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

test('signed refresh is scoped to the same provider and episode and excludes bundled URLs',async()=>{
  const f=fixture({network:signRegistry(2)});
  await f.eval('b120ProviderRefresh()');
  assert.equal(f.eval("b120SignedRows({media:'tv',tmdbId:123,season:2,episode:2},'open-episodes').length"),1);
  assert.equal(f.eval("b120SignedRows({media:'tv',tmdbId:123,season:2,episode:3},'open-episodes').length"),0);
  assert.equal(f.eval("b120SignedRows({media:'tv',tmdbId:123,season:2,episode:2},'other-provider').length"),0);
  assert.equal(f.eval("B24Online.openFilms({kind:'movie',mediaType:'movie',tmdbId:9761})[0].managedProvider"),undefined);
});

test('native shell embeds only endpoint and public key with a distinct staging cache namespace',t=>{
  const os=require('node:os'),path=require('node:path');
  const {buildStaging}=require('../tools/build_staging.cjs');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'watchlist-registry-'));
  const configPath=path.join(temp,'config.json');
  const existing=process.env.WATCHLIST_PROVIDER_REGISTRY_CONFIG;
  t.after(()=>{
    if(existing===undefined)delete process.env.WATCHLIST_PROVIDER_REGISTRY_CONFIG;
    else process.env.WATCHLIST_PROVIDER_REGISTRY_CONFIG=existing;
    fs.rmSync(temp,{recursive:true,force:true});
  });
  fs.writeFileSync(configPath,JSON.stringify(config));
  process.env.WATCHLIST_PROVIDER_REGISTRY_CONFIG=configPath;
  buildStaging(path.join(temp,'output'),'sb_publishable_local_fixture','',{native:true});
  const shell=fs.readFileSync(path.join(temp,'output','index.html'),'utf8');
  const rule=JSON.parse(shell.match(/id="watchlist-provider-registry">([^<]+)<\/script>/)[1]);
  assert.equal(rule.url,config.url);
  assert.equal(rule.publicKey.x,config.publicKey.x);
  assert.equal(rule.publicKey.d,undefined);
  assert.match(shell,/'watchlist_staging_b120_registry'/);
  fs.writeFileSync(configPath,JSON.stringify({...config,publicKey:key.privateKey.export({format:'jwk'})}));
  assert.throws(()=>buildStaging(path.join(temp,'invalid'),'sb_publishable_local_fixture','',{native:true}),/public key/);
});

test('auto-next accepts a single compatible variant from the same signed provider',()=>{
  const f=fixture();
  const result=f.eval(`(()=>{
    const source={url:'https://upload.wikimedia.org/episode.webm',provider:'Open',managedProvider:'official',format:'webm',quality:'720p',audio:'en'};
    const next={...source,url:'https://upload.wikimedia.org/next.webm'};
    const other={...next,managedProvider:'unrelated'};
    const result={rows:[other,next,{...next,quality:'480p'}],total:2,failed:0};
    return [
      B24Online.autoCandidate(result,source)===next,
      B24Online.autoCandidate({...result,rows:[next,next]},source)===null,
      B24Online.autoCandidate({...result,failed:1},source)===null,
      B24Online.autoCandidate({...result,rows:[{...next,expiresAt:Date.now()+10000}]},source)===null
    ].every(Boolean);
  })()`);
  assert.equal(result,true);
});

test('metadata prefetch is deferred for slow connections and skipped for Data Saver',()=>{
  const code=html.match(/function b121PrefetchWindow\(connection\)\{[\s\S]*?\n\}/)[0];
  const window=vm.runInNewContext(code+'\nb121PrefetchWindow');
  assert.equal(window({saveData:true}),0);
  assert.equal(window({effectiveType:'2g'}),0);
  assert.equal(window({effectiveType:'3g'}),15);
  assert.equal(window({downlink:1.75}),15);
  assert.equal(window({effectiveType:'4g',downlink:15}),45);
});

test('rotation checks the key ID and signed release channel',async()=>{
  const publicKey=key.publicKey.export({format:'jwk'});
  const staging={...config,channel:'staging',keys:[{id:'current',publicKey},{id:'next',publicKey}]};
  const correct={...signRegistry(2,{channel:'staging'}),keyId:'next'};
  for(const envelope of [
    {...correct,keyId:'missing'},
    {...signRegistry(2,{channel:'production'}),keyId:'current'},
  ]){
    const f=fixture({network:envelope,trust:staging});
    await f.eval('b120ProviderRefresh()');
    assert.equal(f.eval('b120Registry'),null);
  }
  const f=fixture({network:correct,trust:staging});
  await f.eval('b120ProviderRefresh()');
  assert.equal(f.eval('b120Registry.revision'),2);
});

test('corrupt primary recovers only the signed backup and rejects a lower network revision',async()=>{
  const good=signRegistry(8);
  const f=fixture({initial:{alg:'ES256',signature:'invalid'},backup:good,network:signRegistry(7)});
  await f.eval('b120ProviderRefresh()');
  assert.equal(f.eval('b120Registry.revision'),8);
  assert.match(f.eval('b125RegistryDiagnostic()'),/Подписанный каталог №8/);
});

test('release tool prepares a versioned signed package without serializing key material',t=>{
  const os=require('node:os'),path=require('node:path');
  const {spawnSync}=require('node:child_process');
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'wl-release-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const configFile=path.join(temp,'config.json'),payloadFile=path.join(temp,'payload.json');
  const privateFile=path.join(temp,'key.pem'),output=path.join(temp,'out');
  fs.writeFileSync(configFile,JSON.stringify({url:'https://registry.example.org/registry.json',channel:'staging',keys:[{id:'current',publicKey:config.publicKey}]}));
  fs.writeFileSync(privateFile,key.privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600});
  fs.writeFileSync(payloadFile,Buffer.from(signRegistry(1,{channel:'staging'}).payload,'base64url'));
  const command=path.join(__dirname,'../tools/prepare-provider-release.cjs');
  const args=[command,configFile,payloadFile,'current',privateFile,output];
  const result=spawnSync(process.execPath,args,{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);
  assert.equal(fs.readFileSync(path.join(output,'registry.json'),'utf8'),fs.readFileSync(path.join(output,'registry-v1.json'),'utf8'));
  const meta=JSON.parse(fs.readFileSync(path.join(output,'release.json')));
  assert.equal(meta.revision,1);assert.equal(meta.channel,'staging');
  assert.equal(fs.readdirSync(output).includes('key.pem'),false);
  assert.notEqual(spawnSync(process.execPath,[...args.slice(0,-1),path.join(temp,'replay'),path.join(output,'registry.json')]).status,0);
  const root=fs.mkdtempSync(path.join(temp,'host-'));
  const promote=[path.join(__dirname,'../tools/install-provider-release.cjs'),configFile,output,root];
  const installed=spawnSync(process.execPath,promote,{encoding:'utf8'});
  assert.equal(installed.status,0,installed.stderr);
  assert.notEqual(spawnSync(process.execPath,promote).status,0);
  assert.deepEqual(fs.readFileSync(path.join(root,'registry.json')),fs.readFileSync(path.join(output,'registry.json')));
  fs.writeFileSync(path.join(root,'registry.json'),'interrupted write');
  const recovered=spawnSync(process.execPath,promote,{encoding:'utf8'});
  assert.equal(recovered.status,0,recovered.stderr);
  assert.deepEqual(fs.readFileSync(path.join(root,'registry.json')),fs.readFileSync(path.join(output,'registry.json')));
});
