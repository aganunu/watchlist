// Opt-in live measurement. No account, playback, magnet downloads or reported hashes.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {setTimeout:wait}=require('node:timers/promises');
const {chromium}=require('playwright-core');
const repo=path.join(__dirname,'..'),base=path.join(repo,'integrations/torznab');
const read=p=>fs.readFileSync(p,'utf8');
const [input,output,baseline]=process.argv.slice(2);
async function main(){
  if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('Supply reviewed metadata and a separate output file.');
  if(baseline&&[input,output].some(p=>path.resolve(p)===path.resolve(baseline)))throw Error('Use a new output for a second pass.');
  const targets=JSON.parse(read(input));
  const expected=read(path.join(base,'coverage-panel.txt')).trim().split(/\r?\n/).flatMap(line=>{
    const [group,...titles]=line.split('|');return titles.map(title=>({group,title}));
  });
  assert.equal(expected.length,140);
  assert.deepEqual(targets.map(({group,title})=>({group,title})),expected);
  const previous=baseline?JSON.parse(read(baseline)):null;
  if(previous)assert.deepEqual(previous.map(({group,title})=>({group,title})),expected);
  const report=fs.existsSync(output)?JSON.parse(read(output)):[];
  assert.deepEqual(report.map(({group,title})=>({group,title})),expected.slice(0,report.length));
  if(report.length)assert.equal(!!report[0].secondPass,!!baseline);
  const html=read(path.join(repo,'index.html'));
  const scripts=[
    html.slice(html.indexOf('const B25Catalog=(()=>{'),html.indexOf('// Beta25 B/C: device-local connection')),
    read(path.join(base,'workers/discovery.mjs')).replace(/\nexport \{[^}]+\};\s*$/,''),
    read(path.join(base,'workers/parser-search.js')),
    read(path.join(base,'workers/provider-manager.js'))
  ];
  const browser=await chromium.launch({executablePath:process.env.WATCHLIST_TEST_BROWSER,headless:true});
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    const stops=new Set(),bad=new Set();
    await page.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(url.protocol==='https:'&&r.request().method()==='GET'&&!stops.has(url.hostname)&&(
        previous&&url.hostname==='v3-cinemeta.strem.io'&&/^\/(catalog\/(movie|series)\/top\/search=[^/]+|meta\/(movie|series)\/tt\d+)\.json$/.test(url.pathname)||
        url.hostname==='jacred.su'&&url.pathname==='/api/v2.0/indexers/all/results'||
        url.hostname==='torrentio.strem.fun'&&/^\/stream\/(movie|series)\/tt\d+(:1:1)?\.json$/.test(url.pathname)
      ))return r.continue();
      return r.abort();
    });
    page.on('response',r=>{
      const host=new URL(r.url()).hostname;
      if(r.status()===429)stops.add(host);
      if(!r.ok())bad.add(host+' '+r.status());
    });
    page.on('requestfailed',r=>bad.add(new URL(r.url()).hostname+' '+r.failure()?.errorText));
    await page.addScriptTag({content:scripts.join('\n')});
    // Supply only reviewed cross-IDs and locally bundled aliases. No token or storage access.
    await page.evaluate(index=>{
      const configs=[
        {id:'com.linvo.cinemeta',url:'https://v3-cinemeta.strem.io/manifest.json',searchFallback:true,types:['movie','series']},
        {id:'jackett',name:'JacRed',parser:'jackett',url:'https://jacred.su',types:['movie','series']},
        {id:'com.stremio.torrentio.addon',url:'https://torrentio.strem.fun/manifest.json',stream:true,manual:true,types:['movie','series']}
      ];
      window.b25Owner=()=>'isolated';
      window.b16Load=()=>configs;
      window.state={};
      window.panelManager=createProviderManager(index);
      window.clients=panelManager.active();
      window.testIndex=index;
    },{series:JSON.parse(read(path.join(base,'identity-index.json'))).series,
       aliases:JSON.parse(read(path.join(base,'archive-aliases.json'))),
       seriesImdb:JSON.parse(read(path.join(base,'series-imdb.json')))});
    for(const row of targets.slice(report.length)){
      const {title,group,ids=[],imdb=[],year='',original='',label=''}=row;
      const tv=group.startsWith('tv'),term=title.replace(/ \([^)]*\)$/,'');
      let tmdbId=ids.length===1?Number(ids[0]):null,imdbId=imdb.length===1?imdb[0]:'';
      let data={reason:'missing TMDB ID',count:0},resolved=false;
      bad.clear();
      const prior=previous?.[report.length];
      if(prior?.count)data=prior;
      else if(previous){
        // Never count an ambiguous remake or a series without the requested episode.
        const date=title.match(/\(((?:18|19|20)\d\d) /)?.[1]||String(year);
        const match=await page.evaluate(async({term,tv,tmdbId,date,ambiguous})=>{
          if(ambiguous||!tmdbId&&!date)return null;
          const cards=await panelManager.cinemaSearch(term).catch(()=>[]);
          const same=cards.filter(m=>m.media_type===(tv?'tv':'movie')&&
            (tmdbId?m.id===tmdbId:((m.name||m.title).toLowerCase()===term.toLowerCase()&&(m.first_air_date||m.release_date)===date))&&
            (!tv||m.seasons.some(s=>s.season_number===1&&s.episodes.some(e=>e.episode_number===1))));
          if(same.length===1)return {id:same[0].id,imdb:same[0].imdb_id};
        },{term,tv,tmdbId,date,ambiguous:!!row.ambiguous});
        if(match&&(!imdbId||imdbId===match.imdb)){
          tmdbId=match.id;imdbId=match.imdb;resolved=true;
        }else data={reason:'no unique cross-ID or year match',count:0};
      }
      if(tmdbId&&(!previous||resolved)&&!stops.size){
        const t={tmdbId,title:label||term,originalTitle:original,year,imdbId,
          ...(tv?{kind:'episode',mediaType:'tv',seasonNumber:1,episodeNumber:1}:{kind:'movie',mediaType:'movie'})};
        data=await page.evaluate(async t=>{
          const id=t.kind==='episode'?testIndex.seriesImdb[testIndex.series[t.tmdbId]?.maze]:testIndex.aliases[t.tmdbId]?.[1];
          const seen=new Set(),counts={};
          await Promise.all(clients.map(async p=>{
            const tag=p.parser?'jackett':'stremio';
            if(!p.parser&&!t.imdbId&&!id){counts[tag]='no ID';return}
            const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),p.parser?14500:7500);
            try{
              const rows=B25Catalog.parse({version:1,entries:(await p.lookup(t,ctl.signal)).filter(r=>r.hash)});
              counts[tag]=rows.length;
              for(const r of rows)seen.add(r.hash);
            }catch{counts[tag]=ctl.signal.aborted?'timeout':'error'}finally{clearTimeout(timer)}
          }));
          return {...counts,count:seen.size};
        },t);
      }
      const outcome={title,group,...data,issues:prior?.count?prior.issues:[...bad],
        ...(previous?{secondPass:prior.count?'unchanged':resolved?'confirmed identity':'unconfirmed'}:{})};
      if(stops.size)throw Error('Rate limit reached. Resume later.');
      report.push(outcome);
      fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
      if(report.length%10===0)console.log(report.length,report.filter(r=>r.count).length);
      if(report.length===5&&report.every(r=>!r.count))throw Error('No results on first five, inspect transport.');
      if(!prior?.count)await wait(1800);
    }
  }finally{await browser.close()}
  console.log('Candidate coverage',report.filter(r=>r.count).length,'of',report.length);
}
main().catch(e=>{console.error(e.message.slice(0,160));process.exitCode=1});
