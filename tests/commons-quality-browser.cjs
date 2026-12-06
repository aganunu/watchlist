// Real online-source renderer and probe in isolated Chromium; media prefixes are fixtures, not a live service.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const core=html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0];
const sourceCap=html.match(/function b112SourceWithinCap\(row,cap\)\{[\s\S]*?\n\}/)[0];
const onlineKey=html.match(/function b108OnlineKey\(target,endpoints\)\{[\s\S]*?\n\}/)[0];
const renderer=html.slice(html.indexOf('function b24MountOnline('),html.indexOf('function b34CanAutoNext('));
const executable=[process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&fs.existsSync(x));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:executable});let count=0;
 const check=(name,condition)=>{assert.ok(condition,name);console.log('PASS '+name);count++};
 try{
 const p=await browser.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.setContent('<main id="modalBg"><fieldset id="pane"></fieldset></main>');
 await p.addScriptTag({content:[core,sourceCap,onlineKey].join('\n')+'\n'+`
 Object.defineProperty(navigator,'connection',{value:{effectiveType:'4g',downlink:10,saveData:false}});
 let calls=[],launched=[],hold=false,pending=[];const target={kind:'movie',mediaType:'movie',tmdbId:891761};
 let endpoints=[],b109ProviderRevision=0,finishLookup,lookups=0;
 const b106LegacyEndpoints=()=>[],b24Endpoints=()=>endpoints,organizerOwner=()=> 'fixture',b16Load=(_k,d)=>d,b16Save=()=>true;
 const b108LookupOnline=()=>{lookups++;return new Promise(resolve=>{finishLookup=()=>resolve({
   reports:[],observed:[{url:'https://example.test/old.mp4',format:'mp4',label:'Old provider result',provider:'Fixture',quality:'720p',audio:''}],failed:0,total:1
 })})};
 const b38OnlinePrefs=()=>({quality:'',audio:'',format:'',order:'preferred'}),b34OnlineKey=()=> 'movie:891761',b34OnlineVariant=r=>r.url,b34SuccessfulOnline=new Map();
 const b39WriteChain=Promise.resolve(),b39MemoryMatch=async()=>null,B39_MEMORY_KEY='fixture',b39ForgetChoice=()=>{};
 const b34ProviderPrefs=()=>({auto:false}),b23EFormatPreference=()=> 'webm',b35ResPixels=label=>Number.parseInt(label,10)||0,b38RankRows=rows=>rows,b38LastUsed=()=>null,b38FocusVariant=()=>0,b38UnavailablePrefs=()=>[];
 const b37FocusSource=els=>{for(const el of els){if(el&&!el.hidden&&!el.disabled){el.focus();return true}}return false},focusTvElement=el=>el?.focus();
 const b37LiveRows=rows=>rows,b37ScheduleSourcePanes=()=>{},b37RegisterSourcePane=()=>{},b37NextExpiry=()=>Infinity;
 const b45ProviderOptions=()=>[],b45ProviderFilter=rows=>rows,b45ExpiryLabel=()=>'',b65Fold=s=>String(s||'').toLowerCase();
 const b38FilterRows=(rows,quality,audio,format)=>rows.filter(r=>(!quality||r.quality===quality)&&(!audio||r.audio===audio)&&(!format||r.format===format));
 const B24Diagnostics={values:(rows,field)=>[...new Set(rows.map(r=>r[field]).filter(Boolean))]},b113CommonsEnabled=()=>false;
 const resumablePlaybackProgress=()=>null;
 const playbackProgressKey=()=> 'movie:891761',choosePlaybackPosition=(t,r)=>launched.push({id:t.tmdbId,url:r.url});
 globalThis.fetch=async (url,options)=>{calls.push(url);if(hold)await new Promise((resolve,reject)=>{pending.push(resolve);options.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})});
 if(url.includes('480p'))return new Response('unavailable',{status:503});return new Response(new Uint8Array([26,69,223,163,1,2,3,4,5,6,7,8]),{status:206,headers:{'content-type':'video/webm','content-range':'bytes 0-63/800'}})};
 `+renderer+`\nconst mounted=b24MountOnline(target,document.querySelector('#pane'),()=>{},()=>false);mounted.show();`});
 const find=p.locator('.b115-open-check'),play=p.locator('.b117-open-play'),cancel=p.locator('.b117-open-cancel');
 const recommendation=p.locator('.b121-suggested');
 await recommendation.waitFor();
 check('playback recommendation keeps manual variants visible',await p.locator('.b24-online-results button').count()===3);
 await recommendation.click();
 check('recommendation uses the current exact target',await p.evaluate(()=>launched.length===1&&launched[0].id===891761));
 await p.evaluate(()=>{launched=[]});
 await find.waitFor();check('quality finder offers three published variants',(await find.textContent()).includes('(3)'));
 await find.focus();await find.click();await play.waitFor();check('480p failure falls back to 360p',(await play.textContent()).includes('360p')&&await p.evaluate(()=>calls.length===2&&calls[0].includes('480p')&&calls[1].includes('360p')));
 check('verified prefix does not autoplay',await p.evaluate(()=>launched.length===0));
 check('explicit play receives focus',await p.evaluate(()=>document.activeElement?.classList.contains('b117-open-play')));
 await play.click();check('explicit play hands exact target and verified source to existing playback position flow',await p.evaluate(()=>launched.length===1&&launched[0].id===891761&&launched[0].url.includes('360p')));
 await p.locator('.b24-quality').selectOption('720p');check('changing filters invalidates verified variant',!(await play.isVisible())&&(await find.textContent()).includes('(1)'));
 await p.evaluate(()=>{hold=true});await find.click();await cancel.waitFor();await cancel.click();check('cancel removes launch option and restores focus',!(await play.isVisible())&&await p.evaluate(()=>document.activeElement?.classList.contains('b115-open-check')));
 await p.evaluate(()=>{hold=false;pending.splice(0).forEach(r=>r())});await p.waitForTimeout(20);check('late response after cancellation cannot expose launch',!(await play.isVisible()));
 await find.click();await play.waitFor();check('filter-specific quality probe only offers current result',(await play.textContent()).includes('720p'));
 const refresh=p.locator('.b24-online-refresh');
 await p.evaluate(()=>{endpoints=['https://example.test/catalog'];b109ProviderRevision++});
 await refresh.focus();await p.keyboard.press('Enter');await p.keyboard.press('Enter');
 check('refresh keeps keyboard focus and avoids duplicate requests',await p.evaluate(()=>
   document.activeElement?.classList.contains('b24-online-refresh')&&lookups===1)&&await refresh.getAttribute('aria-disabled')==='true');
 await p.evaluate(()=>{b109ProviderRevision++;finishLookup()});
 await p.locator('.b24-online-status').getByText(/Подключения изменились/).waitFor();
 check('a provider settings change discards the old results',await p.getByText('Old provider result').count()===0);
 await p.evaluate(()=>{mounted.hide();mounted.show()});
 check('reopening the pane searches current settings',await p.evaluate(()=>lookups===2));
 await p.evaluate(()=>finishLookup());
 await p.getByRole('button',{name:/Old provider result/}).waitFor();
 await p.evaluate(()=>mounted.hide());check('hide clears verified launch',!(await play.isVisible()));check('no uncaught page errors',errors.length===0);
 }finally{await browser.close()}
 console.log('RESULT: '+count+' checks passed (isolated online pane)');
})().catch(error=>{console.error(error);process.exit(1)});
