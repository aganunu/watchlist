// Optional real interop check. Isolated Jackett + Prowlarr with only the
// Internet Archive indexer. Keys are read from the process environment.
const fs=require('node:fs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');

async function main(){
  const services=[
    ['Jackett','http://127.0.0.1:9117/api/v2.0/indexers/internetarchive/results/torznab/api',process.env.WATCHLIST_TEST_JACKETT_KEY],
    ['Prowlarr','http://127.0.0.1:19796/1/api',process.env.WATCHLIST_TEST_PROWLARR_KEY]
  ];
  const browser=await chromium.launch({executablePath:process.env.WATCHLIST_TEST_BROWSER,headless:true});
  try{
    const page=await browser.newPage();
    await page.route('**/*',r=>r.abort());
    const code=fs.readFileSync(require.resolve('../integrations/torznab/workers/discovery.mjs'),'utf8').replace(/\nexport \{[^}]+\};\s*$/,'');
    await page.addScriptTag({content:code+'\n'+fs.readFileSync(require.resolve('../integrations/torznab/workers/parser-search.js'),'utf8')});
    const sets=[];
    for(const [name,base,key] of services){
      assert.ok(key&&/^[a-z0-9]+$/i.test(key),'Missing test key');
      const read=async params=>{
        const url=new URL(base);
        url.search=new URLSearchParams(params);
        if(name==='Jackett')url.searchParams.set('apikey',key);
        const response=await fetch(url,{headers:name==='Jackett'?{}:{'X-Api-Key':key},redirect:'error',signal:AbortSignal.timeout(30000)});
        assert.ok(response.ok);
        return response.text();
      };
      const caps=await read({t:'caps'});
      assert.match(caps,/<movie-search\b[^>]*available="yes"/);
      const xml=await read({t:'movie',q:'Night of the Living Dead',limit:20});
      const result=await page.evaluate(async xml=>{
        const rows=await nativeFeed({endpoint:'https://test.invalid/api',queryOnly:true},
          {tmdbId:10331,kind:'movie',mediaType:'movie',title:'Night of the Living Dead'},null,
          async()=>new Response(xml));
        return {observed:[...rows.observations.keys()],releases:rows.length};
      },xml);
      assert.ok(result.observed.length>0);
      assert.equal(result.releases,0,'Generic title results must not authorize playback');
      const parser=name.toLowerCase(),origin=new URL(base).origin;
      const request=await page.evaluate(({parser,origin})=>{
        const t={kind:'movie',mediaType:'movie',title:'The Last Man on Earth',year:'1964',tmdbId:21159};
        const url=origin+parserPaths[parser];
        return {t,url:parserQueries({parser,url},t)[0]};
      },{parser,origin});
      const url=new URL(request.url);
      if(parser==='jackett')url.searchParams.set('apikey',key);
      const resp=await fetch(url,{headers:parser==='jackett'?{}:{'X-Api-Key':key},redirect:'error',signal:AbortSignal.timeout(30000)});
      assert.equal(resp.status,200);
      const json=await resp.json();
      const summary=await page.evaluate(async({parser,json,t})=>{
        const rows=parserRows(json,parser);
        const hits=await searchParser({parser,url:'https://test.invalid'+parserPaths[parser]},t,null,async()=>json);
        return {rows:rows.length,hits:hits.length,manual:hits.every(x=>x.manualMatch&&HASH.test(x.hash)&&!x.url)};
      },{parser,json,t:request.t});
      console.log(name,summary);
      assert.ok(summary.hits>0&&summary.manual);
      sets.push(new Set(result.observed));
      console.log(name,result.observed.length,'hashes, no unverified playback');
    }
    const overlap=[...sets[0]].filter(h=>sets[1].has(h)).length;
    assert.ok(overlap>0);
    console.log('Matching hashes:',overlap);
  }finally{await browser.close()}
}
main().catch(()=>{console.error('Live check failed. Verify the isolated indexers, caps, browser and keys.');process.exitCode=1});
