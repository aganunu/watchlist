/* TV shell only: keep the Beta 27 playback/URL patch unchanged. */
(function () {
  'use strict';
  if (!window.__watchlist27Installed) return 'unsupported web build (Beta 27 contract unavailable)';
  if (document.documentElement.dataset.watchlistNativeTv !== 'true') return 'installed';
  if (window.__watchlist28Installed) return 'already installed';
  const rail=document.querySelector('.desktop-side'), header=document.querySelector('.top'), tools=document.querySelector('.top-tools');
  if (!rail || !header || !tools || typeof tvDirectionalCandidate!=='function' || typeof tvCarouselNeighbor!=='function' || typeof isTvEditable!=='function') return 'unsupported TV layout';
  const root=document.documentElement;
  root.classList.add('wl28-tv');
  const style=document.createElement('style'); style.id='watchlist28-style';
  style.textContent=`
  html.wl28-tv{--wl28-rail:clamp(120px,13vw,190px);--wl28-head:58px;scroll-padding-top:calc(var(--wl28-head) + 10px);scroll-padding-bottom:16px;scroll-behavior:auto!important}
  .wl28-tv body:not(.player-active){padding-left:var(--wl28-rail)!important;overflow-x:hidden}
  .wl28-tv body:not(.player-active)>.desktop-side{display:flex!important;position:fixed;inset:0 auto 0 0;transform:none;width:var(--wl28-rail);height:100%;margin:0;padding:12px 8px;flex-direction:column;justify-content:center;gap:8px;z-index:35;border-radius:0;border:0;border-right:1px solid var(--line);background:var(--panel);box-shadow:none;overflow-y:auto}
  .wl28-tv body:not(.player-active)>.nav{display:none!important}
  .wl28-tv .desktop-side button{width:100%;height:auto;min-height:44px;flex:0 0 auto;display:flex;align-items:center;justify-content:flex-start;gap:7px;padding:8px 7px;text-align:left;font-size:19px;border:1px solid transparent;border-radius:9px;white-space:normal}
  .wl28-tv .wl28-nav-label{font-size:clamp(13px,1.25vw,18px);font-weight:650;line-height:1.15;overflow-wrap:anywhere}
  .wl28-tv .desktop-side button.active{border-color:var(--gold);background:rgba(223,165,47,.12)}
  .wl28-tv body:not(.player-active) .app{max-width:1600px;min-width:0;padding:calc(var(--wl28-head) + 14px) clamp(12px,2vw,28px) 24px!important}
  .wl28-tv body:not(.player-active) .top{position:fixed;top:0;left:var(--wl28-rail);right:0;height:var(--wl28-head);margin:0;padding:5px clamp(12px,2vw,28px);background:var(--bg);border-bottom:1px solid var(--line);z-index:34;gap:8px}
  .wl28-tv .top .brand{font-size:clamp(14px,2vw,22px);min-width:0;overflow:hidden}
  .wl28-tv .top-tools{gap:6px}.wl28-tv .top-tools button{min-width:42px;min-height:42px}
  .wl28-tv body:not(.player-active) .view [data-tv-focusable]{scroll-margin:12px}
  .wl28-tv body:not(.player-active) .view{min-width:0}
  .wl28-tv .hero h1{font-size:clamp(24px,3.8vw,42px)}
  .wl28-tv .hero{align-items:center}.wl28-tv .random{white-space:normal}
  .wl28-tv .view button,.wl28-tv .view a,.wl28-tv #modal button,.wl28-tv #modal input,.wl28-tv #modal select{scroll-margin:10px}
  .wl28-tv body:not(.player-active) button:focus,.wl28-tv body:not(.player-active) a:focus,.wl28-tv body:not(.player-active) input:focus,.wl28-tv body:not(.player-active) select:focus,.wl28-tv body:not(.player-active) textarea:focus,.wl28-tv body:not(.player-active) summary:focus,.wl28-tv body:not(.player-active) [tabindex]:focus,.wl28-tv #modal button:focus,.wl28-tv #modal input:focus,.wl28-tv #modal select:focus{outline:3px solid #ffdb66!important;outline-offset:-3px!important;box-shadow:none!important}
  .wl28-tv .desktop-side button:focus,.wl28-tv .top-tools button:focus{background:#363326;color:#fff}
  .wl28-tv #modalBg:not(.rc6-editing){align-items:center!important;padding:12px!important}
  .wl28-tv #modalBg:not(.rc6-editing) #modal{width:min(920px,94vw);max-height:calc(100vh - 24px)!important;min-height:0;padding:clamp(12px,2vw,22px);border-radius:16px;scroll-padding-block:10px}
  .wl28-tv #modalBg.rc6-editing #modal{width:min(920px,94vw);max-height:calc(var(--rc6-height,100vh) - 16px)!important;min-height:0;padding:10px}
  .wl28-tv #modal .tvx-scroll-tools{position:static!important;z-index:auto;margin-bottom:8px}
  .wl28-tv #modal .b18-source-tabs{flex-wrap:wrap;overflow:visible}
  .wl28-tv #modal fieldset{min-width:0;max-width:100%}.wl28-tv #modal input,.wl28-tv #modal select{max-width:100%}
  .wl28-tv .rc5-keyboard{max-height:calc(100vh - 16px);overflow-y:auto;scroll-padding:8px}
  .wl28-tv .rc5-keyrow button:focus{outline:3px solid #ffdb66!important;outline-offset:-3px}
  .wl28-tv.tvx-frozen .top{pointer-events:none}
  @media(max-height:400px){.wl28-tv{--wl28-head:48px!important}.wl28-tv body:not(.player-active)>.desktop-side{justify-content:flex-start;gap:4px;padding:6px}.wl28-tv .desktop-side button{min-height:38px;padding:5px}.wl28-tv .top-tools button{min-height:36px}}
  `;
  document.head.append(style);
  const names={home:'Главная',list:'Мой список',search:'Поиск',profile:'Профиль'};
  for(const b of rail.querySelectorAll('button')){
    const name=names[b.dataset.view]||(b.id==='deskAdd'?'Добавить':'');if(!name)continue;
    const label=document.createElement('span');label.className='wl28-nav-label';label.textContent=name;b.append(label);b.setAttribute('aria-label',name);
  }
  rail.setAttribute('aria-label','Разделы Watchlist');
  const oldFocus=focusTvElement, oldDirection=handleTvDirection;
  const isChrome=e=>!!e&&(rail.contains(e)||tools.contains(e));
  const viewRoot=()=>document.getElementById('view-'+currentView);
  const controls=()=>{const v=viewRoot();return v?tvFocusableElements(v):[]};
  const menu=()=>tvFocusableElements(rail);
  const topControls=()=>tvFocusableElements(tools);
  const selectedMenu=()=>menu().find(b=>b.classList.contains('active'))||menu()[0];
  const remembered=new Map();
  const validContent=e=>!!e&&e.isConnected&&viewRoot()?.contains(e)&&isTvFocusable(e);
  const visible=e=>{if(!validContent(e))return false;const r=e.getBoundingClientRect();return r.bottom>header.getBoundingClientRect().bottom+4&&r.top<innerHeight-4&&r.right>rail.getBoundingClientRect().right&&r.left<innerWidth;};
  const byPosition=(a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top||a.getBoundingClientRect().left-b.getBoundingClientRect().left;
  const returnContent=()=>{const last=remembered.get(currentView);if(visible(last))return last;const list=controls();return list.filter(visible).sort(byPosition)[0]||list[0]||null;};
  // Avoid the original scrollIntoView on fixed chrome: it can jump the page to the top/bottom.
  focusTvElement=function(e){
    if(!isTvFocusable(e))return false;
    if(!tvfixModalOpen()&&currentView!=='player'&&isChrome(e)){
      const x=scrollX,y=scrollY;e.dataset.tvFocusable='true';e.focus({preventScroll:true});if(scrollX!==x||scrollY!==y)scrollTo(x,y);return document.activeElement===e;
    }
    const ok=oldFocus(e);
    if(ok&&!tvfixModalOpen()&&currentView!=='player'&&validContent(e)){
      remembered.set(currentView,e);
      const r=e.getBoundingClientRect(),top=header.getBoundingClientRect().bottom+10;
      if(r.top<top)scrollBy(0,r.top-top);else if(r.bottom>innerHeight-10)scrollBy(0,Math.min(r.bottom-innerHeight+10,r.top-top));
    }
    return ok;
  };
  document.addEventListener('focusin',event=>{if(!tvfixModalOpen()&&currentView!=='player'&&validContent(event.target))remembered.set(currentView,event.target);});
  function go(event,target){event.preventDefault();event.stopPropagation();if(target)focusTvElement(target);}
  function nearestHeader(active){return tvDirectionalCandidate(active,'up',topControls())||topControls()[0];}
  function alignedLeft(active,candidates){const a=active.getBoundingClientRect();return candidates.filter(e=>{if(e===active)return false;const r=e.getBoundingClientRect();return (r.left+r.right)<(a.left+a.right)-6&&r.bottom>a.top+2&&r.top<a.bottom-2;});}
  handleTvDirection=function(event){
    const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'];
    if(event.defaultPrevented||!keys.includes(event.key)||tvfixModalOpen()||currentView==='player'||isTvEditable(event.target))return oldDirection(event);
    const active=document.activeElement, direction=event.key.slice(5).toLowerCase();
    if(rail.contains(active)){
      const list=menu(),i=list.indexOf(active);
      if(direction==='up')return go(event,list[i-1]||topControls()[0]);
      if(direction==='down')return go(event,list[i+1]||active);
      if(direction==='right')return go(event,returnContent()||topControls()[0]);
      return go(event,active);
    }
    if(tools.contains(active)){
      if(direction==='up')return oldDirection(event); // native test/update toolbar
      if(direction==='down')return go(event,returnContent()||selectedMenu());
      const list=topControls(),i=list.indexOf(active);
      return go(event,direction==='left'?(list[i-1]||selectedMenu()):(list[i+1]||active));
    }
    if(!validContent(active))return go(event,returnContent()||selectedMenu());
    const list=controls();
    if(direction==='left'||direction==='right'){
      const neighbor=tvCarouselNeighbor(active,direction);
      if(neighbor)return go(event,neighbor);
      if(direction==='left'){
        const peers=alignedLeft(active,list);
        return go(event,neighbor===false||!peers.length?selectedMenu():tvDirectionalCandidate(active,direction,peers)||selectedMenu());
      }
      if(neighbor===false)return go(event,active);
      return go(event,tvDirectionalCandidate(active,direction,list)||active);
    }
    const target=tvDirectionalCandidate(active,direction,list);
    return go(event,target||(direction==='up'?nearestHeader(active):active));
  };
  // Menu focus is intentionally separate from content scroll position. Back from a main page
  // first reveals the rail; pressing Back again on the rail uses the original app behavior.
  const oldBack=window.__watchlist27Back;
  window.__watchlist27Back=function(){
    if(oldBack&&oldBack())return true;
    if(['home','list','search','profile'].includes(currentView)&&!isChrome(document.activeElement)&&!isTvEditable(document.activeElement)&&selectedMenu())return focusTvElement(selectedMenu());
    return false;
  };
  window.__watchlist28Installed=true;
  return 'installed';
})();
