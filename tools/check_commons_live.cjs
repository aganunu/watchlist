// Read-only live check of published sources and dynamic discovery independently.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const code=html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0];
const B=vm.runInNewContext(code+'\nB24Online',{URL,AbortController,DOMException,TextDecoder,fetch,setTimeout,clearTimeout});
function probeRows(rows){
  const safe=rows.filter(r=>r.provider==='Wikimedia Commons'&&!r.providerEndpoint&&['mp4','webm'].includes(r.format));
  return [...new Map(safe.sort((a,b)=>{const weight=r=>r.quality==='480p'?0:r.quality==='360p'?1:r.quality==='720p'?2:3;return weight(a)-weight(b)}).map(r=>[r.url,r])).values()].slice(0,3);
}
async function checkMovie(id,{engine=B,fetcher=globalThis.fetch,log=console.log}={}){
  const target={kind:'movie',mediaType:'movie',tmdbId:Number(id)};
  const result={id:Number(id),published:{count:0,verified:0,range:0},dynamic:{status:'not_checked',count:0,verified:0,range:0,stages:[]}};
  const seen=new Map();
  async function checkRows(rows,report,stage){
    report.count=rows.length;
    for(const row of probeRows(rows)){
      let res=seen.get(row.url);
      if(!res){try{res=await engine.commonsProbe(row,fetcher)}catch(_){res={kind:'network'}}seen.set(row.url,res)}
      log('  '+stage+' '+(row.quality||row.format)+' '+JSON.stringify(res));
      if(res.kind==='verified'){report.verified++;if(res.range)report.range++;break;}
    }
  }
  log('TMDB '+id);
  await checkRows(engine.openFilms(target),result.published,'PUBLISHED');
  try{const rows=await engine.commonsLookup(target,fetcher,undefined,{onStage:stage=>{result.dynamic.stages.push(stage);log('  STAGE '+stage.stage+' '+stage.status+' '+stage.count)}});result.dynamic.status=rows.length?'found':'empty';await checkRows(rows,result.dynamic,'DISCOVERY');}
  catch(_){result.dynamic.status='network_or_api_error';log('  DISCOVERY network_or_api_error');}
  result.playbackPrefixVerified=result.published.verified+result.dynamic.verified>0;
  return result;
}
async function main(args=process.argv.slice(2)){
  if(args.length>6||args.some(v=>!(/^[1-9]\d{0,7}$/.test(v))))throw Error('Use up to six positive TMDB movie IDs.');
  const ids=args.length?[...new Set(args)]:['891761','1062079','653'];
  const results=[];for(const id of ids)results.push(await checkMovie(id));
  const passed=results.filter(r=>r.playbackPrefixVerified).length;
  console.log(JSON.stringify({passed,failed:results.length-passed,results,scope:'public API and video prefix only; decoder and TV playback not tested'},null,2));
  process.exitCode=passed===results.length?0:1;
}
module.exports={checkMovie,probeRows};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});
