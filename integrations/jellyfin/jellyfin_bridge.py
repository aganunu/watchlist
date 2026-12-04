"""Private-network Jellyfin -> Watchlist provider v1. Standard library only.
Bind loopback. HTTPS and device network ACL must be provided by the operator.
Never expose this bridge directly to the internet; Origin is not authentication.
"""
import os, re, json, time, hmac, hashlib, secrets, urllib.request, urllib.error
from urllib.parse import urlencode, urlsplit, parse_qs
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ID = re.compile(r'^[0-9a-fA-F]{32}$|^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$')
RANGE = re.compile(r'bytes=(?:[0-9]+-[0-9]*|-[0-9]+)$')
MAX_JSON = 2*1024*1024
TTL = 6*3600
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None

def base_url(v, https=False):
    u=urlsplit(v)
    if u.scheme not in (('https',) if https else ('http','https')) or not u.hostname or u.username or u.password or u.query or u.fragment: raise ValueError('Invalid base URL')
    return v.rstrip('/')

def target_from_query(query):
    p=parse_qs(query,strict_parsing=True,max_num_fields=4)
    if any(len(v)!=1 for v in p.values()): raise ValueError('Duplicate field')
    media=p.get('media',[''])[0]
    keys={'media','tmdbId'}|({'season','episode'} if media=='tv' else set())
    if media not in ('movie','tv') or set(p)!=keys: raise ValueError('Invalid target')
    out={'media':media}
    for k in keys-{'media'}:
        v=p[k][0]
        if not re.fullmatch(r'[1-9][0-9]{0,8}',v): raise ValueError('Invalid number')
        out[k]=int(v)
    return out

def exact_item(item, kind, tmdb):
    ids=item.get('ProviderIds') or {}
    return item.get('Type')==kind and ID.fullmatch(str(item.get('Id',''))) and any(k.lower()=='tmdb' and str(v)==str(tmdb) for k,v in ids.items()) and not item.get('IsMissing')

CODECS = {
    'Video': {'h264':'H.264','hevc':'HEVC','av1':'AV1','vp8':'VP8','vp9':'VP9','mpeg2video':'MPEG-2'},
    'Audio': {'aac':'AAC','ac3':'AC-3','eac3':'E-AC-3','dts':'DTS','flac':'FLAC','mp3':'MP3','opus':'Opus','vorbis':'Vorbis'},
}
HDR_RANGES = {'SDR':'SDR','HDR10':'HDR10','HDR10Plus':'HDR10+','HLG':'HLG','DOVI':'Dolby Vision'}

def stream_metadata(source):
    raw=source.get('MediaStreams')
    streams=[item for item in raw[:128] if isinstance(item,dict)] if isinstance(raw,list) else []
    video=next((item for item in streams if item.get('Type')=='Video'),{})
    audio=[item for item in streams if item.get('Type')=='Audio']
    primary=next((item for item in audio if item.get('IsDefault') is True),audio[0] if len(audio)==1 else {})
    info={}
    def number(key,value,ceiling):
        if type(value) is int and 0<value<=ceiling:info[key]=value
    number('width',video.get('Width'),16384)
    number('height',video.get('Height'),16384)
    if not ('width' in info and 'height' in info):
        info.pop('width',None);info.pop('height',None)
    number('bitrateBps',source.get('Bitrate'),2_000_000_000)
    number('sizeBytes',source.get('Size'),16*1024**4)
    number('audioChannels',primary.get('Channels'),32)
    for name,kind,item in [('videoCodec','Video',video),('audioCodec','Audio',primary)]:
        codec=CODECS[kind].get(str(item.get('Codec','')).lower())
        if codec:info[name]=codec
    dynamic=HDR_RANGES.get(str(video.get('VideoRangeType','')))
    if dynamic:info['hdr']=dynamic
    def languages(kind):
        values=(item.get('Language') for item in streams if item.get('Type')==kind)
        return list(dict.fromkeys(v for v in values if isinstance(v,str) and v.lower()!='und' and
            re.fullmatch(r'[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}',v,re.I)))[:12]
    captions=languages('Subtitle')
    if captions:info['subtitleLanguages']=captions
    height=video.get('Height')
    quality=f'{height}p' if type(height) is int and 0<height<=4320 else ''
    return quality,', '.join(languages('Audio'))[:60],info

class Bridge:
    def __init__(self, server, token, user, public, origin, secret=None, opener=None):
        self.server=base_url(server);self.public=base_url(public,True)
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,256}',token or '') or not ID.fullmatch(user): raise ValueError('User token and user id required')
        if urlsplit(origin).scheme!='https' or urlsplit(origin).path or urlsplit(origin).query or urlsplit(origin).fragment or not urlsplit(origin).hostname: raise ValueError('Exact HTTPS app origin required')
        self.token=token;self.user=user;self.origin=origin;self.secret=secret or secrets.token_bytes(32);self.opener=opener or urllib.request.build_opener(NoRedirect())
    def request(self,path,params=None,range_value=None,method='GET'):
        authorization = f'MediaBrowser Client="Watchlist", Device="Bridge", DeviceId="watchlist-bridge", Version="1.0", Token="{self.token}"'
        headers = {'Authorization': authorization, 'Accept-Encoding': 'identity'}
        if range_value: headers['Range']=range_value
        url=self.server+path+('?' + urlencode(params) if params else '')
        return self.opener.open(urllib.request.Request(url,headers=headers,method=method),timeout=15)
    def items(self,path,params):
        with self.request(path,params) as r:
            data=r.read(MAX_JSON+1)
        if len(data)>MAX_JSON: raise ValueError('Oversized metadata')
        obj=json.loads(data);rows=obj.get('Items')
        if not isinstance(rows,list) or len(rows)>200: raise ValueError('Invalid metadata')
        return rows
    def sign(self,item,source,fmt,expiry):
        value=f'{item}/{source}/{fmt}/{expiry}'
        return hmac.new(self.secret,value.encode(),hashlib.sha256).hexdigest()
    def verify(self,item,source,fmt,expiry,signature):
        return bool(ID.fullmatch(item) and ID.fullmatch(source) and fmt in ('mp4','webm') and expiry.isdigit() and len(expiry)<=12 and int(expiry)>int(time.time()) and hmac.compare_digest(self.sign(item,source,fmt,expiry),signature))
    def lookup(self,target):
        kind='Movie' if target['media']=='movie' else 'Series'
        params={'UserId':self.user,'Recursive':'true','IncludeItemTypes':kind,'AnyProviderIdEquals':f"Tmdb.{target['tmdbId']}",'Fields':'ProviderIds,MediaSources,MediaStreams','Limit':30,'EnableTotalRecordCount':'false'}
        rows=[r for r in self.items('/Items',params) if exact_item(r,kind,target['tmdbId'])]
        if kind=='Series':
            eps=[]
            for show in rows[:3]:
                for r in self.items('/Shows/'+show['Id']+'/Episodes',{'UserId':self.user,'Season':target['season'],'Fields':'MediaSources,MediaStreams','Limit':200}):
                    if r.get('Type')=='Episode' and r.get('SeriesId')==show['Id'] and r.get('ParentIndexNumber')==target['season'] and r.get('IndexNumber')==target['episode'] and r.get('IndexNumberEnd') in (None,target['episode']) and not r.get('IsMissing') and ID.fullmatch(str(r.get('Id',''))): eps.append(r)
            rows=eps
        result=[];expiry=int(time.time())+TTL
        for item in rows:
            for src in item.get('MediaSources') or []:
                fmt=str(src.get('Container','')).lower();sid=str(src.get('Id',''))
                if fmt not in ('mp4','webm') or not ID.fullmatch(sid) or src.get('IsRemote') or src.get('Protocol') not in ('File',None) or src.get('SupportsDirectPlay') is not True: continue
                quality,audio,technical=stream_metadata(src)
                sig=self.sign(item['Id'],sid,fmt,str(expiry));url=f"{self.public}/video/{item['Id']}/{sid}/{fmt}/{expiry}/{sig}"
                row={'url':url,'format':fmt,'quality':quality,'label':str(src.get('Name') or 'Jellyfin')[:100],'expiresAt':expiry*1000}
                if audio:row['audio']=audio
                if technical:row['technical']=technical
                result.append(row)
                if len(result)>=30:return result
        return result

def handler(bridge):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass # signed URLs and credentials are not logged
        def cors(self):
            if self.headers.get('Origin')==bridge.origin:self.send_header('Access-Control-Allow-Origin',bridge.origin)
            self.send_header('Vary','Origin');self.send_header('Cache-Control','private, no-store');self.send_header('Referrer-Policy','no-referrer')
        def reply(self,status,body):
            data=json.dumps(body).encode();self.send_response(status);self.cors();self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(data)));self.end_headers()
            if self.command!='HEAD':self.wfile.write(data)
        def do_OPTIONS(self):
            if self.headers.get('Origin')!=bridge.origin:return self.reply(403,{'error':'Forbidden'})
            self.send_response(204);self.cors();self.send_header('Access-Control-Allow-Methods','GET, HEAD, OPTIONS');self.send_header('Access-Control-Allow-Headers','Range');self.end_headers()
        def do_HEAD(self):self.do_GET()
        def do_GET(self):
            u=urlsplit(self.path)
            if self.headers.get('Origin') not in (None,bridge.origin):return self.reply(403,{'error':'Forbidden'})
            if u.path=='/sources' and self.command=='GET':
                try:t=target_from_query(u.query)
                except ValueError:return self.reply(400,{'error':'Invalid target'})
                try:return self.reply(200,{'version':1,'target':t,'sources':bridge.lookup(t)})
                except Exception:return self.reply(502,{'error':'Media server unavailable'})
            m=re.fullmatch(r'/video/([^/]+)/([^/]+)/([^/]+)/([^/]+)/([0-9a-f]{64})',u.path)
            if not m or u.query or not bridge.verify(*m.groups()):return self.reply(404,{'error':'Unavailable'})
            item,source,fmt,_,_=m.groups();rg=self.headers.get('Range')
            if rg and (len(rg)>100 or not RANGE.fullmatch(rg)):return self.reply(416,{'error':'Invalid range'})
            try:r=bridge.request(f'/Videos/{item}/stream.{fmt}',{'Static':'true','MediaSourceId':source,'UserId':bridge.user},rg,self.command)
            except urllib.error.HTTPError as e:
                size=e.headers.get('Content-Range','') if e.headers else ''
                e.close()
                if e.code==416 and rg and re.fullmatch(r'bytes \*/[0-9]{1,19}',size):
                    self.send_response(416);self.cors()
                    self.send_header('Access-Control-Expose-Headers','Content-Range')
                    self.send_header('Content-Range',size);self.send_header('Content-Length','0')
                    self.end_headers();return
                return self.reply(416 if e.code==416 else 502,{'error':'Media unavailable'})
            except Exception:return self.reply(502,{'error':'Media unavailable'})
            with r:
                if r.status not in (200,206) or r.headers.get('Content-Type','').split(';')[0].lower()!='video/'+fmt or not r.headers.get('Content-Length','').isdigit():return self.reply(502,{'error':'Invalid media response'})
                self.send_response(r.status);self.cors();self.send_header('Content-Type','video/'+fmt);self.send_header('Access-Control-Expose-Headers','Content-Range, Accept-Ranges, Content-Length')
                for key in ('Content-Length','Content-Range','Accept-Ranges'):
                    if r.headers.get(key):self.send_header(key,r.headers[key])
                self.end_headers()
                if self.command!='HEAD':
                    try:
                        while chunk:=r.read(65536):self.wfile.write(chunk)
                    except (BrokenPipeError,ConnectionResetError,TimeoutError):pass
    return Handler

if __name__=='__main__':
    b=Bridge(*(os.environ[k] for k in ('JELLYFIN_URL','JELLYFIN_USER_TOKEN','JELLYFIN_USER_ID','WATCHLIST_BRIDGE_HTTPS','WATCHLIST_APP_ORIGIN')))
    print('Private bridge listening on 127.0.0.1:8766; configure HTTPS and device ACL before use.')
    ThreadingHTTPServer(('127.0.0.1',8766),handler(b)).serve_forever()
