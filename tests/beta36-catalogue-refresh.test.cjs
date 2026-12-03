'use strict';
// Regression tests for the actual patched functions, executed in an isolated VM.
// This models timers and DOM focus, not a real browser or Android TV.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(process.env.WATCHLIST_TEST_HTML || path.join(__dirname,'..','index.html'),'utf8');
function section(start,end){const a=html.indexOf(start),b=html.indexOf(end,a+start.length);assert(a>=0&&b>a,`Missing source anchors: ${start}`);return html.slice(a,b)}
const program = [
 section('let b35CatalogueExpiryTimer=0;','function b35OpenAvailableLibrary(){'),
 section('function applyFilters(','function cardHTML('),
 section('function b18AvailableIdentities(','function b18FilterItem('),
 section('function homeEngineAvailability(','const playbackSourceResolvers=')
].join('\n');
function setup(){
 let now=1000, sequence=0, timers=new Map(), rendered=0, home=0, preview=0, scrolled=0;
 let note=null, modal=false;
 const body={};
 const document={body,activeElement:body,hidden:false,getElementById:id=>id==='b35DetailCatalogue'?note:null};
 const cl=(...values)=>({contains:k=>values.includes(k),toggle(k,on){if(on&&!values.includes(k))values.push(k);if(!on&&values.includes(k))values.splice(values.indexOf(k),1)}});
 function button(role,row){return {role,isConnected:true,classList:cl(role),closest:s=>s==='.row'?row:null,focus(){document.activeElement=this},scrollIntoView(){scrolled++}}}
 const filterButton=button('filter',null),searchButton=button('search',null);
 const box={rows:[],querySelectorAll:s=>s==='.row'?box.rows:[],contains:x=>box.rows.some(row=>Object.values(row.controls).includes(x))};
 const items=Array.from({length:45},(_,i)=>({id:String(i),type:'M',title:'Movie '+i}));
 const c=vm.createContext({document,location:{protocol:'https:'},currentView:'home',appRouteReady:true,b18LibraryFilter:{catalogueOnly:true},homeEngineSources:new Map(),Date:{now:()=>now},setTimeout:(fn,delay)=>{const id=++sequence;timers.set(id,{fn,delay});return id},clearTimeout:id=>timers.delete(id),items,filtered:[],renderLimit:60,typeFilter:'all',stateFilter:'all',libraryQuery:'',sortMode:'title',norm:x=>x.toLowerCase(),isWatched:()=>false,isFav:()=>false,searchableText:x=>x.title.toLowerCase(),idFor:x=>x.id,homeLibraryIdentity:x=>'library:'+x.id,b18FilterItem:(it,f,k)=>!f.catalogueOnly||k.movies.has('library:'+it.id),b18SortItems:(a,b)=>Number(a.id)-Number(b.id),b18FilterBadge(){},tvfixModalOpen:()=>modal,tvKeyboardMode:true,isTvFocusable:x=>Boolean(x&&x.isConnected),detailTriggerRole:x=>x?.role==='detail-title'?'title':'poster',$:id=>({'#list':box,'#b18LibraryFilters':filterButton,'#listSearch':searchButton})[id],renderContinueWatching(){home++},b23CRefreshPreview(){preview++},renderList(){rendered++;if(box.contains(document.activeElement))document.activeElement=body;for(const row of box.rows)for(const ctrl of Object.values(row.controls))ctrl.isConnected=false;box.rows=c.filtered.slice(0,c.renderLimit).map(it=>{const row={dataset:{id:it.id},controls:{},querySelector(sel){return this.controls[sel.slice(1)]||null}};for(const role of ['detail-poster','detail-title','more-toggle'])row.controls[role]=button(role,row);return row})}});
 vm.runInContext(program,c);
 const evalJS=s=>vm.runInContext(s,c);
 const source=(id,expiresAt=null,extra={})=>({key:'movie|library:'+id,url:'https://example.invalid/'+id+'.mp4',expiresAt,...extra});
 const replace=(entries)=>{c.homeEngineSources=new Map(entries.map((x,i)=>[i,x]));evalJS('b36RefreshCatalogueView()')};
 function tick(delta){now+=delta;const current=[...timers.values()];timers.clear();for(const timer of current)timer.fn()}
 function setNote(identity,media='movie'){note={dataset:{catalogueIdentity:identity,catalogueMedia:media},hidden:true,classList:cl('hidden')};return note}
 return {c,document,box,evalJS,source,replace,tick,setNote,filterButton,setModal:v=>modal=v,timers:()=>[...timers.values()],metrics:()=>({rendered,home,preview,scrolled})};
}

test('expiry updates detail badge in place, without rebuilding controls',()=>{const h=setup();h.c.currentView='detail';const note=h.setNote('library:0'),focus={};h.document.activeElement=focus;h.replace([h.source(0,1050)]);assert.equal(note.hidden,false);assert.equal(h.timers()[0].delay,51);h.tick(51);assert.equal(note.hidden,true);assert.equal(h.document.activeElement,focus);assert.equal(h.timers().length,0)});
test('catalogue replacement can reveal previously unavailable detail',()=>{const h=setup();h.c.currentView='detail';const note=h.setNote('library:4');h.replace([]);assert.equal(note.hidden,true);h.replace([h.source(4)]);assert.equal(note.hidden,false);assert.equal(note.classList.contains('hidden'),false)});
test('series remains available until its last episode link expires',()=>{const h=setup();h.c.currentView='detail';const note=h.setNote('tmdb:tv:12','tv');h.replace([{key:'episode|tmdb:tv:12|1|1',url:'https://example.invalid/1',expiresAt:1010},{key:'episode|tmdb:tv:12|1|2',url:'https://example.invalid/2',expiresAt:1020}]);assert.equal(note.hidden,false);h.tick(11);assert.equal(note.hidden,false);h.tick(10);assert.equal(note.hidden,true)});
test('mixed-content sources do not show as available',()=>{const h=setup();h.c.currentView='detail';const note=h.setNote('library:0');h.replace([h.source(0,1100,{url:'http://example.invalid/0.mp4'})]);assert.equal(note.hidden,true)});
test('expiry removes a filtered item, preserves expanded list and adjacent role',()=>{const h=setup();h.c.currentView='list';h.replace(h.c.items.map(x=>h.source(x.id,x.id==='33'?1010:null)));assert.equal(h.box.rows.length,45);h.box.rows[33].controls['detail-title'].focus();h.tick(11);assert.equal(h.c.renderLimit,60);assert.equal(h.box.rows.length,44);assert.equal(h.document.activeElement.closest('.row').dataset.id,'34');assert.equal(h.document.activeElement.role,'detail-title')});
test('focus remains on same film and same more-action when another expires',()=>{const h=setup();h.c.currentView='list';h.replace([h.source(0,1010),h.source(1),h.source(2)]);h.box.rows[1].controls['more-toggle'].focus();h.tick(11);assert.equal(h.document.activeElement.closest('.row').dataset.id,'1');assert.equal(h.document.activeElement.role,'more-toggle')});
test('empty filtered list restores focus to filters',()=>{const h=setup();h.c.currentView='list';h.replace([h.source(0,1010)]);h.box.rows[0].controls['detail-title'].focus();h.tick(11);assert.equal(h.box.rows.length,0);assert.equal(h.document.activeElement,h.filterButton)});
test('unrelated focus remains outside list after expiry',()=>{const h=setup();h.c.currentView='list';h.replace([h.source(0,1010),h.source(1)]);h.filterButton.focus();h.tick(11);assert.equal(h.document.activeElement,h.filterButton)});
test('unchanged membership avoids DOM reconstruction',()=>{const h=setup();h.c.currentView='list';h.replace([h.source(0,1010),h.source(0,1020)]);const before=h.metrics().rendered;h.tick(11);assert.equal(h.metrics().rendered,before);assert.equal(h.box.rows.length,1);h.tick(10);assert.equal(h.box.rows.length,0)});
test('modal defers list changes; closing then refresh removes expired item',()=>{const h=setup();h.c.currentView='list';h.replace([h.source(0,1010)]);h.setModal(true);const focus={};h.document.activeElement=focus;h.tick(11);assert.equal(h.box.rows.length,1);assert.equal(h.document.activeElement,focus);h.setModal(false);h.evalJS('b36RefreshCatalogueView()');assert.equal(h.box.rows.length,0);assert.equal(h.document.activeElement,focus)});
test('hidden tab cancels timer and visibility restoration recomputes',()=>{const h=setup();h.c.currentView='detail';const note=h.setNote('library:0');h.replace([h.source(0,1010)]);h.document.hidden=true;h.evalJS('b36RefreshCatalogueView()');assert.equal(h.timers().length,0);h.tick(20);h.document.hidden=false;h.evalJS('b36RefreshCatalogueView()');assert.equal(note.hidden,true)});
test('active player and unfiltered list are not rebuilt on catalogue refresh',()=>{const h=setup();h.c.currentView='player';h.replace([h.source(0,1010)]);assert.equal(h.timers().length,0);assert.equal(h.metrics().rendered,0);h.c.currentView='list';h.c.b18LibraryFilter.catalogueOnly=false;h.evalJS('b36RefreshCatalogueView()');assert.equal(h.timers().length,0);assert.equal(h.metrics().rendered,0)});
test('home refresh also updates focus preview and schedules next deadline',()=>{const h=setup();h.replace([h.source(0,1100)]);assert.equal(h.metrics().home,1);assert.equal(h.metrics().preview,1);assert.equal(h.timers().length,1);h.tick(101);assert.equal(h.metrics().home,2);assert.equal(h.metrics().preview,2);assert.equal(h.timers().length,0)});
test('timer clamp avoids overflow and fires at the next finite deadline',()=>{const h=setup();h.replace([h.source(0,1000+3e9)]);assert.equal(h.timers()[0].delay,2147483647)});
