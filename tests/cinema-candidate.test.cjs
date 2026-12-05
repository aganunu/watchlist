'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','index.html'),'utf8');
function section(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return html.slice(a,b)}
const movie={kind:'movie',mediaType:'movie',tmdbId:42,identityKey:'tmdb:movie:42'};
const endpoint='https://catalog.example/sources';
function fixture(){
  let calls=[],owner='A',revision=0,serial=0;
  const ctx=vm.createContext({AbortController,DOMException,URL,fetch,organizerOwner:()=>owner,b24Endpoints:()=>[endpoint],
    B24Online:{identity:t=>t?{media:t.mediaType,tmdbId:t.tmdbId}:null},
    get b109ProviderRevision(){return revision},
    b106LookupAll:async(ep,target,fetcher,signal,progress,{fresh}={})=>{
      calls.push({target:target.tmdbId,fresh});if(signal.aborted)throw new DOMException('aborted','AbortError');
      const rows=[{url:`https://video.example/${++serial}.mp4`,expiresAt:Date.now()+60000}];
      return {rows,observed:rows,total:1,failed:0,reports:[{status:'found'}]};
    }});
  vm.runInContext(section('const b108OnlineCache=new Map();','const b109TorrentCache=new Map();'),ctx);
  return {ctx,calls,setOwner:x=>owner=x,rev:()=>revision++};
}
test('detail retry bypasses both online result cache and underlying catalogue cache',async()=>{
  const {ctx,calls}=fixture(),signal=new AbortController().signal;
  const first=await ctx.b108LookupOnline([endpoint],movie,signal,null,{prefetch:true});
  const cached=await ctx.b108LookupOnline([endpoint],movie,signal,null,{prefetch:true});
  assert.equal(first.rows[0].url,cached.rows[0].url);assert.equal(calls.length,1);
  const fresh=await ctx.b108LookupOnline([endpoint],movie,signal,null,{prefetch:true,fresh:true});
  assert.notEqual(first.rows[0].url,fresh.rows[0].url);assert.equal(calls.length,2);assert.equal(calls[1].fresh,true);
  const chooser=await ctx.b108LookupOnline([endpoint],movie,signal);
  assert.equal(chooser.rows[0].url,fresh.rows[0].url);assert.equal(calls.length,2);
});
test('online cache remains scoped to account, exact target and settings revision',async()=>{
  const f=fixture(),signal=new AbortController().signal,lookup=t=>f.ctx.b108LookupOnline([endpoint],t,signal,null,{prefetch:true});
  await lookup(movie);await lookup(movie);assert.equal(f.calls.length,1);
  await lookup({...movie,tmdbId:43});f.setOwner('B');await lookup(movie);f.rev();await lookup(movie);
  assert.equal(f.calls.length,4);
});
test('aborted refresh cannot populate the result cache',async()=>{
  const {ctx,calls}=fixture(),controller=new AbortController();controller.abort();
  await assert.rejects(ctx.b108LookupOnline([endpoint],movie,controller.signal,null,{prefetch:true,fresh:true}),{name:'AbortError'});
  const result=await ctx.b108LookupOnline([endpoint],movie,new AbortController().signal,null,{prefetch:true});
  assert.equal(result.rows.length,1);assert.equal(calls.length,1);
});
test('fresh option is propagated to both online and torrent jobs; partial providers are not healthy',async()=>{
  let calls=[];
  const ctx=vm.createContext({playbackProgressKey:()=>movie.identityKey,homeEngineSources:new Map(),homeEngineAvailability:()=>false,
    b108LookupOnline:async(...args)=>{calls.push(['online',args[4].fresh]);return {rows:[],reports:[],failed:0}},
    b109TorrentCatalogue:async(...args)=>{calls.push(['torrent',args[1].fresh]);return Object.assign([],{diagnostics:[{status:'partial'}]})},
    b25CatalogEntries:()=>[],B25Profiles:{candidates:()=>[],find:()=>null},B25Catalog:{candidates:()=>[]}});
  vm.runInContext(section('function b108DetailProviderJobs','function b108ShowDetailSources'),ctx);
  const jobs=ctx.b108DetailProviderJobs(movie,{endpoints:[endpoint],home:'',profiles:{},torrCatalogue:'https://catalog.example/list.json'},new AbortController().signal,()=>{},{fresh:true});
  const result=await Promise.all(jobs.map(x=>x.run()));
  assert.deepEqual(calls,[['online',true],['torrent',true]]);assert.equal(result[1].failed,true);
});

test('a late detail prefetch cannot repopulate the cache after a chooser refresh',async()=>{
  const {ctx}=fixture(),signal=new AbortController().signal;
  let finishOld;
  const old=ctx.b106LookupAll;
  ctx.b106LookupAll=(...args)=>new Promise(resolve=>{finishOld=()=>resolve(old(...args))});
  const pending=ctx.b108LookupOnline([endpoint],movie,signal,null,{prefetch:true});
  ctx.b106LookupAll=old;
  const refreshed=await ctx.b108LookupOnline([endpoint],movie,signal,null,{fresh:true});
  finishOld();
  const stale=await pending;
  const next=await ctx.b108LookupOnline([endpoint],movie,signal);
  assert.notEqual(stale.rows[0].url,refreshed.rows[0].url);
  assert.notEqual(next.rows[0].url,stale.rows[0].url);
});
