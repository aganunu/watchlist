// Resolve the identity leg in batches via coverage_links.py. Run the actual
// adapter's remaining network calls and filters. Never add torrents here.
import {api,archiveItems,classicItems,discoverySpecs,nativeProviders} from './workers/discovery.mjs';
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const [input,file]=process.argv.slice(2);
const panel=JSON.parse(fs.readFileSync(input));
const report=[];
const index=JSON.parse(fs.readFileSync(new URL('./identity-index.json',import.meta.url)));
index.aliases=JSON.parse(fs.readFileSync(new URL('./archive-aliases.json',import.meta.url)));
const adapters=nativeProviders(index);
const old=process.argv.includes('--resume')&&fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):[];

for(const row of panel){
 const {title,group,year,ids,original}=row;
 const tv=group.startsWith('tv');
 const record={title,group,year,countries:row.countries,genres:row.genres,metadata:!!row.item?.length,tmdb:ids?.length===1?ids[0]:null,status:'missing-id',torrents:0,peers:null,files:null,playback:null};
 const prior=old.find(x=>x.title===title&&x.tmdb===record.tmdb&&['empty','found'].includes(x.status));
 if(prior){report.push(prior);continue}
 report.push(record);
 if(!record.tmdb)continue;
 if(!row.links){record.status=row.ambiguous?'ambiguous':'error';continue}
 const target={title:original,originalTitle:original,year,tmdbId:Number(record.tmdb),...(tv?{kind:'episode',mediaType:'tv',seasonNumber:1,episodeNumber:1}:{kind:'movie',mediaType:'movie'})};
 const hashes=new Set(),errors=[],hosts=[];
 let stage='no verified crosswalk';
 const provider=discoverySpecs().find(x=>!!x.episodes===tv);
 const probe=async(endpoint,options)=>{
   const url=new URL(endpoint);
   hosts.push(url.hostname);
   if(url.pathname==='/advancedsearch.php')stage='no matching episode in Classic TV';
   if(url.pathname.startsWith('/metadata/'))stage='archive item failed identity, rights, file or torrent checks';
   const response=await fetch(url,options);
   if(!response.ok)errors.push(url.hostname+' '+response.status);
   return response;
 };
 const signal=AbortSignal.timeout(tv?16000:7500),get=api(probe,signal);
 try{
   const bundled=tv?index.series[record.tmdb]?.episodes['1x1']:index.films[record.tmdb];
   const hits=await (bundled?adapters.find(x=>x.episodes===tv).lookup(target,signal,probe):tv?classicItems(provider,target,get,row.label,row.imdb):archiveItems({...provider,originalTitle:original,year},target,get,row.links));
   for(const hit of hits)hashes.add(hit.hash);
 }catch(e){errors.push(e.name==='TimeoutError'?'timeout':e.message.slice(0,40))}
 record.torrents=hashes.size;
 record.status=hashes.size?'found':errors.length?'error':'empty';
 record.reason=errors.join(', ')||(hashes.size?'':stage);
 fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');
 console.log(report.length,record.tmdb,record.status,record.reason);
 if(hosts.length)await wait(errors.some(x=>x.includes('429'))?62000:1500);
}
fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n');