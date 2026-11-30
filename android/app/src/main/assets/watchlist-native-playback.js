(function () {
  'use strict';
  if (window.watchlistNativeOffer) return;
  let pending = null;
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
  window.watchlistNativeReply = (id, result) => {
    if (!pending || pending.id !== id) return;
    const {callback, timer} = pending;
    pending = null;
    clearTimeout(timer);
    callback(result);
  };
})();
