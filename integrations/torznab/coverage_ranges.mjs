// Recheck only previously matched identities. Never submit to a torrent client.
import fs from 'node:fs';
import {nativeProviders} from './workers/discovery.mjs';
import {setTimeout as delay} from 'node:timers/promises';
const [links,report,output]=process.argv.slice(2);
if(!output)throw Error('Provide input crosswalk, discovery report and new output path');
const read=p=>JSON.parse(fs.readFileSync(p));
const index=read(new URL('./identity-index.json',import.meta.url));
index.aliases=read(new URL('./archive-aliases.json',import.meta.url));
const providers=nativeProviders(index),matches=read(report),out={};
const panel=read(links);
if(matches.length!==panel.length||panel.some((x,i)=>matches[i].title!==x.title||matches[i].group!==x.group))throw Error('Wrong panel');
if(fs.existsSync(output))throw Error('Provide an unused output path');
for(const [n,t] of panel.entries()){
  if(!matches[n].torrents)continue;
  const tv=t.group.startsWith('tv'),data=out[t.ids[0]]=[];
  const target={tmdbId:t.ids[0],title:t.label,originalTitle:t.original,year:t.year,kind:tv?'episode':'movie',mediaType:tv?'tv':'movie',seasonNumber:1,episodeNumber:1};
  try{
    const rows=await providers.find(p=>p.id===(tv?'classic-direct':'archive-direct')).lookup(target,AbortSignal.timeout(tv?16000:7500));
    for(const row of rows){
      if(!row.archiveMirror)continue;
      const reply=await fetch(row.archiveMirror,{headers:{Range:'bytes=0-31'},redirect:'manual',signal:AbortSignal.timeout(10000)});
      data.push([reply.status,reply.headers.get('content-type'),reply.headers.get('content-range')]);
      await reply.body?.cancel();
      if(reply.status===429)break;
    }
  }catch(e){data.push([e.name])}
  fs.writeFileSync(output,JSON.stringify(out));
  if(data.some(r=>r[0]===429))break;
  await delay(1500);
}
