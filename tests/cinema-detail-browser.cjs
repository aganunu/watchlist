// Exercise the real detail-provider renderer in an isolated Chromium document.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const source=html.slice(html.indexOf('function b108ShowDetailSources'),html.indexOf('function b34OnlineKey'));
const executable=[process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&fs.existsSync(x));
let count=0;
function check(label,condition){assert.ok(condition,label);console.log('PASS '+label);count++}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:executable});
 try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<main id="detailPageContent"><div class="detail-primary-actions"><button id="detailPlay">Смотреть</button></div></main>');
 await page.evaluate(source=>{
   const script=document.createElement('script');script.textContent=`
   let currentView='detail',b108DetailSources=null,b109ProviderRevision=0,homeEnginePairedUrl='',endpoints=[],owner='A',partial=false,calls=[],resultSerial=0,back=null,hold=false,pending=[];
   const model={mediaType:'movie',tmdbId:42};
   const B24Online={identity:t=>t?{media:t.mediaType,tmdbId:t.tmdbId}:null,openFilms:()=>[]};
   const B25Catalog={diagnosticText:()=>''};
   const playbackTargetFromDetail=m=>({kind:'movie',mediaType:'movie',tmdbId:m.tmdbId,identityKey:'tmdb:movie:'+m.tmdbId});
   const playbackProgressKey=t=>t?.identityKey||'',organizerOwner=()=>owner,b24Endpoints=()=>endpoints,b25Profiles=()=>({}),b80CatalogSetting=()=>'';
   const b141Connections=()=>[];
   function b113CommonsEnabled(){return false}
   function b108CancelDetailSources(){b108DetailSources?.controller.abort();b108DetailSources=null}
   function focusTvElement(e){e?.focus();return document.activeElement===e}
   function tvfixModalOpen(){return false}
   function openSourceCenter(cb){back=cb}
   function closeModal(){}
   function b108DetailProviderJobs(target,settings,signal,report,{fresh=false}={}){
     if(!settings.endpoints.length)return [];
     return [{id:'online',name:'Онлайн',async run(){
       const n=++resultSerial;calls.push({fresh,owner,target:target.tmdbId});
       if(hold)await new Promise(resolve=>pending.push(resolve));
       return {count:n,urls:Array.from({length:n},(_,i)=>'https://video.example/'+i),failed:partial,providers:[{name:'Fixture',count:n,status:partial?'partial':'found'}]};
     }}];
   }
   `+source;document.body.append(script);
 },source);
 const status=()=>page.locator('#detailProviderAvailability p').textContent();
 await page.evaluate(()=>b108ShowDetailSources(model,null));
 check('no providers gives a setup route',/не подключены/.test(await status())&&await page.locator('#detailProviderConfigure').isVisible());
 check('no pointless retry without providers',!(await page.locator('#detailProviderRetry').isVisible()));
 await page.locator('#detailProviderConfigure').click();
 await page.evaluate(()=>{endpoints=['https://catalog.example/sources'];back()});
 await page.waitForFunction(()=>document.querySelector('#detailProviderAvailability p').textContent==='Вариантов по каталогам: 1');
 check('return from setup triggers fresh lookup',await page.evaluate(()=>calls.length===1&&calls[0].fresh===true));
 await page.locator('#detailProviderRetry').click();
 await page.waitForFunction(()=>document.querySelector('#detailProviderAvailability p').textContent==='Вариантов по каталогам: 2');
 check('manual refresh fetches new result',await page.evaluate(()=>calls.length===2&&calls[1].fresh));
 await page.waitForFunction(()=>document.activeElement?.id==='detailProviderRetry');
 check('retry restores keyboard focus',true);
 await page.locator('#detailProviderBreakdown').click();
 await page.evaluate(()=>{partial=true});await page.locator('#detailProviderRetry').click();
 await page.waitForFunction(()=>document.querySelector('#detailProviderAvailability p').textContent.includes('частично'));
 check('partial failure retains good results and open diagnostics',/Вариантов по каталогам: 3/.test(await status())&&await page.locator('#detailProviderAvailability details').getAttribute('open')!==null);
 await page.evaluate(()=>{partial=false;hold=true;b108ShowDetailSources(model,null,{fresh:true});});
 await page.waitForFunction(()=>pending.length===1);
 await page.evaluate(()=>{owner='B';hold=false;b108ShowDetailSources(model,null);});
 await page.waitForFunction(()=>document.querySelector('#detailProviderAvailability p').textContent==='Вариантов по каталогам: 5');
 await page.evaluate(()=>pending.splice(0).forEach(resolve=>resolve()));await page.waitForTimeout(20);
 check('stale result from prior account is ignored',(await status())==='Вариантов по каталогам: 5');
 await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:false});b108ShowDetailSources(model,null)});
 check('offline status is explicit and outstanding request is cancelled',/Нет сети/.test(await status())&&await page.evaluate(()=>b108DetailSources===null));
 await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:true});b108ShowDetailSources({mediaType:'tv',tmdbId:43},null)});
 check('series without selected episode does not search arbitrary file',/Выберите сезон и серию/.test(await status())&&await page.evaluate(()=>calls.length===5));
 check('no unhandled page exceptions',errors.length===0);
 }finally{await browser.close()}
 console.log('RESULT: '+count+' checks passed');
})().catch(error=>{console.error(error);process.exit(1)});
