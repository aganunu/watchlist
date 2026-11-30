const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {PGlite} = require('@electric-sql/pglite');

test('snapshot guard preserves Beta 21 fields and tombstones across writes from older clients',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.watchlist_state (id int primary key, state jsonb not null, revision int not null);
    `);
    await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/maintenance/guard_beta21_snapshot.sql'),'utf8'));
    const initial={watched:[],organizerV1:{collections:{one:{members:{a:{deleted:true}}}},queue:{q:{deleted:true}}},
      viewingEvents:{last:{deleted:true}},libraryAliases:{old:'new'}};
    const save=value=>db.query('update public.watchlist_state set state=$1, revision=revision+1 where id=1 and revision=5',[JSON.stringify(value)]);
    await db.query('insert into public.watchlist_state values (1,$1,5)',[JSON.stringify(initial)]);
    await assert.rejects(save({watched:['old']}),/watchlist_client_update_required/);
    await assert.rejects(save({...initial,libraryAliases:{}}),/watchlist_alias_loss/);
    await assert.rejects(save({...initial,viewingEvents:{last:{title:'deleted'}}}),/watchlist_tombstone_loss/);
    await assert.rejects(save({...initial,organizerV1:{...initial.organizerV1,collections:{one:{members:{}}}}}),/watchlist_tombstone_loss/);
    await assert.rejects(save({...initial,organizerV1:{...initial.organizerV1,queue:{q:{key:'stale'}}}}),/watchlist_tombstone_loss/);
    assert.deepEqual((await db.query('select revision, state from public.watchlist_state')).rows,[{revision:5,state:initial}]);
    await save({...initial,watched:['new'],organizerV1:{...initial.organizerV1,collections:{one:{deleted:true}}}});
    await save({watched:['race']});
    assert.equal((await db.query('select revision from public.watchlist_state')).rows[0].revision,6);
  }finally{await db.close()}
});
