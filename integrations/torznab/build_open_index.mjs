// Offline identity hints only. Playback must recheck live file metadata.
import fs from 'node:fs';
async function query(q){
  const u=new URL('https://query.wikidata.org/sparql');
  u.search=new URLSearchParams({query:q,format:'json'});
  const r=await fetch(u,{headers:{'User-Agent':'Watchlist/150 (open catalogue coverage)'},signal:AbortSignal.timeout(45000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  const rows=(await r.json()).results.bindings;
  if(rows.length>=20000||!rows.length)throw Error('Incomplete mapping');
  const ids=new Map();
  for(const row of rows){
    if(!/^[1-9]\d{0,8}$/.test(row.id.value))continue;
    if(!ids.has(row.id.value))ids.set(row.id.value,[]);
    ids.get(row.id.value).push(row);
  }
  return [...ids].filter(([,v])=>new Set(v.map(x=>x.film.value)).size===1);
}
const commons={},blender={};
for(const [id,rows] of await query('SELECT DISTINCT ?film ?id ?video WHERE { ?film wdt:P4947 ?id; p:P10 ?statement. ?statement ps:P10 ?video; pq:P3831 wd:Q89347362. FILTER NOT EXISTS { ?statement pq:P3831 wd:Q622550 } FILTER NOT EXISTS { ?statement wikibase:rank wikibase:DeprecatedRank } } LIMIT 20000')){
  const names=[];
  for(const row of rows){
    const m=/^https?:\/\/commons\.wikimedia\.org\/wiki\/Special:FilePath\/([^?#]+)$/.exec(row.video.value);
    if(!m)continue;
    const name=decodeURIComponent(m[1]);
    if(name.length<=220&&!/[\/\\|#<>\u0000-\u001f]/u.test(name)&&/\.(webm|mp4|ogv|mpeg|mpg)$/i.test(name))names.push(name);
  }
  if(names.length&&names.length<=8)commons[id]=[...new Set(names)].sort();
}
for(const [id,rows] of await query('SELECT DISTINCT ?film ?id ?name WHERE { VALUES ?org {wd:Q883799 wd:Q9659110} { ?film wdt:P272|wdt:P750|wdt:P88 ?org } UNION { ?studio rdfs:label "Blender Animation Studio"@en . ?film wdt:P272 ?studio } ?film wdt:P4947 ?id; rdfs:label ?name. FILTER(lang(?name)="en") } LIMIT 20000')){
  if(rows.length===1)blender[id]=rows[0].name.value;
}
console.log(Object.keys(commons).length,blender);
if(!Object.keys(commons).length||!Object.keys(blender).length)throw Error('Missing open identities');
fs.writeFileSync(new URL('./open-index.json',import.meta.url),JSON.stringify({commons,blender})+'\n');
