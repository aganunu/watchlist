import {randomBytes} from 'node:crypto';

const backend = 'https://wrzzovcutvugibduwwjm.supabase.co';
const marker = 'watchlist-beta21-smoke-v1';
const key = process.env.WATCHLIST_STAGING_PUBLISHABLE_KEY || '';
const fixtures = ['A', 'B'].map(id => ({
  email: process.env['WATCHLIST_STAGE_' + id + '_EMAIL'] || '',
  password: process.env['WATCHLIST_STAGE_' + id + '_PASSWORD'] || '',
}));


function need(condition, label) {
  if (!condition) throw Error(label);
}
function passed(label) {

  console.log('PASS ' + label);
}
function versionOwner(user) {
  return {version: 1, owner: user, collections: {}, queue: {}, order: [], hidden: {}};
}

async function api(path, {method = 'GET', payload, token = '', prefer} = {}) {
  const headers = {apikey: key, accept: 'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(backend + path, {
    method, headers, body: payload === undefined ? undefined : JSON.stringify(payload),
    redirect: 'error', signal: AbortSignal.timeout(12_000),
  });
  return {status: response.status, body: await response.json().catch(() => null)};
}
function lookup(token, owner) {
  return api('/rest/v1/watchlist_state?select=state,revision&user_id=eq.' + owner, {token});
}
function write(token, state, revision, deviceId) {
  return api('/rest/v1/rpc/save_watchlist_state', {
    method: 'POST', token, payload: {p_state: state, p_expected_revision: revision, p_device_id: deviceId},
  });
}

async function run() {
  need(process.env.WATCHLIST_STAGE_RUN_WRITE === '1', 'Set WATCHLIST_STAGE_RUN_WRITE=1 for dedicated staging fixture accounts.');
  need(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key), 'An existing staging publishable key is required.');
  need(fixtures.every(({email,password})=>/^watchlist-smoke-[a-z0-9][a-z0-9.+_-]*@[^\s@]+\.[^\s@]+$/i.test(email)&&password),
    'Two confirmed watchlist-smoke-* addresses and passwords are required.');
  need(fixtures[0].email.toLowerCase() !== fixtures[1].email.toLowerCase(), 'Use two different staging fixture accounts.');
  const attemptedTokens = [];
  async function login(credentials) {
    const result = await api('/auth/v1/token?grant_type=password', {method:'POST', payload:credentials});
    const session = result.body;
    need(result.status === 200 && session?.access_token && session?.refresh_token && /^[a-f0-9-]{36}$/i.test(session.user?.id),
      'Staging fixture login failed (HTTP ' + result.status + ').');
    attemptedTokens.push(session.access_token);
    return session;
  }
  try {
    const [first, other] = await Promise.all(fixtures.map(login));
    need(first.user.id !== other.user.id, 'Both credentials resolved to the same identity.');
    const refreshed = await api('/auth/v1/token?grant_type=refresh_token', {
      method:'POST', payload:{refresh_token:first.refresh_token},
    });
    need(refreshed.status === 200 && refreshed.body?.user?.id === first.user.id && refreshed.body?.access_token,'Fixture refresh failed.');
    const token = refreshed.body.access_token, owner = first.user.id;
    attemptedTokens.push(token);
    const device = await login(fixtures[0]);
    passed('two Auth accounts, independent session and refresh');

    const [a,b,isolated] = await Promise.all([lookup(token,owner),lookup(other.access_token,other.user.id),lookup(other.access_token,owner)]);
    for(const result of [a,b]){
      need(result.status===200&&Array.isArray(result.body)&&result.body.length<=1,'Fixture state lookup failed.');
      need(!result.body[0]||result.body[0].state?.stageFixture===marker,'A fixture account contains existing non-test data.');
    }
    need(isolated.status===200&&Array.isArray(isolated.body)&&isolated.body.length===0,'RLS exposed another test account.');
    passed('RLS account isolation');
    const rev = a.body[0]?.revision ?? 0;
    const library = 'library:M::Synthetic title::2024';
    const state = {
      ...(a.body[0]?.state||{}), stageFixture:marker,
      organizerV1:versionOwner(owner),
      viewingEvents:{'event-smoke-1':{id:library.slice(8),type:'M',season:0,episode:0,watched:true,at:1000,title:'Synthetic title',source:'manual'},
        'event-smoke-2':{id:library.slice(8),type:'M',season:0,episode:0,watched:true,at:2000,title:'Synthetic title',source:'manual'}},
      libraryAliases:{'M::Synthetic old title::2024':library.slice(8)},
    };
    state.organizerV1.collections['c-smoke']={name:'Synthetic collection',members:{'r-movie':{key:library}}};
    state.organizerV1.queue={'r-movie':{key:library},'r-other':{key:'library:M::Synthetic alternative::2025'}};
    state.organizerV1.order=['r-movie','r-other'];
    const saved = await write(token,state,rev,'smoke-first');
    need(saved.status===200,'Fixture baseline CAS failed.');
    const baseline = await lookup(device.access_token,owner);
    need(baseline.body?.[0]?.state?.viewingEvents?.['event-smoke-2']?.at===2000 &&
      baseline.body?.[0]?.state?.organizerV1?.order?.length===2 &&
      baseline.body?.[0]?.state?.libraryAliases?.['M::Synthetic old title::2024']===library.slice(8),
      'Second session did not observe the fixture.');
    const revision=baseline.body[0].revision;
    const reversed={...state, organizerV1:{...state.organizerV1,order:['r-other','r-movie']}};
    const races=await Promise.all([write(token,state,revision,'smoke-first'),write(device.access_token,reversed,revision,'smoke-second')]);
    need(races.filter(result=>result.status===200).length===1,'Exactly one concurrent CAS must win.');
    const blocked=await write(token,state,revision,'smoke-stale');
    need(blocked.status>=400,'Stale revision was accepted.');
    passed('snapshot round-trip and concurrent CAS');
    if(process.env.WATCHLIST_STAGE_REQUIRE_GUARD==='1'){
      const current=await lookup(token,owner);
      const before=current.body?.[0];
      need(before?.state?.stageFixture===marker,'Guard test needs a synthetic snapshot.');
      const denied=await write(token,{stageFixture:marker},before.revision,'smoke-legacy');
      need(denied.body?.message==='watchlist_client_update_required','Protected old-writer guard did not reject the fixture.');
      const after=await lookup(token,owner);
      need(after.body?.[0]?.revision===before.revision,'Rejected write advanced the revision.');
      passed('hosted old-writer guard');
    }else console.log('SKIP hosted old-writer guard (requires verified staging SQL installation)');

    async function invitation(pending) {
      const id=randomBytes(32).toString('base64url');
      const path='/rest/v1/watchlist_home_invites?id=eq.'+id;
      const payload={id,awaiting_sender:pending,iv:pending?'A'.repeat(16):randomBytes(12).toString('base64url'),ciphertext:pending?'A'.repeat(22):randomBytes(18).toString('base64url')};
      const inserted=await api('/rest/v1/watchlist_home_invites',{method:'POST',token,payload,prefer:'return=representation'});
      need(inserted.status===201,'Staging pairing fixture insert failed.');
      const foreign=await api(path+'&select=id',{token:other.access_token});
      need(foreign.status===200&&foreign.body?.length===0,'Pairing fixture crossed accounts.');
      if(pending){
        const approved=await api(path+'&awaiting_sender=eq.true&select=id',{method:'PATCH',token:device.access_token,
          payload:{awaiting_sender:false,iv:randomBytes(12).toString('base64url'),ciphertext:randomBytes(18).toString('base64url')},prefer:'return=representation'});
        need(approved.status===200&&approved.body?.length===1,'TV pairing fixture approval failed.');
      }
      const consume=()=>api(path+'&awaiting_sender=eq.false&select=id',{method:'DELETE',token,prefer:'return=representation'});
      const [one,two]=await Promise.all([consume(),consume()]);
      need(one.status===200&&two.status===200&&one.body?.length+two.body?.length===1,'Exactly one pairing redemption must succeed.');
    }
    await invitation(false);await invitation(true);
    passed('both pairing storage flows and one-use redemption');
    for(const list of ['popular','trending','latest','upcoming']){
      const edge=await api('/functions/v1/tmdb',{method:'POST',token,payload:{operation:'catalog/list',media:'movie',list,page:1}});
      need(edge.status===200&&Array.isArray(edge.body?.results),'Hosted catalogue ' + list + ' failed (HTTP ' + edge.status + ').');
    }
    const detail=await api('/functions/v1/tmdb',{method:'POST',token,payload:{operation:'tv/details',id:1399}});
    need(detail.status===200&&detail.body?.id===1399,'Hosted authenticated details failed.');
    passed('authenticated TMDB details, discovery and premieres');
    for(const request of [
      {operation:'catalog/related',media:'tv',relation:'similar',id:1399,page:1},
      {operation:'catalog/theme',media:'movie',genre:35,page:1,max_minutes:120},
    ]){
      const result=await api('/functions/v1/tmdb',{method:'POST',token,payload:request});
      need(result.status===200&&Array.isArray(result.body?.results),'Hosted personal Discovery '+request.operation+' failed (HTTP '+result.status+').');
    }
    passed('authenticated related and thematic discovery');
    const logout=await api('/auth/v1/logout?scope=local',{method:'POST',token});
    need([200,204].includes(logout.status),'Staging fixture logout failed.');
    const loggedOut=await api('/auth/v1/token?grant_type=refresh_token',{method:'POST',payload:{refresh_token:refreshed.body.refresh_token}});
    need(loggedOut.status>=400,'Logged-out fixture refresh was accepted.');
    passed('logout revokes refresh');
  }finally{
    await Promise.allSettled(attemptedTokens.map(token=>api('/auth/v1/logout?scope=local',{method:'POST',token})));
  }
}

run().catch(error=>{
  // Protocol assertions contain only local labels and numeric response statuses.
  console.error(error instanceof Error && error.constructor===Error ? error.message : 'Staging smoke failed on transport or response parsing.');
  process.exitCode=1;
});
