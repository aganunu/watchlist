// Actual packaged TV patch, isolated DOM fixture. No HTTP, cloud or account is used.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright-core');
const root=path.resolve(__dirname,'../..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const fixture=fs.readFileSync(path.join(__dirname,'fixtures/tv-layout.html'),'utf8');
const patch=fs.readFileSync(path.join(root,'android/app/src/main/assets/beta28-tv-layout.js'),'utf8');
const get=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)+start.length));
const actual=get('const TV_FOCUSABLE=','function focusTvElement')+get('function detailTriggerRole','function detailDescriptorKey')+get('function tvCarouselNeighbor','function tvVisibleGlobalNavigation');
const executable=[process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe','C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&fs.existsSync(x));
let count=0;
function check(label,condition){assert.ok(condition,label);count++;console.log('PASS '+label)}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:executable});
 try{
 for(const [width,height] of [[960,540],[961,541],[1280,720],[1920,1080]]){
  const label=width+'x'+height,page=await browser.newPage({viewport:{width,height}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent(fixture);
  await page.evaluate(source=>{
    const script=document.createElement('script');script.textContent='function rc7Managed(){return false}\n'+source;document.body.append(script);
    const css=document.createElement('style');css.textContent='.carousel{display:grid;grid-auto-flow:column;grid-auto-columns:150px;overflow-x:auto}.carousel .media-card{display:grid;align-content:start}.carousel .media-card button{height:auto}.carousel .media-card .poster{width:100%;height:auto}.section-head{display:flex;justify-content:space-between}.section{margin-bottom:20px}.card-info{display:grid}.hero{display:flex;justify-content:space-between}';document.head.append(css);
    const card=(id,cont=false)=>`<article class="media-card ${cont?'continue-card':''}" data-id="${id}" ${cont?'data-progress-key="p-'+id+'"':''}><button class="poster detail-poster" id="${id}" type="button"><span class="poster-title">${id}</span></button><div class="card-info"><b><button class="detail-title" id="${id}-title">${id}</button></b>${cont?'<button class="continue-menu" hidden id="'+id+'-menu">⋯</button><button class="continue-reset">reset</button><button class="continue-quick">quick</button>':''}</div></article>`;
    document.querySelector('#view-home').innerHTML=`<div class="hero"><h1>Home</h1><button id="randomBtn">Что посмотреть?</button></div><div id="b16Shelves"><section id="continueSection" class="section"><div class="section-head"><h2>Продолжить</h2></div><div class="carousel" id="continueCarousel">${card('c1',true)}${card('c2',true)}</div></section><section class="section" hidden><button id="hiddenShelf">Hidden</button></section><section id="popular" class="section"><div class="section-head"><h2>Популярное</h2><button id="popularAll">Все</button><button class="carousel-nav" id="popularArrow">→</button></div><div class="carousel" id="popularCarousel">${Array.from({length:12},(_,i)=>card('p'+i)).join('')}</div></section><section id="top" class="section"><div class="section-head"><h2>Рейтинг</h2><button id="topAll">Все</button></div><div class="carousel" id="topCarousel">${card('t1')}${card('t2')}</div></section></div>`;
    document.querySelector('#view-list').innerHTML='<div class="row" data-id="list"><button class="detail-poster" id="listFirst">Poster</button><button class="detail-title" id="listTitle">Title</button><button id="listOther">Favourite</button></div>';
  },actual);
  check(label+' patch installs',await page.evaluate(patch)==='installed');
  const active=()=>page.evaluate(()=>document.activeElement.id);
  const key=async(k,id)=>{await page.keyboard.press(k);const got=await active();if(got!==id)console.log(await page.evaluate(()=>({active:document.activeElement.outerHTML.slice(0,200),controls:tvFocusableElements(document.querySelector('#view-home')).map(e=>[e.id,e.getBoundingClientRect().top,e.getBoundingClientRect().height]),scroll:scrollY})),errors);check(label+' '+k+' → '+id+' (actual '+got+')',got===id)};
  await page.evaluate(()=>focusTvElement(document.querySelector('.desktop-side [data-view="home"]')));
  await key('ArrowRight','c1');
  await key('ArrowRight','c2');
  await key('ArrowDown','c2-menu');
  await key('ArrowUp','c2');
  await key('ArrowLeft','c1');
  await key('ArrowDown','c1-menu');
  await key('ArrowDown','p0');
  await key('ArrowRight','p1');
  await key('ArrowDown','t2');
  // Up should return to a card in the previous shelf, not to the hidden section or carousel arrow.
  await page.keyboard.press('ArrowUp');check(label+' upward shelf navigation',await page.evaluate(()=>document.activeElement.closest('#popularCarousel')!==null));
  await page.evaluate(()=>focusTvElement(document.querySelector('#p0')));
  await key('ArrowUp','popularAll');
  await key('ArrowDown','p0');
  await page.evaluate(()=>focusTvElement(document.querySelector('#p11')));
  check(label+' horizontal scroll reaches last card',await page.evaluate(()=>document.querySelector('#popularCarousel').scrollLeft>0));
  await key('ArrowRight','p11');
  await page.evaluate(()=>focusTvElement(document.querySelector('#c2')));
  await page.evaluate(()=>focusTvElement(document.querySelector('.desktop-side [data-view="home"]')));
  // Replace the entire shelf DOM, changing generated position IDs but preserving progress identity.
  await page.evaluate(()=>{const card=document.querySelector('[data-progress-key="p-c2"]'),copy=card.cloneNode(true);copy.querySelector('.detail-poster').id='c2-recreated';card.replaceWith(copy)});
  await key('ArrowRight','c2-recreated');
  check(label+' one card stop',await page.evaluate(()=>!isTvFocusable(document.querySelector('#c2-title'))&&isTvFocusable(document.querySelector('#c2-recreated'))));
  check(label+' no body overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  check(label+' no page exceptions',errors.length===0);
  await page.close();
 }
 }finally{await browser.close()}
 console.log('RESULT: '+count+' checks passed');
})().catch(error=>{console.error(error);process.exit(1)});
