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
