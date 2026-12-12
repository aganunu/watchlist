import sys,json,urllib.parse as u,urllib.request as r,time,pathlib
base=pathlib.Path(__file__).parent
rows=[dict(group=g,title=t) for line in (base/'coverage-panel.txt').read_text(encoding='utf8').splitlines() for g,*ts in [line.split('|')] for t in ts]
def query(titles):
 q='SELECT ?page ?item ?movie ?tv ?pub ?original ?country ?genre WHERE { VALUES ?page { '+' '.join('<https://en.wikipedia.org/wiki/'+u.quote(t.replace(' ','_'),safe="():,'")+'>' for t in titles)+' } ?page schema:about ?item . OPTIONAL {?item wdt:P4947 ?movie} OPTIONAL {?item wdt:P4983 ?tv} OPTIONAL {?item wdt:P577|wdt:P580 ?pub} OPTIONAL {?item wdt:P1476 ?original} OPTIONAL {?item wdt:P495 ?country} OPTIONAL {?item wdt:P136 ?genre} }'
 url='https://query.wikidata.org/sparql?'+u.urlencode(dict(format='json',query=q))
 with r.urlopen(r.Request(url,headers={'User-Agent':'Watchlist/150 (open catalogue coverage)'}),timeout=45) as f:return json.load(f)['results']['bindings']
output=pathlib.Path(sys.argv[1])
if output.exists():
 old=json.loads(output.read_text())
 assert [r['title'] for r in rows]==[r['title'] for r in old]
 rows=old
missing=[row for row in rows if not row.get('ids')]
for i in range(0,len(missing),4):
 block=missing[i:i+4]
 try:
  results=query([row['title'] for row in block])
  for row in block:
   match=[x for x in results if u.unquote(x['page']['value'].split('/wiki/')[1]).replace('_',' ')==row['title']]
   def values(key):return sorted({x[key]['value'].split('/')[-1] for x in match if key in x})
   ids=values('tv' if row['group'].startswith('tv') else 'movie')
   row.update(item=values('item'),ids=ids,year=(values('pub')or [''])[0][:4],original=(values('original')or [row['title'].split(' (')[0]])[0],countries=values('country'),genres=values('genre'))
 except Exception as e: print(i,str(e),flush=True)
 print(i,sum(bool(x.get('ids')) for x in rows),flush=True)
 output.write_text(json.dumps(rows))
 time.sleep(2)

# English Wikipedia titles can move or contain punctuation escaped differently in RDF.
missing=[row for row in rows if not row.get('item')]
for i in range(0,len(missing),4):
 block=missing[i:i+4]
 url='https://www.wikidata.org/w/api.php?'+u.urlencode(dict(format='json',action='wbgetentities',sites='enwiki',titles='|'.join(row['title'] for row in block),props='sitelinks|claims',sitefilter='enwiki'))
 with r.urlopen(r.Request(url,headers={'User-Agent':'Watchlist/150 (open catalogue coverage)'}),timeout=30) as f:entities=json.load(f)['entities']
 for row in block:
  matches=[e for e in entities.values() if e.get('sitelinks',{}).get('enwiki',{}).get('title')==row['title']]
  if len(matches)!=1:continue
  entity=matches[0]
  def claims(k):
   return [c['mainsnak']['datavalue']['value'] for c in entity['claims'].get(k,[]) if 'datavalue' in c['mainsnak'] and c['rank']!='deprecated']
  dates=claims('P577') or claims('P580')
  row.update(item=[entity['id']],ids=claims('P4983' if row['group'].startswith('tv') else 'P4947'),
             original=(claims('P1476') or [{}])[0].get('text',row['title'].split(' (')[0]),year=dates[0]['time'][1:5] if dates else '',
             countries=[x['id'] for x in claims('P495')],genres=[x['id'] for x in claims('P136')])
 output.write_text(json.dumps(rows))
 time.sleep(3)
