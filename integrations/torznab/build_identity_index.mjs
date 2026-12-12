// Optional maintainer task. No torrent hashes, server addresses or credentials.
import fs from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {ID} from './workers/discovery.mjs';
async function get(url){
  const res=await fetch(url,{headers:{'User-Agent':'Watchlist/150 (open catalogue coverage)'},signal:AbortSignal.timeout(60000)});
  if(!res.ok)throw Error('HTTP '+res.status+' '+new URL(url).hostname);
  return res.json();
}
async function query(fields,where){
  const u=new URL('https://query.wikidata.org/sparql');
  u.search=new URLSearchParams({query:'SELECT ?q ?t '+fields+' WHERE { '+where+' } LIMIT 30000',format:'json'});
  const data=(await get(u)).results.bindings;
  if(data.length===30000)throw Error('Incomplete mapping');
  const grouped=new Map();
  for(const row of data){
    const id=row.t.value;
    if(!/^[1-9]\d{0,8}$/.test(id))continue;
    if(!grouped.has(id))grouped.set(id,[]);
    grouped.get(id).push(row);
  }
  return [...grouped].filter(([,rows])=>new Set(rows.map(r=>r.q.value)).size===1);
}
const films={},series={};
for(const [id,rows] of await query('?a','?q wdt:P724 ?a ; wdt:P4947 ?t .')){
  const links=[...new Set(rows.map(r=>r.a.value).filter(v=>ID.test(v)))].sort();
  if(links.length)films[id]=links;
}
console.log('Films',Object.keys(films).length);
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().replace(/^the /,'');
const archive=new URL('https://archive.org/advancedsearch.php');
archive.search=new URLSearchParams({q:'collection:classic_tv AND mediatype:movies AND licenseurl:*',rows:5000,output:'json','fl[]':'title,licenseurl'});
const titles=(await get(archive)).response.docs.filter(r=>/publicdomain|licenses\/by(-sa)?\//.test(r.licenseurl)&&typeof r.title==='string').map(r=>norm(r.title));
const shows=await query('?name ?imdb','?q wdt:P4983 ?t ; wdt:P345 ?imdb ; wdt:P580 ?date ; rdfs:label ?name . FILTER(lang(?name)="en" && YEAR(?date)>=1940 && YEAR(?date)<1970)');
for(const [id,rows] of shows){
  if(new Set(rows.map(x=>x.imdb.value)).size!==1)continue;
  const name=rows[0].name.value,key=norm(name),imdb=rows[0].imdb.value;
  if(key.length<5||!titles.some(t=>t.startsWith(key+' '))||!/^tt\d{6,10}$/.test(imdb))continue;
  await wait(1400);
  const hits=(await get('https://api.tvmaze.com/search/shows?q='+encodeURIComponent(name))).map(r=>r.show).filter(r=>r.externals?.imdb===imdb&&norm(r.name)===key);
  if(hits.length!==1)continue;
  const show=hits[0],episodes={};
  await wait(1400);
  for(const ep of await get('https://api.tvmaze.com/shows/'+show.id+'/episodes')){
    if(!ep.airdate||!ep.name||!ep.number||!ep.season||!titles.some(t=>t.startsWith(key+' ')&&t.includes(norm(ep.name))))continue;
    const k=ep.season+'x'+ep.number;
    episodes[k]=Object.hasOwn(episodes,k)?null:[ep.name,ep.airdate];
  }
  if(Object.keys(episodes).length)series[id]={name,maze:show.id,episodes};
  console.log(id,name,Object.keys(episodes).length);
}
if(!Object.keys(series).length||!Object.keys(films).length)throw Error('Empty catalogue');
fs.writeFileSync(new URL('./identity-index.json',import.meta.url),JSON.stringify({films,series})+'\n');
