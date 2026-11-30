// Unit fixture for the actual packaged script. It does not emulate Android or the full Watchlist DOM.
const vm=require('node:vm');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');
const script=fs.readFileSync(path.join(__dirname,'../app/src/main/assets/beta27-tv.js'),'utf8');
let count=0;
function check(name,fn){fn();count++;console.log('PASS '+name)}
function fixture(tv=true,build='beta252-staging-playback-1'){
 const elements=new Map();const callbacks={};
 function el(id){const obj={id,children:[],dataset:{},attrs:{},hidden:false,readOnly:false,textContent:'',classList:{add(x){obj.hidden=x==='hidden'},remove(x){if(x==='hidden')obj.hidden=false}},setAttribute(k,v){obj.attrs[k]=v},append(child){obj.children.push(child);if(child.id)elements.set(child.id,child)},after(child){if(child.id)elements.set(child.id,child)},querySelectorAll(){return obj.children},closest(sel){return sel==='#playbackOpenUrl'&&id==='playbackOpenUrl'?obj:sel==='.top-tools'&&obj.inHeader?header:null},click(){obj.onclick?.()}};if(id)elements.set(id,obj);return obj}
 const header=el('header'),modal=el('modal'),search=el('search'),profile=el('profile'),body=el('body');search.inHeader=true;profile.inHeader=true;header.append(search);header.append(profile);
 const button=el('playbackOpenUrl'),input=el('playbackUrl'),format=el('playbackFormat'),error=el('playbackSetupError');format.value='mp4';input.value='https://media.w3.org/2010/05/bunny/trailer.mp4';error.textContent='old error';
 const document={documentElement:{dataset:{watchlistNativeTv:String(tv)}},head:el('head'),querySelector(sel){return sel.startsWith('meta')?{content:build}:sel==='.top-tools'?header:null},getElementById:id=>elements.get(id)||null,createElement:()=>el(''),addEventListener:(type,cb)=>callbacks[type]=cb,activeElement:search};
 const c={document,location:{href:''},URL,URLSearchParams,MutationObserver:class{constructor(cb){this.cb=cb}observe(){}},RC5_SEARCH_IDS:new Set(),RC5_KEYS:{num:['123']},rc5Keyboard:null,modalDismissible:true,originalCalls:0,backCalls:0,focus:null,
 tvNavigationCandidates:open=>open?[modal]:[body],tvFocusableElements:root=>root.children,handleTvDirection:()=>{c.originalCalls++},tvfixModalOpen:()=>false,rc7ApplyInput:()=>{},rc7Managed:input=>input.dataset.rc7Search==='true',rc5OpenKeyboard:()=>{const en=el('');en.textContent='EN';en.onclick=()=>{c.english=true};c.rc5Keyboard={panel:{querySelectorAll:()=>[en]}}},rc5CloseKeyboard:()=>{c.rc5Keyboard=null},rc6ViewportLayout:(h,v,t,focused,landscape)=>!focused?null:h-v>100?{height:v}:landscape?{height:h*.44}:null,playbackSafeUrl:value=>new URL(value).href,rc5InstallKeyboardButtons:()=>{if(c.RC5_SEARCH_IDS.has(input.id))c.rc7ApplyInput(input)},focusTvElement:b=>{c.focus=b;return true},isTvFocusable:b=>!!b,closeModal:()=>{c.backCalls++}};
 c.window=c;button.onclick=()=>{c.originalCalls++};vm.createContext(c);const result=vm.runInContext(script,c);return {c,result,header,modal,search,profile,body,button,input,error,format,elements,callbacks,document};
}
const f=fixture();
check('matching staging build installs',()=>assert.equal(f.result,'installed'));
check('version guard refuses unknown web build',()=>assert.match(fixture(true,'unknown').result,/unsupported web build/));
check('duplicate injection is idempotent',()=>assert.equal(vm.runInContext(script,f.c),'already installed'));
check('header controls included in TV candidates',()=>{const list=f.c.tvNavigationCandidates(false);assert(list.includes(f.search)&&list.includes(f.profile)&&list.includes(f.body));});
check('modal candidate scope preserved',()=>assert.deepEqual(Array.from(f.c.tvNavigationCandidates(true)),[f.modal]));
function event(target,key){return {target,key,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},stopPropagation(){},stopImmediatePropagation(){this.stopped=true}}}
check('Up from header requests native toolbar',()=>{const e=event(f.search,'ArrowUp');f.c.handleTvDirection(e);assert.equal(f.c.location.href,'watchlist-native://toolbar');assert(e.defaultPrevented)});
check('normal D-pad direction delegated',()=>{const old=f.c.originalCalls;f.c.handleTvDirection(event(f.search,'ArrowDown'));assert.equal(f.c.originalCalls,old+1)});
check('URL does not trigger native IME on TV focus',()=>{assert.equal(f.input.readOnly,true);assert.equal(f.input.attrs.inputmode,'none')});
check('URL keyboard defaults to English',()=>{f.c.rc5OpenKeyboard(f.input,f.input);assert(f.c.english)});
check('URL special characters available',()=>assert(f.c.RC5_KEYS.num.includes('=%~;$*[]')));
check('Back closes in-app keyboard',()=>{assert(f.c.__watchlist27Back());assert.equal(f.c.rc5Keyboard,null)});
check('TV viewport no artificial squeeze',()=>assert.equal(f.c.rc6ViewportLayout(720,720,0,true,true),null));
check('TV actual reduced viewport respected',()=>assert.equal(f.c.rc6ViewportLayout(720,360,0,true,true).height,360));
check('direct HTTPS sends explicit native route',()=>{const e=event(f.button);f.callbacks.click(e);const url=new URL(f.c.location.href);assert.equal(url.hostname,'play');assert.equal(url.searchParams.get('url'),f.input.value);assert.equal(url.searchParams.get('format'),'mp4');assert(e.defaultPrevented&&e.stopped)});
check('invalid/unsupported URL retains web handler',()=>{f.input.value='http://example.org/v.mp4';const e=event(f.button);f.callbacks.click(e);assert(!e.defaultPrevented)});
check('stale validation error cleared after input',()=>{f.error.textContent='bad';f.callbacks.input(event(f.input));assert.equal(f.error.textContent,'');assert(f.error.hidden)});
check('web fallback explicitly available',()=>{const old=f.c.originalCalls;f.elements.get('watchlist27WebPlay').click();assert.equal(f.c.originalCalls,old+1)});
check('return from native toolbar focuses web menu',()=>{assert(f.c.__watchlist27FocusHeader());assert.equal(f.c.focus.id,'watchlist27NativeMenu')});
check('non-TV retains original keyboard and viewport',()=>{const p=fixture(false);assert(!p.input.readOnly);assert.equal(p.c.rc6ViewportLayout(720,720,0,true,true).height,316.8);assert(!p.c.tvNavigationCandidates(false).includes(p.search));});
console.log(`RESULT: ${count} checks passed`);
