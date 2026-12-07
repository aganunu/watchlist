const {test}=require('node:test'),a=require('node:assert/strict'),p=require('./torr-profiles.cjs'),t=require('./torr-core.cjs');
const local='http://127.0.0.1:8090',home='http://192.168.1.10:8090',remote='https://private.example.test',raw={mode:'auto',local,home,remote};
test('legacy address migrates without changing connection',()=>{a.deepEqual(p.normalize(null,home),{mode:'auto',local:'',home,remote:''});a.equal(p.normalize(null,local).local,local)});
test('online-only never returns a torrent endpoint',async()=>{a.deepEqual(p.candidates({...raw,mode:'online'}),[]);a.equal(await p.find({...raw,mode:'online'},{diagnose:()=>a.fail('network')}),null)});
test('strict modes never silently select another server',()=>{for(const k of p.slots)a.deepEqual(p.candidates({...raw,mode:k}),[raw[k]]);a.deepEqual(p.candidates({...raw,mode:'local',local:''}),[])});
test('auto tries only configured profiles in order, read-only',async()=>{const calls=[];const r=await p.find(raw,{diagnose:async v=>{calls.push(v);if(v===local)throw Error('offline');return {version:'MatriX.142.2'}},list:async v=>{a.equal(v,home);return []}});a.equal(r.server,home);a.deepEqual(calls,[local,home])});
test('auto falls back after invalid list but never invokes writes',async()=>{const r=await p.find(raw,{diagnose:async()=>({}),list:async v=>{if(v!==remote)throw Error('bad list');return []}});a.equal(r.server,remote)});
test('abort and config change prevent probing another endpoint',async()=>{const ctl=new AbortController();await a.rejects(p.find(raw,{signal:ctl.signal,diagnose:async v=>{a.equal(v,local);ctl.abort();throw Error('offline')}}));let valid=true;await a.rejects(p.find(raw,{valid:()=>valid,diagnose:async v=>{a.equal(v,local);valid=false;return {}} ,list:()=>a.fail('stale')}))});
test('remote is HTTPS DNS only, no credentials, token, custom path',()=>{a.equal(p.slot(remote),'remote');for(const v of ['http://public.example','https://8.8.8.8','https://x:y@private.example','https://private.example/?token=x','https://private.example/api','https://a.local'])a.throws(()=>t.base(v));a.deepEqual(p.candidates({mode:'remote',remote:local}),[])});
test('a removed profile cannot be resurrected from legacy storage',()=>{a.deepEqual(p.candidates(p.normalize({mode:'auto',local:''},local)),[])});
test('remote stream uses exactly configured TLS origin',()=>{const h='a'.repeat(40),rows=t.normalize([{hash:h,file_stats:[{id:2,path:'x.mp4'}]}]);const s=t.source(remote,rows,h,2);a.equal(new URL(s.url).origin,remote);a.equal(s.format,'mp4')});


test('bundled shell uses only the native bridge and keeps external profiles available', async()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const html=fs.readFileSync(require('node:path').join(__dirname,'../../index.html'),'utf8');
  const code=html.slice(html.indexOf('const B25Torr='),html.indexOf('// Beta25 D/E/G'));
  const calls=[];
  const context=vm.createContext({URL,AbortController,setTimeout,clearTimeout,fetch:()=>a.fail('network fetch'),
    watchlistEmbeddedTorrRequest:async(path,body)=>{
      calls.push(path);
      if(path==='/echo')return 'MatriX.152';
      a.equal(body.action,'list');
      return JSON.stringify([{hash:'a'.repeat(40),file_stats:[{id:2,path:'Episode.mkv'}]}]);
    }});
  const [core,profiles]=vm.runInContext(code+'\n[B25Torr,B25Profiles]',context);
  a.deepEqual([...profiles.candidates({...raw,embedded:true})],[core.ENGINE,local,home,remote]);
  a.deepEqual([...profiles.candidates({...raw,mode:'local',embedded:true})],[local]);
  const fallback=await profiles.find({...raw,embedded:true},{diagnose:async v=>{if(v===core.ENGINE)throw Error('offline');return {version:'MatriX.142'}},list:async()=>[]});
  a.equal(fallback.server,local);
  a.deepEqual([...profiles.candidates({mode:'online',embedded:true})],[]);
  const found=await profiles.find({...raw,embedded:true});
  a.equal(found.diag.native,true);
  a.equal(core.source(found.server,found.rows,'a'.repeat(40),2).format,'mkv');
  a.deepEqual(calls,['/echo','/torrents']);
  delete context.watchlistEmbeddedTorrRequest;
  a.throws(()=>core.base(core.ENGINE));
});
