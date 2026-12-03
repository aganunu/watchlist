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
    await db.exec(readFileSync(path.join(__dirname,'../supabase/migrations/20261203135047_native_remote_receipts.sql'),'utf8'));
    const use = async (role,user='')=>{
      await db.exec(`reset role;set role ${role}`);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
    };
    const run = async (action,payload={})=>(await db.query('select public.watchlist_remote_control($1,$2) as data',[action,payload])).rows[0].data;
    const media = async (action,payload={})=>(await db.query('select public.watchlist_remote_media($1,$2) as data',[action,payload])).rows[0].data;
    await use('anon');
    await assert.rejects(run('create'),{code:'42501'});
    await assert.rejects(media('poll'),{code:'42501'});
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
    await db.exec("reset role; update watchlist_device.remote_sessions set last_sent_at=now()-interval '2 seconds'");
    await use('authenticated',alice);
    assert.equal((await run('send',{...sender,seq:2,command:'seek',seconds:42})).status,'sent');
    assert.equal((await media('ack',{...receiver,seq:2,result:'applied'})).status,'unavailable');
    const delivered=await media('poll',{...receiver,position:30,duration:100,title:'https://media.test/?auth=private',season:2,episode:3,buffering:true});
    assert.deepEqual(delivered.command,{name:'seek',seconds:42});
    assert.equal(delivered.seq,2);
    assert.ok(delivered.ttlMs>0&&delivered.ttlMs<=10000);
    assert.equal((await media('poll',{...receiver,title:'Show'})).command,null);
    assert.equal((await media('ack',{...sender,seq:2,result:'applied'})).status,'unavailable');
    await use('authenticated',bob);
    assert.equal((await media('ack',{...receiver,seq:2,result:'applied'})).status,'unavailable');
    await use('authenticated',alice);
    assert.equal((await media('status',sender)).receipt,null);
    assert.equal((await media('ack',{...receiver,seq:2,result:'applied'})).status,'recorded');
    assert.equal((await media('ack',{...receiver,seq:2,result:'rejected'})).status,'unavailable');
    const status=await media('status',sender);
    assert.deepEqual(status.receipt,{seq:2,result:'applied'});
    assert.equal(status.native.title,'Show');
    const listing=await run('list');
    assert.equal(listing.sessions.length,1);
    assert.ok(listing.sessions[0].approvedAt);
    assert.ok(!JSON.stringify(listing).includes(phone.key));
    await db.exec("reset role; update watchlist_device.remote_sessions set expires_at=now()-interval '1 second'");
    await use('authenticated',alice);
    assert.equal((await run('poll',receiver)).status,'unavailable');
    assert.equal((await media('poll',receiver)).status,'unavailable');
    assert.equal((await media('ack',{...receiver,seq:2,result:'applied'})).status,'unavailable');
    assert.deepEqual(await run('list'),{status:'ok',sessions:[]});
    const other=await run('create');
    assert.equal((await run('revoke_own',{id:other.id})).status,'revoked');
    assert.equal((await run('join',{id:other.id})).status,'unavailable');
  } finally {await db.close()}
});

test('trusted receivers require local proof, scoped acknowledgement and revoke bound remote sessions', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth; create table auth.users (id uuid primary key);
      insert into auth.users values ('${alice}'), ('${bob}');
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;`);
    for(const file of ['20261130123000_device_remote_control','20261203135047_native_remote_receipts','20261203142244_trusted_devices_and_casts']){
      await db.exec(readFileSync(path.join(__dirname,'../supabase/migrations',file+'.sql'),'utf8'));
    }
    const user = async (id,role='authenticated')=>{
      await db.exec(`reset role; set role ${role}`);
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
    };
    const trusted=async(action,payload={})=>(await db.query('select public.watchlist_trusted_devices($1,$2) as data',[action,payload])).rows[0].data;
    const remote=async(action,payload={})=>(await db.query('select public.watchlist_remote_control($1,$2) as data',[action,payload])).rows[0].data;
    await user('','anon');
    await assert.rejects(trusted('list'),{code:'42501'});
    await user(alice);
    await assert.rejects(db.query('select * from watchlist_device.trusted_receivers'),{code:'42501'});
    await assert.rejects(db.query('select * from watchlist_device.cast_requests'),{code:'42501'});
    assert.equal((await trusted('register',{name:'https://private.invalid',kind:'tv'})).status,'invalid');
    const {id,key,status}=await trusted('register',{name:'Гостиная',kind:'tv'});
    assert.equal(status,'registered');
    const send={id,mediaType:'movie',tmdbId:10378};
    assert.equal((await trusted('send',send)).status,'offline');
    assert.equal((await trusted('poll',{id,key:bob,ready:true})).status,'unavailable');
    assert.equal((await trusted('poll',{id,key,ready:true})).status,'ready');
    const listing=await trusted('list');
    assert.equal(listing.devices[0].name,'Гостиная');
    assert.equal(listing.devices[0].available,true);
    assert.ok(!JSON.stringify(listing).includes(key));
    const cast=await trusted('send',{...send,url:'https://private.invalid'});
    assert.equal(cast.status,'pending');
    assert.equal((await trusted('send',send)).status,'busy');
    const request={id,request:cast.request};
    await user(bob);
    assert.deepEqual((await trusted('list')).devices,[]);
    for(const action of ['send','status','cancel','decide','revoke','poll']){
      assert.equal((await trusted(action,{...send,...request,key,accept:true})).status,'unavailable',action);
    }
    await user(alice);
    assert.deepEqual((await trusted('poll',{id,key,ready:true})).cast,{request:cast.request,mediaType:'movie',tmdbId:10378});
    assert.equal((await trusted('decide',{...request,key:bob,accept:true})).status,'unavailable');
    assert.equal((await trusted('cancel',request)).status,'cancelled');
    assert.equal((await trusted('decide',{...request,key,accept:true})).status,'unavailable');
    await db.exec("reset role; update watchlist_device.trusted_receivers set last_cast_at=null");
    await user(alice);
    const second={id,request:(await trusted('send',send)).request};
    assert.equal((await trusted('decide',{...second,key,accept:true})).status,'accepted');
    assert.equal((await trusted('decide',{...second,key,accept:true})).status,'unavailable');
    await db.exec("reset role; update watchlist_device.trusted_receivers set last_cast_at=null");
    await user(alice);
    const third={id,request:(await trusted('send',send)).request};
    await db.exec("reset role; update watchlist_device.cast_requests set expires_at=now()-interval '1 second' where status='pending'");
    await user(alice);
    assert.equal((await trusted('decide',{...third,key,accept:true})).status,'expired');
    assert.equal((await trusted('poll',{id,key,ready:true})).cast,null);
    const session=await remote('create');
    const binding={id,key,remote:session.id,remoteKey:session.key};
    assert.equal((await trusted('bind_remote',{...binding,remoteKey:bob})).status,'unavailable');
    assert.equal((await trusted('bind_remote',binding)).status,'bound');
    const phone=await remote('join',{id:session.id});
    await remote('approve',{id:session.id,key:session.key});
    assert.equal((await trusted('list')).devices[0].sessions,1);
    assert.equal((await trusted('revoke',{id})).status,'revoked');
    assert.equal((await trusted('poll',{id,key})).status,'unavailable');
    assert.equal((await remote('status',{id:session.id,key:phone.key})).status,'unavailable');
    await db.exec('reset role');
    await db.exec(readFileSync(path.join(__dirname,'../supabase/maintenance/rollback_trusted_devices_and_casts.sql'),'utf8'));
    await assert.rejects(trusted('list'),{code:'42883'});
    assert.equal((await remote('list')).status,'ok');
  } finally {await db.close()}
});
