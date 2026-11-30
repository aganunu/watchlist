const assert = require('node:assert/strict');
const fs = require('node:fs');
const {stripTypeScriptTypes} = require('node:module');
const path = require('node:path');
const {test} = require('node:test');
const {runInNewContext} = require('node:vm');

const source=stripTypeScriptTypes(fs.readFileSync(path.join(__dirname,'../supabase/functions/tmdb/index.ts'),'utf8'));
const input={operation:'catalog/list',media:'tv',list:'trending',page:2};

function startEdge(){
  let handler,now=Date.UTC(2026,10,30);
  const upstream=[];
  const env={SUPABASE_URL:'https://auth.example.test',TMDB_READ_ACCESS_TOKEN:'fixture-server-token'};
  runInNewContext(source,{
    Deno:{env:{get:key=>env[key]},serve:callback=>{handler=callback}},
    Date:class extends Date {static now(){return now}},Request,Response,URLSearchParams,
    fetch:async(url,options)=>{
      if(url===env.SUPABASE_URL+'/auth/v1/user'){
        const token=options.headers.Authorization;
        return token.startsWith('Bearer user-')?Response.json({id:token.slice(7)}):new Response(null,{status:401});
      }
      upstream.push(url);
      return Response.json({results:[],total_pages:1});
    },
  });
  const request=(body,token='user-a')=>handler(new Request('https://edge.example.test',{
    method:'POST',headers:token?{Authorization:'Bearer '+token,apikey:'fixture-public'}:{},body:JSON.stringify(body),
  }));
  return {upstream,request,advance:()=>{now+=60_000}};
}

test('catalog Edge checks user and accepts only known bounded catalog parameters',async()=>{
  const edge=startEdge();
  assert.equal((await edge.request(input,null)).status,401);
  assert.equal((await edge.request(input,'bad')).status,401);
  for(const body of [{...input,page:0},{...input,page:11},{...input,page:1.5},{...input,page:'2'},
    {...input,media:'person'},{...input,list:'daily'},{...input,url:'https://example.test'},{operation:'other'}]){
    assert.equal((await edge.request(body)).status,400);
  }
  assert.deepEqual(edge.upstream,[]);
  assert.equal((await edge.request(input)).status,200);
  await edge.request({...input,media:'movie',list:'popular',page:1});
  await edge.request({operation:'tv/season/details',id:8,season_number:1});
  assert.deepEqual(edge.upstream,[
    'https://api.themoviedb.org/3/trending/tv/week?language=ru-RU&page=2',
    'https://api.themoviedb.org/3/movie/popular?language=ru-RU&page=1',
    'https://api.themoviedb.org/3/tv/8/season/1?language=ru-RU',
  ]);
});

test('catalog Edge budget is per authenticated account with bounded per-isolate traffic',async()=>{
  const edge=startEdge();
  for(let i=0;i<20;i++)assert.equal((await edge.request(input)).status,200);
  const denied=await edge.request(input);
  assert.equal(denied.status,429);
  assert.equal(denied.headers.get('retry-after'),'60');
  assert.equal((await edge.request(input,'user-other')).status,200);
  for(let i=0;i<279;i++)assert.equal((await edge.request(input,'user-'+i)).status,200);
  assert.equal((await edge.request(input,'user-last')).status,429);
  assert.equal(edge.upstream.length,300);
  edge.advance();
  assert.equal((await edge.request(input)).status,200);
});

test('release windows and filters build fixed TMDB Discover paths',async()=>{
  const edge=startEdge();
  const request={...input,list:'upcoming',genre:18,year:2026,min_rating:7};
  for(const invalid of [{genre:'18|35'},{genre:9999},{year:1899},{year:2026.5},{min_rating:11},{min_rating:'7'},{list:'popular'}]){
    assert.equal((await edge.request({...request,...invalid})).status,400);
  }
  assert.equal((await edge.request(request)).status,200);
  assert.equal((await edge.request({...request,media:'movie',list:'latest'})).status,200);
  const [tv,movie]=edge.upstream.map(value=>new URL(value));
  assert.equal(tv.pathname,'/3/discover/tv');
  assert.equal(tv.searchParams.get('first_air_date.gte'),'2026-12-01');
  assert.equal(tv.searchParams.get('first_air_date.lte'),'2027-05-29');
  assert.equal(tv.searchParams.get('first_air_date_year'),'2026');
  assert.equal(tv.searchParams.get('with_genres'),'18');
  assert.equal(tv.searchParams.get('vote_average.gte'),'7');
  assert.equal(tv.searchParams.get('sort_by'),'first_air_date.asc');
  assert.equal(movie.pathname,'/3/discover/movie');
  assert.equal(movie.searchParams.get('primary_release_date.lte'),'2026-11-30');
  assert.equal(movie.searchParams.get('primary_release_date.gte'),'2026-09-01');
  assert.equal(movie.searchParams.get('sort_by'),'primary_release_date.desc');
});

test('related and thematic discovery validate a bounded allowlist before reaching TMDB',async()=>{
  const edge=startEdge();
  const related={operation:'catalog/related',media:'tv',relation:'similar',id:8,page:2};
  const theme={operation:'catalog/theme',media:'movie',genre:35,page:1,max_minutes:120};
  for(const invalid of [{...related,id:-1},{...related,page:6},{...related,relation:'https://example.test'},
    {...related,history:[]},{...theme,genre:10765},{...theme,media:'tv'},{...theme,max_minutes:120.2}]){
    assert.equal((await edge.request(invalid)).status,400);
  }
  assert.equal((await edge.request(related,null)).status,401);
  assert.deepEqual(edge.upstream,[]);
  assert.equal((await edge.request(related)).status,200);
  assert.equal((await edge.request(theme)).status,200);
  const [first,second]=edge.upstream.map(value=>new URL(value));
  assert.equal(first.pathname,'/3/tv/8/similar');
  assert.equal(first.searchParams.get('page'),'2');
  assert.equal(second.pathname,'/3/discover/movie');
  assert.equal(second.searchParams.get('with_genres'),'35');
  assert.equal(second.searchParams.get('with_runtime.lte'),'120');
});
