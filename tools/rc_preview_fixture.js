(() => {
  const realFetch = window.fetch.bind(window);
  const user = {id:'rc-demo',email:'demo@example.test'};
  const account = () => ({access_token:'rc-access',refresh_token:'rc-refresh',token_type:'bearer',
    expires_at:Math.floor(Date.now()/1000)+3600,user});
  const read = (key,fallback) => JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  const send = (value,status=200) => Promise.resolve(new Response(JSON.stringify(value),{
    status,headers:{'Content-Type':'application/json'}
  }));
  const film = {id:15001,media_type:'movie',title:'Демонстрационный фильм',original_title:'Fixture Film',
    release_date:'2024-02-01',vote_average:8.1,overview:'Тестовый фильм для проверки поиска.',runtime:2};
  const series = {id:15002,media_type:'tv',name:'Демонстрационный сериал',original_name:'Fixture Series',
    first_air_date:'2023-02-01',vote_average:8.3,overview:'Тестовый сериал для проверки сезонов.',
    seasons:[{season_number:1,name:'Сезон 1',episode_count:2}],number_of_seasons:1,number_of_episodes:2};
  const metadata = (operation,id) => {
    if(operation==='search/multi')return {results:[film,series]};
    if(operation==='tv/season/details')return {episodes:[{episode_number:1,name:'Первая серия'},{episode_number:2,name:'Вторая серия'}]};
    return Number(id)===series.id ? series : film;
  };
  window.fetch = (input,options={}) => {
    const url = new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);
    if(options.signal?.aborted)return Promise.reject(new DOMException('Request aborted','AbortError'));
    if(url.hostname==='api.themoviedb.org'){
      const items=url.pathname.split('/');
      return send(metadata(url.pathname.includes('/search/')?'search/multi':items.includes('season')?'tv/season/details':'details',items[3]));
    }
    if(url.hostname.endsWith('.supabase.co'))return send({message:'Production access is blocked in the RC demo.'},403);
    if(url.origin!==location.origin||!url.pathname.includes('/__rc_api/'))return realFetch(input,options);
    const endpoint=url.pathname.split('/__rc_api')[1],body=options.body?JSON.parse(options.body):{};
    if(endpoint==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password'){
      return body.email===user.email&&body.password==='Preview-only-15'?send(account()):send({message:'Invalid login credentials'},400);
    }
    if(endpoint==='/auth/v1/token'&&body.refresh_token==='rc-refresh')return send(account());
    if(endpoint==='/auth/v1/user')return send(user);
    if(endpoint==='/auth/v1/logout')return send({});
    if(endpoint==='/functions/v1/tmdb')return send(metadata(body.operation,body.id));
    const headers=new Headers(options.headers);
    if(headers.get('Authorization')!=='Bearer rc-access')return send({message:'Demo sign-in required.'},401);
    const snapshotKey='rc-demo-cloud';
    const snapshot=read(snapshotKey,null);
    if(endpoint==='/rest/v1/watchlist_state')return send(snapshot?[snapshot]:[]);
    if(endpoint==='/rest/v1/rpc/save_watchlist_state'){
      const revision=snapshot?.revision||0;
      if(body.p_expected_revision!==revision)return send({message:'revision_conflict'},409);
      const row={state:body.p_state,revision:revision+1,updated_by:body.p_device_id,updated_at:new Date().toISOString()};
      localStorage.setItem(snapshotKey,JSON.stringify(row));
      return send(row);
    }
    if(endpoint==='/rest/v1/watchlist_home_invites'){
      const key='rc-demo-invites';
      let rows=read(key,[]).filter(row=>Date.parse(row.expires_at)>Date.now());
      const id=url.searchParams.get('id')?.slice(3),pending=url.searchParams.get('awaiting_sender');
      const matches=row=>(!id||row.id===id)&&(!pending||pending==='eq.'+row.awaiting_sender);
      let selected=rows.filter(matches);
      if(options.method==='POST'){
        if(rows.some(row=>row.id===body.id))return send({message:'Duplicate demo invitation.'},409);
        const row={...body,awaiting_sender:!!body.awaiting_sender,expires_at:new Date(Date.now()+300000).toISOString()};
        rows.push(row);selected=[row];
      }else if(options.method==='PATCH'){
        selected=selected.filter(row=>row.awaiting_sender);
        selected.forEach(row=>Object.assign(row,body));
      }else if(options.method==='DELETE')rows=rows.filter(row=>!matches(row));
      localStorage.setItem(key,JSON.stringify(rows));
      return send(selected,options.method==='POST'?201:200);
    }
    return send({message:'Endpoint is unavailable in the fixture.'},403);
  };
})();
