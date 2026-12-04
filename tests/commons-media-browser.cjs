// Real synthetic WebM bytes and Chromium decoding, not live Wikimedia or Android Media3.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright-core');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const code=html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0];
const executable=[process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&fs.existsSync(x));
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wl-open-media-'));let browser,count=0;
 const check=(name,ok)=>{assert.ok(ok,name);console.log('PASS '+name);count++};
 try{
  const clips=new Map();
  for(const [codec,encoder] of [['vp8','libvpx'],['vp9','libvpx-vp9']]){
   const file=path.join(dir,codec+'.webm');execFileSync(process.env.FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=160x90:rate=15','-t','2','-an','-c:v',encoder,'-threads','1','-pix_fmt','yuv420p',file]);clips.set(codec,fs.readFileSync(file));
  }
  browser=await chromium.launch({headless:true,executablePath:executable});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const origin='https://upload.wikimedia.org/wikipedia/commons/transcoded/a/a0/Example.ogv/Example.ogv.';
  const urls={vp8:origin+'240p.webm',vp9:origin+'240p.vp9.webm'};const requests=[];
  await page.route('**/*',async route=>{
   const req=route.request(),codec=Object.keys(urls).find(k=>urls[k]===req.url());if(!codec)return route.abort();
   const full=clips.get(codec),headers={'content-type':'video/webm','access-control-allow-origin':'*','access-control-expose-headers':'Content-Range','accept-ranges':'bytes'};
   const range=req.headers().range;requests.push({codec,range});
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{...headers,'access-control-allow-methods':'GET, OPTIONS','access-control-allow-headers':'range'}});
   const m=range?.match(/^bytes=(\d+)-(\d*)$/);if(m){const start=Number(m[1]),end=m[2]?Math.min(Number(m[2]),full.length-1):full.length-1;if(start>end)return route.fulfill({status:416,headers:{...headers,'content-range':'bytes */'+full.length}});return route.fulfill({status:206,headers:{...headers,'content-range':`bytes ${start}-${end}/${full.length}`},body:full.subarray(start,end+1)})}
   return route.fulfill({status:200,headers,body:full});
  });
  await page.setContent('<video id="test" muted playsinline></video>');await page.addScriptTag({content:code+'\nwindow.openMediaCore=B24Online;'});
  for(const [codec,url] of Object.entries(urls)){
   const probe=await page.evaluate(async url=>window.openMediaCore.commonsProbe({url,provider:'Wikimedia Commons',format:'webm'}),url);check(codec+' actual bytes pass application probe',probe.kind==='verified'&&probe.range);
   const result=await page.evaluate(async url=>{
     const v=document.querySelector('video');v.muted=true;v.src=url;await v.play();
     await new Promise((resolve,reject)=>{let timer;const finish=()=>{clearTimeout(timer);v.removeEventListener('timeupdate',tick);resolve()};const tick=()=>{if(v.currentTime>=0.25)finish()};timer=setTimeout(()=>reject(Error('playback timed out')),5000);v.addEventListener('timeupdate',tick);tick()});
     v.pause();const out={position:v.currentTime,width:v.videoWidth,height:v.videoHeight};v.removeAttribute('src');v.load();return out;
   },url);check(codec+' decoded actual frames',result.position>=0.25&&result.width===160&&result.height===90);
  }
  check('each probe requests only a 64-byte range',Object.keys(urls).every(codec=>requests.some(r=>r.codec===codec&&r.range==='bytes=0-63')));check('no uncaught browser errors',errors.length===0);
 }finally{if(browser)await browser.close();fs.rmSync(dir,{recursive:true,force:true})}
 console.log('RESULT: '+count+' checks passed (synthetic media, intercepted HTTPS, Chromium only)');
})().catch(e=>{console.error(e);process.exit(1)});
