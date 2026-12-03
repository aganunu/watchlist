const assert = require('node:assert/strict');
const {createHmac} = require('node:crypto');
const {test} = require('node:test');

const url = 'http://127.0.0.1:35432/watchlist_home_invites';
const alice = '00000000-0000-4000-a000-000000000001';
const bob = '00000000-0000-4000-a000-000000000002';
const id = 'r'.repeat(43);
const expired = 'e'.repeat(43);
const cipher = {iv:'b'.repeat(16),ciphertext:'b'.repeat(22),awaiting_sender:false};

function jwt(user){
  const key = process.env.PAIRING_TEST_JWT_KEY;
  assert.match(key || '', /^[a-f0-9]{64}$/);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const data = encode({alg:'HS256',typ:'JWT'})+'.'+encode({role:'authenticated',sub:user});
  return data+'.'+createHmac('sha256',key).update(data).digest('base64url');
}

async function call(user,method,filter,body,expected=200){
  const headers={Prefer:'return=representation','Content-Type':'application/json'};
  if(user)headers.Authorization='Bearer '+jwt(user);
  const result=await fetch(url+'?'+filter,{method,headers,redirect:'error',
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(5000)});
  const raw=await result.text();
  assert.equal(result.status,expected,raw);
  return JSON.parse(raw);
}

test('isolated PostgREST enforces TTL, account isolation and one concurrent approval and redemption',async()=>{
  const matching='id=eq.'+id;
  const approve=matching+'&awaiting_sender=eq.true&select=id';
  const consume=matching+'&awaiting_sender=eq.false&select=iv,ciphertext';
  const [pending]=await call(alice,'POST','select=id,expires_at',
    {id,awaiting_sender:true,iv:'A'.repeat(16),ciphertext:'A'.repeat(22)},201);
  assert.equal(pending.id,id);
  assert.ok(Math.abs(Date.parse(pending.expires_at)-Date.now()-300000)<5000);
  await call(null,'GET','select=id',null,401);
  assert.deepEqual(await call(bob,'GET',matching+'&select=id'),[]);
  assert.deepEqual(await call(bob,'PATCH',approve,cipher),[]);
  assert.deepEqual(await call(alice,'DELETE',consume),[]);
  assert.deepEqual(await call(alice,'PATCH','id=eq.'+expired+'&awaiting_sender=eq.true&select=id',cipher),[]);
  const approvals=await Promise.all([call(alice,'PATCH',approve,cipher),call(alice,'PATCH',approve,cipher)]);
  assert.deepEqual(approvals.flat(),[{id}]);
  assert.deepEqual(await call(bob,'DELETE',consume),[]);
  const consumed=await Promise.all([call(alice,'DELETE',consume),call(alice,'DELETE',consume)]);
  assert.deepEqual(consumed.flat(),[{iv:cipher.iv,ciphertext:cipher.ciphertext}]);
  assert.deepEqual(await call(alice,'DELETE',consume),[]);
});
test('isolated PostgREST approves one phone and consumes a command in exactly one concurrent poll',async()=>{
  const rpc=async(user,action,payload={},media=false)=>{
    const remoteUrl=new URL('/rpc/'+(media?'watchlist_remote_media':'watchlist_remote_control'),url);
    const headers={'Content-Type':'application/json'};
    if(user)headers.Authorization='Bearer '+jwt(user);
    const response=await fetch(remoteUrl,{method:'POST',headers,body:JSON.stringify({p_action:action,p_payload:payload}),signal:AbortSignal.timeout(5000)});
    assert.equal(response.status,user?200:401);
    return response.json();
  };
  await rpc(null,'create');
  const tv=await rpc(alice,'create');
  assert.equal((await rpc(bob,'join',{id:tv.id})).status,'unavailable');
  const phones=await Promise.all([rpc(alice,'join',{id:tv.id}),rpc(alice,'join',{id:tv.id})]);
  assert.deepEqual(phones.map(x=>x.status).sort(),['pending','unavailable']);
  const phone=phones.find(x=>x.status==='pending');
  const sender={id:tv.id,key:phone.key};
  const receiver={id:tv.id,key:tv.key,ready:true};
  assert.equal((await rpc(alice,'send',{...sender,seq:1,command:'play'})).status,'pending');
  assert.equal((await rpc(alice,'approve',receiver)).status,'approved');
  assert.equal((await rpc(alice,'send',{...sender,seq:1,command:'play'})).status,'sent');
  const polled=await Promise.all([rpc(alice,'poll',receiver,true),rpc(alice,'poll',receiver,true)]);
  assert.equal(polled.find(row=>row.command).seq,1);
  assert.equal((await rpc(alice,'status',sender,true)).receipt,null);
  assert.equal((await rpc(bob,'ack',{...receiver,seq:1,result:'applied'},true)).status,'unavailable');
  assert.equal((await rpc(alice,'ack',{...sender,seq:1,result:'applied'},true)).status,'unavailable');
  const receipts=await Promise.all([rpc(alice,'ack',{...receiver,seq:1,result:'applied'},true),rpc(alice,'ack',{...receiver,seq:1,result:'applied'},true)]);
  assert.deepEqual(receipts.map(row=>row.status).sort(),['recorded','unavailable']);
  assert.deepEqual((await rpc(alice,'status',sender,true)).receipt,{seq:1,result:'applied'});
  assert.deepEqual(polled.map(x=>x.command).filter(Boolean),[{name:'play'}]);
  assert.equal((await rpc(alice,'revoke_own',{id:tv.id})).status,'revoked');
  assert.equal((await rpc(alice,'status',sender)).status,'unavailable');
});

test('isolated PostgREST allows exactly one cast and one explicit TV decision',async()=>{
  async function rpc(user,action,payload={}){
    const response=await fetch(new URL('/rpc/watchlist_trusted_devices',url),{
      method:'POST',headers:{'Content-Type':'application/json',...(user?{Authorization:'Bearer '+jwt(user)}:{})},
      body:JSON.stringify({p_action:action,p_payload:payload}), signal:AbortSignal.timeout(5000)
    });
    const result=await response.json();
    assert.equal(response.status,user?200:401,JSON.stringify(result));
    return result;
  }
  await rpc(null,'list');
  const {id,key}=await rpc(alice,'register',{name:'Integration TV',kind:'tv'});
  await rpc(alice,'poll',{id,key,ready:true});
  const target={id,mediaType:'movie',tmdbId:10378};
  assert.equal((await rpc(bob,'send',target)).status,'unavailable');
  const sends=await Promise.all([rpc(alice,'send',target),rpc(alice,'send',target)]);
  assert.deepEqual(sends.map(row=>row.status).sort(),['busy','pending']);
  const request=sends.find(row=>row.request).request;
  const offer=(await rpc(alice,'poll',{id,key,ready:true})).cast;
  assert.deepEqual(offer,{request,mediaType:'movie',tmdbId:10378});
  const decisions=await Promise.all([rpc(alice,'decide',{id,key,request,accept:true}),rpc(alice,'decide',{id,key,request,accept:true})]);
  assert.deepEqual(decisions.map(row=>row.status).sort(),['accepted','unavailable']);
  assert.equal((await rpc(alice,'status',{id,request})).status,'accepted');
  assert.equal((await rpc(alice,'revoke',{id})).status,'revoked');
});
