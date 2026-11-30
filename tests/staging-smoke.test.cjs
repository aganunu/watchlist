const assert = require('node:assert/strict');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {test} = require('node:test');

test('hosted smoke refuses a non-fixture account before issuing any network request',()=>{
  const source=Buffer.from('globalThis.fetch=()=>{console.error("UNEXPECTED NETWORK");process.exit(88)}').toString('base64');
  const script=path.join(__dirname,'../tools/staging_smoke.mjs');
  const result=spawnSync(process.execPath,['--import','data:text/javascript;base64,'+source,script],{
    encoding:'utf8',
    env:{...process.env,WATCHLIST_STAGE_RUN_WRITE:'1',WATCHLIST_STAGING_PUBLISHABLE_KEY:'sb_publishable_fixture',
      WATCHLIST_STAGE_A_EMAIL:'regular@example.test',WATCHLIST_STAGE_A_PASSWORD:'fixture-a',
      WATCHLIST_STAGE_B_EMAIL:'watchlist-smoke-b@example.test',WATCHLIST_STAGE_B_PASSWORD:'fixture-b'},
  });
  assert.equal(result.status,1);
  assert.match(result.stderr,/Two confirmed watchlist-smoke-/);
  assert.doesNotMatch(result.stderr,/UNEXPECTED NETWORK|fixture-a|fixture-b/);
});
