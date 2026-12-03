const {test}=require('node:test');const assert=require('node:assert/strict');const C=require('./cinema-core.cjs');
test('no artificial progress with absent size or metrics',()=>{const v=C.update(C.begin(0),{preloaded_bytes:100},1000);assert.equal(v.percent,null);assert.equal(v.state.last,1000);assert.equal(C.update(v.state,{},2000).percent,null)});
test('zero and missing are distinct',()=>{assert.equal(C.update(C.begin(0),{preloaded_bytes:0,preload_size:100},1000).percent,0);assert.equal(C.update(C.begin(0),{preload_size:100},1000).percent,null)});
test('real bytes advance idle deadline beyond legacy 15 seconds',()=>{let s=C.begin(0);s=C.update(s,{loaded_size:10},80000).state;assert.equal(C.expired(s,100000),null);assert.equal(C.expired(s,170000),'idle')});
test('unchanged or regressing bytes do not prolong waiting',()=>{let s=C.update(C.begin(0),{loaded_size:10},1000).state;s=C.update(s,{loaded_size:8,download_speed:99999},80000).state;assert.equal(s.last,1000);assert.equal(C.expired(s,91000),'idle')});
test('hard deadline despite continuing progress',()=>{let s=C.begin(0);for(let n=1;n<=5;n++)s=C.update(s,{preloaded_bytes:n},n*60000).state;assert.equal(C.expired(s,300000),'limit')});
test('server reported percent clamps and invalid metrics are ignored',()=>{assert.equal(C.update(C.begin(0),{preloaded_bytes:150,preload_size:100},0).percent,100);assert.equal(C.update(C.begin(0),{preloaded_bytes:-1,preload_size:100},0).percent,null);assert.equal(C.update(C.begin(0),{preloaded_bytes:100,preload_size:0},0).percent,null)});
test('no status is not progress',()=>{assert.equal(C.expired(C.update(C.begin(0),null,89999).state,90000),'idle')});
test('poster allows only exact TMDB image path',()=>{assert.equal(C.poster('https://image.tmdb.org/t/p/w500/a.jpg'),'https://image.tmdb.org/t/p/w500/a.jpg');for(const u of ['https://evil.test/t/p/w500/a.jpg','http://image.tmdb.org/t/p/w500/a.jpg','https://image.tmdb.org/t/p/w500/a.svg','https://image.tmdb.org/t/p/w500/a.jpg?token=1','https://user:pass@image.tmdb.org/t/p/w500/a.jpg'])assert.equal(C.poster(u),'')});
test('TorrServer distinguishes missing peers, stalled data and a ready buffer',()=>{
  const stagnant=C.update(C.begin(0),{loaded_size:0,preloaded_bytes:0,preload_size:100,download_speed:0},12000);
  assert.equal(C.transferStatus({seeds:0,peers:0},stagnant,12000),'no-peers');
  assert.equal(C.transferStatus({seeds:null,peers:null},stagnant,12000),'stalled');
  assert.equal(C.transferStatus(null,stagnant,12000),'missing');
  const ready=C.update(stagnant.state,{loaded_size:100,preloaded_bytes:100,preload_size:100},13000);
  assert.equal(C.transferStatus({seeds:0,peers:0},ready,13000),'ready');
  assert.equal(C.transferStatus({seeds:0,peers:0},stagnant,5000),'waiting');
});
