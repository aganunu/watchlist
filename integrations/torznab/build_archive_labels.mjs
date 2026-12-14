// Rebuild only after archive-aliases.json. Keep the two queries separate to
// avoid a large multilingual join. A failed query must leave prior data intact.
import fs from 'node:fs';
const aliases=JSON.parse(fs.readFileSync(new URL('./archive-aliases.json',import.meta.url)));
const data={};
async function query(query){
  const u=new URL('https://query.wikidata.org/sparql');
  u.search=new URLSearchParams({format:'json',query});
  const r=await fetch(u,{headers:{'User-Agent':'Watchlist/151 (open catalogue metadata)'},signal:AbortSignal.timeout(65000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  const rows=(await r.json()).results.bindings;
  if(!rows.length||rows.length>=40000)throw Error('Incomplete mapping');
  return rows.filter(x=>aliases[x.id.value]?.[1]===x.imdb.value);
}
for(const row of await query('SELECT DISTINCT ?id ?imdb ?date WHERE { ?q wdt:P724 ?a; wdt:P4947 ?id; wdt:P345 ?imdb; wdt:P577 ?date . } LIMIT 40000')){
  const id=row.id.value,year=Number(row.date?.value?.slice(0,4));
  if(Number.isInteger(year)&&year>=1870&&year<=2100&&!(data[id]?.[0]<=year))data[id]=[year,''];
}
for(const row of await query('SELECT DISTINCT ?id ?imdb ?label WHERE { ?q wdt:P724 ?a; wdt:P4947 ?id; wdt:P345 ?imdb; rdfs:label ?label FILTER(lang(?label)="ru") } LIMIT 40000')){
  const id=row.id.value,name=row.label.value;
  if(data[id]&&name.length<=120&&!/[<>\u0000-\u001f]/.test(name))data[id][1]=name;
}
if(Object.keys(data).length<1000||!Object.values(data).some(x=>x[1]))throw Error('Missing mappings');
fs.writeFileSync(new URL('./archive-labels.json',import.meta.url),JSON.stringify(data)+'\n');
