import fs from 'node:fs';
const base=new URL('./identity-index.json',import.meta.url);
const items=JSON.parse(fs.readFileSync(base)).films;
const u=new URL('https://query.wikidata.org/sparql');
u.search=new URLSearchParams({format:'json',query:'SELECT DISTINCT ?id ?q ?name ?imdb WHERE { ?q wdt:P724 ?a; wdt:P4947 ?id; rdfs:label ?name; wdt:P345 ?imdb . FILTER(lang(?name)="en") } LIMIT 20000'});
const r=await fetch(u,{headers:{'User-Agent':'Watchlist/151 (open archive identities)'},signal:AbortSignal.timeout(60000)});
if(!r.ok)throw Error('HTTP '+r.status);
const rows=(await r.json()).results.bindings;
if(!rows.length||rows.length===20000)throw Error('Incomplete mapping');
const aliases={},seen=new Set();
for(const row of rows){
 const id=row.id.value,name=row.name.value,imdb=row.imdb.value;
 if(!/^[1-9]\d{0,8}$/.test(id)||!items[id]?.length)continue;
 if(seen.has(id)){delete aliases[id];continue}
 seen.add(id);
 if(/^tt\d{6,10}$/.test(imdb)&&name.length<=120&&!/[<>\u0000-\u001f]/.test(name))aliases[id]=[name,imdb];
}
console.log(Object.keys(aliases).length);
if(!Object.keys(aliases).length)throw Error('No matches');
fs.writeFileSync(new URL('./archive-aliases.json',base),JSON.stringify(aliases)+'\n');
