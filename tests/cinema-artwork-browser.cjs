// Exercise actual staging artwork fallback state with synthetic responses only.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const extract=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)+a.length));
const source=extract('function b80ArtworkPath','function openArtworkDiagnostics')+extract('function b80StartArtworkFallback','const B25_SERVER_KEY');
const executable=[process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&fs.existsSync(x));
let count=0;
function check(label,condition){assert.ok(condition,label);console.log('PASS '+label);count++}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:executable});
 try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>route.abort());
 await page.setContent('<button id="poster" style="width:140px;height:210px;background-image:url(https://image.tmdb.org/t/p/w185/fixture.jpg)">Film</button>');
 await page.evaluate(source=>{
 const script=document.createElement('script');script.textContent=`
 const SUPABASE_URL='https://wrzzovcutvugibduwwjm.supabase.co',SUPABASE_KEY='fixture-publishable';
 const LOCAL_NATIVE_CLOUD_FIXTURE=false;
 let cloudSession=null,calls=[],last='',directMode='fail',directCalls=0,held=[];
 const B100Artwork={last:''},$=s=>document.querySelector(s),loadCloudRecoverySession=()=>null,loadCloudSession=()=>null;
 function b100ArtRecord(field,status){B100Artwork.last=status;last=status}
 function b100ArtworkStatus(){return last}
 function login(id){cloudSession={user:{id},access_token:'synthetic-'+id,expires_at:Math.floor(Date.now()/1000)+3600}}
 window.fetch=async (url,options)=>{
   calls.push({url,auth:options.headers.Authorization,path:JSON.parse(options.body).path});
   // A valid 1x1 PNG. The actual blob is decoded by Chromium.
   const png=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
   return new Response(png,{headers:{'Content-Type':'image/png'}});
 };
 `+source+`
 const decodeImage=b102CheckImage;
 b102CheckImage=url=>{if(url.startsWith('blob:'))return decodeImage(url);directCalls++;if(directMode==='hold')return new Promise(resolve=>held.push(resolve));return Promise.resolve(directMode==='ok'?'OK':'недоступно')};
 b80StartArtworkFallback();`;
 document.body.append(script);
 },source);
 const missing=()=>page.locator('#poster').evaluate(e=>e.classList.contains('b112-artwork-missing'));
 await page.waitForFunction(()=>document.querySelector('#poster').classList.contains('b112-artwork-missing'));
 check('failed direct artwork keeps a visible placeholder without credentials',await missing()&&await page.evaluate(()=>calls.length===0));
 await page.evaluate(()=>{login('A');window.__b100RetryArtwork()});
 await page.waitForFunction(()=>document.querySelector('#poster').style.backgroundImage.includes('blob:'));
 check('authorized relay replaces failed poster only after decoding',!(await missing())&&await page.evaluate(()=>calls.length===1&&calls[0].auth==='Bearer synthetic-A'&&calls[0].path==='/t/p/w185/fixture.jpg'));
 await page.evaluate(()=>{login('B');window.__b100RetryArtwork()});
 await page.waitForFunction(()=>calls.length===2&&document.querySelector('#poster').style.backgroundImage.includes('blob:'));
 check('account switch invalidates old artwork and uses only new account',await page.evaluate(()=>calls[1].auth==='Bearer synthetic-B'));
 await page.evaluate(()=>{cloudSession=null;directMode='hold';window.__b100RetryArtwork()});
 await page.waitForFunction(()=>held.length===1);
 await page.evaluate(()=>{document.querySelector('#poster').style.backgroundImage='url(https://image.tmdb.org/t/p/w185/new.jpg)';directMode='fail';window.__b100RetryArtwork();held.shift()('OK')});
 await page.waitForFunction(()=>document.querySelector('#poster').classList.contains('b112-artwork-missing')&&held.length===0);
 check('stale successful probe cannot clear a new poster failure',await missing());
 await page.evaluate(()=>{directMode='ok';window.dispatchEvent(new Event('online'))});
 await page.waitForFunction(()=>!document.querySelector('#poster').classList.contains('b112-artwork-missing'));
 check('reconnect retries and clears failed artwork',!(await missing()));
 check('only designated staging relay received authorization',await page.evaluate(()=>calls.every(c=>c.url==='https://wrzzovcutvugibduwwjm.supabase.co/functions/v1/tmdb-artwork')));
 check('no unhandled page exceptions',errors.length===0);
 }finally{await browser.close()}
 console.log('RESULT: '+count+' checks passed');
})().catch(error=>{console.error(error);process.exit(1)});
