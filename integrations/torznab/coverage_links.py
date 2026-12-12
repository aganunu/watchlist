import sys,json,time,urllib.request as r,urllib.parse as u,pathlib
rows=json.loads(pathlib.Path(sys.argv[1]).read_text())
out=pathlib.Path(sys.argv[2])
for tv in [False,True]:
 prop='P4983' if tv else 'P4947'
 selected=[x for x in rows if 'links' not in x and x['group'].startswith('tv')==tv and len(x.get('ids',[]))==1]
 for i in range(0,len(selected),16):
  block=selected[i:i+16]
  q='SELECT ?id ?q ?ia ?imdb ?name WHERE { VALUES ?id { '+' '.join(json.dumps(x['ids'][0]) for x in block)+' } ?q wdt:'+prop+' ?id . OPTIONAL { ?q wdt:P724 ?ia } OPTIONAL { ?q wdt:P345 ?imdb } OPTIONAL { ?q rdfs:label ?name FILTER(LANG(?name)="en") } }'
  url='https://query.wikidata.org/sparql?'+u.urlencode(dict(format='json',query=q))
  try:
   with r.urlopen(r.Request(url,headers={'User-Agent':'Watchlist/150 (open catalogue coverage)'}),timeout=30) as f:data=json.load(f)['results']['bindings']
   for row in block:
    hits=[v for v in data if v['id']['value']==row['ids'][0]]
    def vals(key):return sorted({h[key]['value'] for h in hits if key in h})
    if len(vals('q'))==1:row.update(links=vals('ia'),imdb=vals('imdb'),label=(vals('name')or [''])[0])
    else:row.update(ambiguous=True)
   print(i,len(data),flush=True)
  except Exception as e:print(e,flush=True)
  out.write_text(json.dumps(rows));time.sleep(2)

out.write_text(json.dumps(rows))
