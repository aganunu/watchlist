/* Native-only compatibility layer for the exact published Beta 25.2 web contract.
   No credentials, storage migration or JavaScript interface. */
(function () {
  'use strict';
  if (window.__watchlist27Installed) return 'already installed';
  const build = document.querySelector('meta[name="watchlist-build"]')?.content;
  if (!['beta252-staging-playback-1','beta29-staging-native-1','beta30-staging-playback-1','beta31-staging-media-1','beta32-staging-media-1','beta33-staging-platform-1','beta34-staging-control-1','beta35-staging-media-1','beta100-staging-cinema-1','beta101-staging-tv-1','beta102-staging-cinema-1','beta103-staging-providers-1','beta104-staging-transport-1','beta105-staging-playback-1','beta106-staging-providers-1','beta107-staging-tv-experience-1','beta107-staging-tv-experience-2','beta107-staging-tv-experience-3','beta107-staging-tv-experience-4','beta107-staging-tv-experience-5','beta107-staging-tv-experience-6','beta107-staging-tv-experience-7','beta108-staging-media-integration-1','beta108-staging-media-integration-2','beta108-staging-media-integration-3','beta109-staging-cinema-platform-1','beta109-staging-cinema-platform-2','beta110-staging-unified-cinema-1','beta111-staging-cinema-rc-1','beta111-staging-cinema-rc-2','beta112-staging-native-cinema-1','beta140-staging-release-readiness-1','beta150-staging-dynamic-discovery-1'].includes(build) || typeof tvNavigationCandidates !== 'function' ||
      typeof handleTvDirection !== 'function' || typeof rc7ApplyInput !== 'function' ||
      typeof rc5OpenKeyboard !== 'function' || typeof rc6ViewportLayout !== 'function' ||
      typeof playbackSafeUrl !== 'function' || typeof rc5InstallKeyboardButtons !== 'function' ||
      typeof RC5_SEARCH_IDS === 'undefined' || typeof RC5_KEYS === 'undefined' ||
      typeof rc7Managed !== 'function' || typeof tvfixModalOpen !== 'function' ||
      typeof focusTvElement !== 'function' || typeof tvFocusableElements !== 'function' ||
      typeof rc5CloseKeyboard !== 'function' || typeof closeModal !== 'function' ||
      !document.getElementById('modal')) return 'unsupported web build: ' + (build || 'unknown');
  const isTV = document.documentElement.dataset.watchlistNativeTv === 'true';
  const nativeRoute = (action, params) => {
    location.href = 'watchlist-native://' + action + (params ? '?' + new URLSearchParams(params).toString() : '');
  };
  const oldCandidates = tvNavigationCandidates;
  tvNavigationCandidates = function (modalOpen) {
    const result = oldCandidates(modalOpen);
    const header = document.querySelector('.top-tools');
    return modalOpen || !isTV || !header ? result : [...new Set([...tvFocusableElements(header), ...result])];
  };
  const oldDirection = handleTvDirection;
  handleTvDirection = function (event) {
    if (isTV && !event.defaultPrevented && !tvfixModalOpen() && event.key === 'ArrowUp') {
      const active = document.activeElement;
      if (active?.closest('.top-tools')) {
        event.preventDefault(); event.stopPropagation(); nativeRoute('toolbar'); return;
      }
    }
    return oldDirection(event);
  };
  if (isTV) {
    // URL-only override; authentication fields and the user's existing keyboard preference stay untouched.
    RC5_SEARCH_IDS.add('playbackUrl');
    const oldApply = rc7ApplyInput;
    rc7ApplyInput = function(input) {
      if (input.id !== 'playbackUrl') return oldApply(input);
      if (!input.readOnly || rc7Managed(input)) {
        input.dataset.rc7Search = 'true'; input.readOnly = true;
        input.setAttribute('inputmode','none'); input.setAttribute('aria-haspopup','dialog');
      }
    };
    // Original URL keyboard uses the existing in-app overlay, so the system IME never resizes the page.
    if (!RC5_KEYS.num.includes('=%~;$*[]')) RC5_KEYS.num.push('=%~;$*[]');
    const oldOpen = rc5OpenKeyboard;
    rc5OpenKeyboard = function(input, trigger) {
      const previous = rc5Keyboard;
      oldOpen(input, trigger);
      if (input?.id === 'playbackUrl' && rc5Keyboard && rc5Keyboard !== previous) {
        [...rc5Keyboard.panel.querySelectorAll('button')].find(b => b.textContent === 'EN')?.click();
      }
    };
    const oldLayout = rc6ViewportLayout;
    rc6ViewportLayout = function(layoutHeight,visibleHeight,offsetTop,focused,landscape) {
      return oldLayout(layoutHeight,visibleHeight,offsetTop,focused,false);
    };
    const style = document.createElement('style'); style.id='watchlist27-style';
    style.textContent = '#modalBg.rc6-editing #modal .tvx-scroll-tools{position:static}' +
      '.top-tools button:focus{outline:3px solid #ffdb66;outline-offset:2px}' +
      '.rc5-keyboard{max-height:92vh;overflow-y:auto;overscroll-behavior:contain}';
    document.head.append(style);
    rc5InstallKeyboardButtons();
    const header = document.querySelector('.top-tools');
    if (header) {
      const menu = document.createElement('button'); menu.type='button'; menu.id='watchlist27NativeMenu';
      menu.className='icon'; menu.textContent='TV'; menu.setAttribute('aria-label','Меню нативного плеера');
      menu.onclick=()=>nativeRoute('toolbar'); header.append(menu);
    }
  }
  // Direct user URLs take the explicitly confirmed native route. The web option stays available.
  const allowedNative = value => {
    try { const u = new URL(value); return !u.username && !u.password && !u.hash &&
      (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost','127.0.0.1'].includes(u.hostname) && u.port === '8090' && u.pathname.startsWith('/stream/'))); }
    catch (_) { return false; }
  };
  const clearError = () => { const e=document.getElementById('playbackSetupError'); if(e){e.textContent='';e.classList.add('hidden');} };
  document.addEventListener('input',event=>{if(event.target.id==='playbackUrl')clearError();},true);
  if(build==='beta252-staging-playback-1')document.addEventListener('click',event=>{
    const button=event.target.closest?.('#playbackOpenUrl'); if(!button)return;
    clearError();
    const input=document.getElementById('playbackUrl'); if(!input)return;
    let url; try { url=playbackSafeUrl(input.value); } catch (_) {return;}
    if(!allowedNative(url))return; // preserve existing web handling of unsupported routes
    const format=document.getElementById('playbackFormat')?.value || 'auto';
    event.preventDefault();event.stopImmediatePropagation();
    nativeRoute('play',{url,format});
  },true);
  function decorate() {
    if(build!=='beta252-staging-playback-1')return;
    const button=document.getElementById('playbackOpenUrl');
    if(!button || document.getElementById('watchlist27WebPlay'))return;
    const fallback=document.createElement('button');fallback.type='button';fallback.id='watchlist27WebPlay';
    fallback.className='small-btn';fallback.textContent='Открыть в веб-плеере';
    fallback.onclick=()=>{clearError();button.onclick?.();};
    button.textContent='Открыть (Media3 для HTTPS)'; button.after(fallback);
  }
  decorate();
  new MutationObserver(decorate).observe(document.getElementById('modal'),{childList:true,subtree:true});
  window.__watchlist27FocusHeader = () => {
    const header=document.querySelector('.top-tools');
    const button=header && tvFocusableElements(header).find(b=>b.id==='watchlist27NativeMenu');
    return button ? focusTvElement(button) : false;
  };
  window.__watchlist27Back = () => {
    if (typeof rc5Keyboard !== 'undefined' && rc5Keyboard) {rc5CloseKeyboard();return true;}
    if (tvfixModalOpen()) {const back=document.getElementById('modalBack');if(modalDismissible){if(isTvFocusable(back))back.click();else closeModal();}return true;}
    return false;
  };
  window.__watchlist27Installed=true;
  return 'installed';
})();
