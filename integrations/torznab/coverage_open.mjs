import fs from 'node:fs';
import vm from 'node:vm';
import {nativeProviders} from './workers/discovery.mjs';
import {setTimeout as delay} from 'node:timers/promises';
const local=name=>new URL(name,import.meta.url);
const html=fs.readFileSync(local('../../index.html'),'utf8'),index=JSON.parse(fs.readFileSync(local('open-index.json')));
const ctx={URL,AbortController,DOMException,TextDecoder,Uint8Array,crypto:globalThis.crypto,fetch,setTimeout,clearTimeout};
const player=vm.runInNewContext(html.slice(html.indexOf('const B25Torr=(()=>{'),html.indexOf('const B25Profiles=(()=>{'))+'\nB25Torr',ctx);
const online=vm.runInNewContext(html.match(/const B24Online = \(\(\) => \{[\s\S]*?\n\}\)\(\);/)[0].replace('const commonsHints={};','const commonsHints=hints;')+'\nB24Online',{...ctx,hints:index.commons});
const blender=nativeProviders(index,bytes=>player.torrentMagnet(bytes)).find(x=>x.id==='blender-direct');
const report=process.argv[2];
if(process.argv.includes('--channel'))index.commons={};
if(!report)throw Error('Provide output file');
const records=process.argv.includes('--resume')?JSON.parse(fs.readFileSync(report)).filter(x=>!x.error&&x.range!==429):[];
const panel=JSON.parse(fs.readFileSync(process.argv[3]));
for(const id of new Set([...panel.filter(x=>!x.group.startsWith('tv')&&x.status!=='ambiguous').map(x=>x.tmdb),...Object.keys(index.blender)])){
  if(records.some(x=>x.id===id)||!id||!(index.blender[id]||index.commons[id]))continue;
  const target={kind:'movie',mediaType:'movie',tmdbId:Number(id)},row={id,commons:0,blender:0,range:null};
  try{
    const rows=index.commons[id]?await online.commonsLookup(target,async(url,options)=>{
      const r=await fetch(url,options);
      if(r.status===429)console.log('Backoff seconds',r.headers.get('Retry-After'));
      return r;
    }):[];
    row.commons=rows.length;
    const releases=index.blender[id]?await blender.lookup(target,AbortSignal.timeout(14000)):[];
    row.blender=releases.length;
    const url=releases.find(r=>r.quality===480)?.archiveMirror||rows.find(r=>r.quality==='360p')?.url||rows[0]?.url;
    if(url){
      const r=await fetch(url,{headers:{Range:'bytes=0-31'},redirect:'manual',signal:AbortSignal.timeout(8000)});
      row.range=r.status;
      row.video=r.status===206&&r.headers.get('content-type')?.startsWith('video/')&&/^bytes 0-31\//.test(r.headers.get('content-range'));
      await r.body?.cancel();
    }
  }catch(e){row.error=e.catalogCode||e.name}
  records.push(row);console.log(JSON.stringify(row));
  fs.writeFileSync(report,JSON.stringify(records,null,2));
  if(row.error==='http_429'||row.range===429)break;
  await delay(4000);
}