'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8');
const core=html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0];
const fn=html.slice(html.indexOf('function b111ImportProviderPack('),html.indexOf('function b106ProviderSettings('));
const load=vm.runInNewContext(core+'\n'+fn+'\nb111ImportProviderPack',{URL,AbortController,TextDecoder,fetch,setTimeout,clearTimeout});
const item=(id='first',endpoint='https://media.example/sources')=>({version:1,id,name:id,adapter:'lookup',endpoint});
const pack=(...providers)=>({type:'watchlist-provider-pack',version:1,providers});
const empty=()=>({entries:[],disabled:[]});
test('package imports multiple declarative adapters atomically',()=>{const s=empty();const r=load(pack(item(),{...item('second','https://other.example/catalog'),adapter:'snapshot'}),s,[]);a.equal(r.entries.length,2);a.equal(r.entries[1].config.adapter,'snapshot');a.equal(s.entries.length,0);});
test('invalid second provider leaves existing settings unchanged',()=>{const s=empty();a.throws(()=>load(pack(item(),{...item('second'),script:'alert(1)'}),s,[]));a.equal(s.entries.length,0);});
test('duplicate ids and canonical endpoints are rejected',()=>{a.throws(()=>load(pack(item(),item('first','https://other.example/sources')),empty(),[]));a.throws(()=>load(pack(item(),item('second')),empty(),[]));});
test('legacy endpoint collision and capacity enforced',()=>{a.throws(()=>load(pack(item()),empty(),['https://media.example/sources']));a.throws(()=>load(pack(item()),empty(),['https://a.example/','https://b.example/','https://c.example/']));});
test('reject unexpected executable fields and embedded credentials',()=>{a.throws(()=>load({...pack(item()),script:'x'},empty(),[]));a.throws(()=>load(pack(item('first','https://user:pass@media.example/sources')),empty(),[]));});
test('existing disabled state preserved',()=>{const s={entries:[{config:item(),enabled:false}],disabled:['https://legacy.example/']};const r=load(pack(item('second','https://other.example/sources')),s,['https://legacy.example/']);a.equal(r.entries[0].enabled,false);a.equal(r.disabled[0],s.disabled[0]);});

const exportPack=vm.runInNewContext(core+'\n'+fn+'\nb108ExportProviderPack',{URL,AbortController,TextDecoder,fetch,setTimeout,clearTimeout});
test('export restores enabled manual and declared catalogues, without local state or disabled endpoints',()=>{
  const existing={entries:[{config:item('connected-catalogue-1'),enabled:true},{config:item('off','https://off.example/'),enabled:false}],disabled:['https://legacy-off.example/']};
  const result=exportPack(existing,['https://legacy-on.example/','https://legacy-off.example/']);
  a.equal(result.providers.length,2);
  a.equal(result.providers[1].id,'connected-catalogue-2');
  a.equal(result.providers[1].endpoint,'https://legacy-on.example/');
  a.equal(load(JSON.parse(JSON.stringify(result)),empty(),[]).entries.length,2);
  a.doesNotMatch(JSON.stringify(result),/off.example|disabled/);
  a.throws(()=>exportPack(empty(),[]));
});
