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

test('snapshot guard permits explicit deletion and distinct recreated records',async()=>{
  const db=new PGlite();
  try{
    await db.exec('create role anon; create role authenticated; create table public.watchlist_state (id int primary key, state jsonb not null)');
    await db.exec(fs.readFileSync(path.join(__dirname,'../supabase/maintenance/guard_beta21_snapshot.sql'),'utf8'));
    const before={organizerV1:{queue:{one:{key:'old'}},hidden:{one:{key:'old'}},collections:{one:{members:{one:{key:'old'}}}}},viewingEvents:{one:{title:'old'}}};
    await db.query('insert into public.watchlist_state values (1,$1)',[JSON.stringify(before)]);
    const deleted={organizerV1:{queue:{one:{deleted:true}},hidden:{one:{deleted:true}},collections:{one:{members:{one:{deleted:true}}}}},viewingEvents:{one:{deleted:true}}};
    const save=state=>db.query('update public.watchlist_state set state=$1 where id=1',[JSON.stringify(state)]);
    await save(deleted);
    const restored=structuredClone(deleted);
    restored.organizerV1.queue.two={key:'old'};
    restored.organizerV1.hidden.two={key:'old'};
    restored.organizerV1.collections.one.members.two={key:'old'};
    restored.viewingEvents.two={title:'old'};
    await save(restored);
    const removedCollection=structuredClone(restored);
    removedCollection.organizerV1.collections.one={deleted:true};
    removedCollection.organizerV1.collections.two={members:{new:{key:'old'}}};
    await save(removedCollection);
    assert.deepEqual((await db.query('select state from public.watchlist_state')).rows[0].state,removedCollection);
  }finally{await db.close()}
});
