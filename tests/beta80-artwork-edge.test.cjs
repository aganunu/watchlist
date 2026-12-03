'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const source=fs.readFileSync(process.env.WATCHLIST_ARTWORK_TS||path.join(__dirname,'..','supabase/functions/tmdb-artwork/index.ts'),'utf8');
const stripped=stripTypeScriptTypes(source).replaceAll('export function','function');
const c=vm.createContext({Response,Request,Headers,TextDecoder,Uint8Array,AbortSignal,URL,fetch,Date});vm.runInContext(stripped,c);
const root='https://staging.example.org',endpoint=root+'/functions/v1/tmdb-artwork',image='/t/p/w500/abc.jpg';
const bytes=new Uint8Array(12);bytes.set([255,216,255]);
function req(body={path:image},auth=true,method='POST'){return new Request(endpoint,{method,headers:auth?{authorization:'Bearer fixture-session',apikey:'fixture-key','content-type':'application/json'}:{'content-type':'application/json'},body:method==='POST'?JSON.stringify(body):undefined});}
function fixture(opts={}){const calls=[];let now=100;const handler=c.createArtworkHandler({supabaseUrl:root,now:()=>now,fetcher:async(url,init)=>{calls.push({url,init});if(url===root+'/auth/v1/user')return opts.unauthorized?new Response('{}',{status:401}):Response.json({id:'fixture-account'});if(opts.failure)return new Response('fail',{status:403});return new Response(opts.bytes||bytes,{headers:{'content-type':opts.mime||'image/jpeg'}})}});return {handler,calls,tick:()=>{now+=61000}};}
test('valid exact TMDB path only',()=>assert.equal(c.artworkPath(image),image));
for(const value of ['https://image.tmdb.org'+image,'/t/p/w500/../x.jpg','/t/p/w500/x.jpg?x=1','/t/p/w500/x.svg','/t/p/original/x.jpg','//evil.test/x.jpg'])test('reject path '+value,()=>assert.equal(c.artworkPath(value),null));
test('auth is required before any upstream request',async()=>{const f=fixture();assert.equal((await f.handler(req(undefined,false))).status,401);assert.equal(f.calls.length,0)});
test('malformed paths and extra fields rejected before network',async()=>{const f=fixture();assert.equal((await f.handler(req({path:image,host:'evil'}))).status,400);assert.equal((await f.handler(req({path:'https://evil.test/a.jpg'}))).status,400);assert.equal(f.calls.length,0)});
test('invalid session never fetches image',async()=>{const f=fixture({unauthorized:true});assert.equal((await f.handler(req())).status,401);assert.equal(f.calls.length,1)});
test('verified image no auth leakage, no redirect, no persistent cache',async()=>{const f=fixture();const r=await f.handler(req());assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/jpeg');assert.equal(r.headers.get('cache-control'),'no-store');assert.deepEqual(new Uint8Array(await r.arrayBuffer()),bytes);assert.equal(f.calls[1].url,'https://image.tmdb.org'+image);assert.equal(f.calls[1].init.redirect,'error');assert.equal(f.calls[1].init.headers.authorization,undefined);assert.equal(f.calls[1].init.headers.apikey,undefined)});
test('wrong content type, magic, or upstream status never success',async()=>{for(const cfg of [{mime:'text/html'},{bytes:new Uint8Array(12)},{failure:true}]){const f=fixture(cfg);assert.notEqual((await f.handler(req())).status,200)}});
test('oversized stream not forwarded',async()=>{const f=fixture({bytes:new Uint8Array(2097153)});assert.notEqual((await f.handler(req())).status,200)});
test('per-account rate limit recovers after window',async()=>{const f=fixture();for(let i=0;i<60;i++)assert.equal((await f.handler(req())).status,200);assert.equal((await f.handler(req())).status,429);f.tick();assert.equal((await f.handler(req())).status,200)});
test('preflight is allowed; GET cannot proxy',async()=>{const f=fixture();assert.equal((await f.handler(req(undefined,false,'OPTIONS'))).status,204);assert.equal((await f.handler(req(undefined,true,'GET'))).status,405);assert.equal(f.calls.length,0)});
