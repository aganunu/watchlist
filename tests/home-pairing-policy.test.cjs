const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {PGlite} = require('@electric-sql/pglite');

const migration = readFileSync(path.join(__dirname, '../supabase/migrations/20261129101501_home_engine_device_invites.sql'), 'utf8');
const receiverMigration = readFileSync(path.join(__dirname, '../supabase/migrations/20261129102820_home_engine_receiver_pairing.sql'), 'utf8');
const cleanup = readFileSync(path.join(__dirname, '../supabase/maintenance/clear_expired_home_invites.sql'), 'utf8');
const alice = '00000000-0000-4000-a000-000000000001';
const bob = '00000000-0000-4000-a000-000000000002';
const id = 'a'.repeat(43), otherId = 'b'.repeat(43), expiredId = 'c'.repeat(43);
const revokedId = 'd'.repeat(43);
const iv = 'a'.repeat(16), ciphertext = 'a'.repeat(22);
const table = 'public.watchlist_home_invites';

test('Postgres enforces owner isolation, server expiry, revocation and single consumption', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      insert into auth.users values ('${alice}'), ('${bob}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      -- Simulate broad default grants on existing Supabase projects.
      alter default privileges in schema public grant all on tables to anon, authenticated;
    `);
    await db.exec(migration);
    await db.query(`insert into ${table} values ($1,$2,$3,$4,now()-interval '1 second')`,[expiredId,alice,iv,ciphertext]);
    const as = async (role, user='') => {
      await db.exec(`reset role; set role ${role}`);
      await db.query("select set_config('request.jwt.claim.sub', $1, false)",[user]);
    };
    const insert = key => db.query(`insert into ${table}(id,iv,ciphertext) values ($1,$2,$3) returning owner_id,expires_at`,[key,iv,ciphertext]);
    const consume = key => db.query(`delete from ${table} where id=$1 returning iv,ciphertext`,[key]);
    await as('anon');
    await assert.rejects(consume(id), {code:'42501'});
    await assert.rejects(db.query(`select * from ${table}`), {code:'42501'});
    await assert.rejects(insert(id), {code:'42501'});
    await as('authenticated', alice);
    const before = Date.now();
    const [row] = (await insert(id)).rows;
    assert.equal(row.owner_id,alice);
    assert.ok(+new Date(row.expires_at) >= before + 295000);
    assert.ok(+new Date(row.expires_at) <= Date.now() + 300000);
    await assert.rejects(db.query(`update ${table} set expires_at=now()+interval '1 day'`),{code:'42501'});
    await assert.rejects(db.query(`insert into ${table}(id,iv,ciphertext,owner_id) values ($1,$2,$3,$4)`,[otherId,iv,ciphertext,bob]),{code:'42501'});
    await assert.rejects(db.query(`insert into ${table}(id,iv,ciphertext,expires_at) values ($1,$2,$3,now())`,[otherId,iv,ciphertext]),{code:'42501'});
    assert.deepEqual((await db.query(`select id from ${table}`)).rows,[{id}]);
    assert.deepEqual((await consume(expiredId)).rows,[]);
    await as('authenticated', bob);
    assert.deepEqual((await db.query(`select id from ${table}`)).rows,[]);
    assert.deepEqual((await consume(id)).rows,[]);
    await insert(otherId);
    await as('authenticated', alice);
    assert.deepEqual((await consume(id)).rows,[{iv,ciphertext}]);
    assert.deepEqual((await consume(id)).rows,[]);
    await insert(revokedId);
    assert.deepEqual((await db.query(`delete from ${table} returning id`)).rows,[{id:revokedId}]);
    assert.deepEqual((await consume(revokedId)).rows,[]);
    await as('authenticated', bob);
    assert.deepEqual((await consume(otherId)).rows,[{iv,ciphertext}]);
    await db.exec('reset role');
    await db.exec(receiverMigration);
    await as('authenticated', alice);
    await db.query(`insert into ${table}(id,iv,ciphertext,awaiting_sender) values ($1,repeat('A',16),repeat('A',22),true)`,[id]);
    const approve = key => db.query(`update ${table} set iv=$2,ciphertext=$3,awaiting_sender=false where id=$1 and awaiting_sender returning id`,[key,iv,ciphertext]);
    await as('authenticated', bob);
    assert.deepEqual((await approve(id)).rows,[]);
    await as('authenticated', alice);
    assert.deepEqual((await approve(expiredId)).rows,[]);
    assert.deepEqual((await approve(id)).rows,[{id}]);
    assert.deepEqual((await approve(id)).rows,[]);
    await assert.rejects(db.query(`update ${table} set expires_at=now() where id=$1`,[id]),{code:'42501'});
    assert.equal(Number((await db.query(cleanup)).rows[0].removed),0);
    await db.exec('reset role');
    assert.equal(Number((await db.query(cleanup)).rows[0].removed),1);
    assert.equal(Number((await db.query(cleanup)).rows[0].removed),0);
    assert.deepEqual((await db.query(`select id from ${table}`)).rows,[{id}]);
  } finally {
    await db.close();
  }
});
test('TV remote isolates accounts and capabilities, requires approval, and delivers each command once', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth; create table auth.users (id uuid primary key);
      insert into auth.users values ('${alice}'), ('${bob}');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;`);
    await db.exec(readFileSync(path.join(__dirname,'../supabase/migrations/20261130123000_device_remote_control.sql'),'utf8'));
    const use = async (role,user='')=>{
      await db.exec(`reset role;set role ${role}`);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
    };
    const run = async (action,payload={})=>(await db.query('select public.watchlist_remote_control($1,$2) as data',[action,payload])).rows[0].data;
    await use('anon');
    await assert.rejects(run('create'),{code:'42501'});
    await use('authenticated',alice);
    await assert.rejects(db.query('select * from watchlist_device.remote_sessions'),{code:'42501'});
    const tv=await run('create');
    const receiver={id:tv.id,key:tv.key,ready:true};
    await use('authenticated',bob);
    assert.equal((await run('join',{id:tv.id})).status,'unavailable');
    assert.deepEqual(await run('list'),{status:'ok',sessions:[]});
    await use('authenticated',alice);
    const phone=await run('join',{id:tv.id});
    const sender={id:tv.id,key:phone.key};
    assert.notEqual(phone.key,tv.key);
    assert.equal((await run('join',{id:tv.id})).status,'unavailable');
    assert.equal((await run('send',{...sender,seq:1,command:'play'})).status,'pending');
    assert.equal((await run('approve',sender)).status,'pending');
    assert.equal((await run('approve',receiver)).status,'approved');
    assert.equal((await run('send',{...receiver,seq:1,command:'play'})).status,'invalid');
    assert.equal((await run('send',{...sender,seq:1,command:'exec',text:'invalid'})).status,'invalid');
    assert.equal((await run('send',{...sender,seq:1,command:'seek',seconds:-1})).status,'invalid');
    assert.equal((await run('send',{...sender,seq:1,command:'open',mediaType:'tv',tmdbId:25,ignored:'fixture'})).status,'sent');
    assert.equal((await run('send',{...sender,seq:2,command:'pause'})).status,'busy');
    assert.equal((await run('poll',{...receiver,ready:false})).command,null);
    assert.deepEqual((await run('poll',{...receiver,position:34,duration:100,playing:true})).command,{name:'open',mediaType:'tv',tmdbId:25});
    assert.equal((await run('status',sender)).playback.position,34);
    assert.equal((await run('poll',receiver)).command,null);
    assert.equal((await run('send',{...sender,seq:1,command:'pause'})).status,'replayed');
    const listing=await run('list');
    assert.equal(listing.sessions.length,1);
    assert.ok(listing.sessions[0].approvedAt);
    assert.ok(!JSON.stringify(listing).includes(phone.key));
    await db.exec("reset role; update watchlist_device.remote_sessions set expires_at=now()-interval '1 second'");
    await use('authenticated',alice);
    assert.equal((await run('poll',receiver)).status,'unavailable');
    assert.deepEqual(await run('list'),{status:'ok',sessions:[]});
    const other=await run('create');
    assert.equal((await run('revoke_own',{id:other.id})).status,'revoked');
    assert.equal((await run('join',{id:other.id})).status,'unavailable');
  } finally {await db.close()}
});
