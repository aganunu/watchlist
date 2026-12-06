(function () {
  'use strict';
  if (window.watchlistNativeOffer) return;
  if(window.document?.documentElement.dataset.watchlistNativeVoice==='true'){
    window.watchlistNativeVoice=id=>{location.href='watchlist-native://voice?id='+encodeURIComponent(id)};
    window.watchlistEnableVoiceSearch?.();
  }
  const engine = window.WatchlistTorrTransport;
  if (engine && document.documentElement.dataset.watchlistEmbeddedEngine === 'true') {
    const requests = new Map();
    engine.onmessage = event => {
      try {
        const {id, data} = JSON.parse(event.data);
        requests.get(id)?.(data);
      } catch (_) {}
    };
    window.watchlistEmbeddedTorrRequest = (path, body, limit, timeout, signal) =>
      new Promise((resolve, reject) => {
        if (signal.aborted) { reject(new DOMException('Запрос отменён', 'AbortError')); return; }
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)),
          n => n.toString(16).padStart(2, '0')).join('');
        const finish = data => {
          requests.delete(id);
          signal.removeEventListener('abort', abort);
          if (typeof data === 'string') resolve(data);
          else reject(new Error('Встроенный TorrServer недоступен.'));
        };
        const abort = () => finish(null);
        requests.set(id, finish);
        signal.addEventListener('abort', abort, {once:true});
        try { engine.postMessage(JSON.stringify({id, path, body, limit, timeout})); }
        catch (_) { finish(null); }
      });
  }
  let pending = null;
  let backup = null;
  const backupFormats = new Set(['watchlist-full-backup', 'watchlist-device-preferences']);
  window.watchlistNativeExportBackup = data => {
    if (!backupFormats.has(data?.format)) return false;
    if (data.tmdbToken !== undefined) {
      alert('Для переноса на Android экспортируйте копию без TMDB Token.');
      return true;
    }
    const text = JSON.stringify(data);
    const limit = 4 * 1024 * 1024;
    if (text.length > limit || new TextEncoder().encode(text).byteLength > limit) {
      alert('Копия слишком большая для экспорта в Android. Используйте браузерную версию.');
      return true;
    }
    if (backup) return true;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    backup = {id, text, timer:setTimeout(()=>{if(backup?.id===id)backup=null},30000)};
    location.href = 'watchlist-native://backup?id=' + id;
    return true;
  };
  window.watchlistNativeReadBackup = (id, offset) =>
    backup?.id===id&&Number.isInteger(offset)&&offset>=0 ? backup.text.slice(offset,offset+16000) : null;
  window.watchlistNativeFinishBackup = id => {
    if (backup?.id!==id) return;
    clearTimeout(backup.timer);
    backup=null;
  };
  window.watchlistNativeUpdates = () => {location.href = "watchlist-native://updates";};
  window.watchlistNativeOffer = (payload, callback) => {
    if (pending) return false;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    const entry = {id, payload, callback, timer: 0};
    pending = entry;
    entry.timer = setTimeout(() => {
      if (pending === entry) { pending = null; callback({fallback: true}); }
    }, 3000);
    location.href = 'watchlist-native://media?id=' + id;
    return true;
  };
  window.watchlistNativeRequestJournal = () => {
    if (window.watchlistNativeJournalOwner?.() && !pending) location.href = "watchlist-native://journal";
  };
  window.watchlistNativeTake = id => {
    if (!pending || pending.id !== id || !pending.payload) return null;
    clearTimeout(pending.timer);
    const payload = pending.payload;
    pending.payload = null;
    return payload;
  };
  window.watchlistNativePoll = (id, snapshot, receipt) =>
    pending?.id === id && !pending.payload ? window.watchlistNativeRemoteStep?.(snapshot, receipt) ?? null : null;
  window.watchlistNativeReply = (id, result) => {
    if (!pending || pending.id !== id) return;
    const {callback, timer} = pending;
    pending = null;
    clearTimeout(timer);
    window.watchlistNativeRemoteFinish?.(result?.receipt);
    callback(result);
  };
})();
