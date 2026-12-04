"""Exercise a real TorrServer against an isolated synthetic BitTorrent peer.

All servers bind loopback, and TorrServer runs with a temporary profile.
Pass an existing MatriX executable and a synthetic MP4. The optional ready
file hands the validated loopback origin and exact file to an emulator test.
"""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import argparse
import hashlib
import json
import os
import socket
import socketserver
import struct
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("binary", type=Path)
parser.add_argument("clip", type=Path)
parser.add_argument("--second-clip", type=Path, help="Register a two-episode synthetic torrent")
parser.add_argument("--ready-file", type=Path)
parser.add_argument("--hold-seconds", type=int, default=0, choices=range(301), metavar="0..300")
args = parser.parse_args()
binary = args.binary.resolve(strict=True)
clip = args.clip.resolve(strict=True)
clips=[clip]+([args.second_clip.resolve(strict=True)] if args.second_clip else [])
if not all(file.is_file() and file.stat().st_size>=12288 for file in clips):
    parser.error("Use synthetic MP4 files of at least 12288 bytes")
if sum(file.stat().st_size for file in clips)>32*1024*1024:
    parser.error("Synthetic clips must total at most 32 MiB")
if args.ready_file and args.ready_file.exists():
    parser.error("Use a fresh ready-file path")
piece_length=16384
files=[file.read_bytes() for file in clips]
media=b"".join(files)
chunks=[media[i:i+piece_length] for i in range(0,len(media),piece_length)]
observed={'announces':0,'handshakes':0,'blocks':0}
peer_id=b'-WL0001-'+os.urandom(12)
def enc(x):
    if isinstance(x,int):return b'i'+str(x).encode()+b'e'
    if isinstance(x,bytes):return str(len(x)).encode()+b':'+x
    if isinstance(x,list):return b'l'+b''.join(map(enc,x))+b'e'
    return b'd'+b''.join(enc(k)+enc(x[k]) for k in sorted(x))+b'e'
names=['Synthetic.S01E01.mp4','Synthetic.S01E02.mp4'] if args.second_clip else ['synthetic.mp4']
info={b'name':b'synthetic-series' if args.second_clip else b'synthetic.mp4',
      b'piece length':piece_length,b'pieces':b''.join(hashlib.sha1(x).digest() for x in chunks),b'private':1}
if args.second_clip:
    info[b'files']=[{b'length':len(payload),b'path':[name.encode()]} for name,payload in zip(names,files)]
else:
    info[b'length']=len(media)
hash_bytes=hashlib.sha1(enc(info)).digest()
digest=hash_bytes.hex()
def recv(s,n):
    data=bytearray()
    while len(data)<n:
        part=s.recv(n-len(data))
        if not part:raise EOFError()
        data.extend(part)
    return bytes(data)
def seed(s,outbound=False):
    s.settimeout(18)
    hello=b'\x13BitTorrent protocol'+bytes(8)+hash_bytes+peer_id
    def msg(i,payload=b''):s.sendall(struct.pack('!I',1+len(payload))+bytes([i])+payload)
    try:
        if outbound:s.sendall(hello)
        prefix=recv(s,68)
        if prefix[:20]!=b'\x13BitTorrent protocol' or prefix[28:48]!=hash_bytes:return
        observed['handshakes']+=1
        if not outbound:s.sendall(hello)
        bitmap=bytearray((len(chunks)+7)//8)
        for i in range(len(chunks)):bitmap[i//8]|=128>>(i%8)
        msg(5,bitmap)
        while True:
            n=struct.unpack('!I',recv(s,4))[0]
            if n>16384:return
            if not n:continue
            packet=recv(s,n)
            if packet[0]==2:msg(1)
            if packet[0]==6 and n==13:
                i,b,count=struct.unpack('!III',packet[1:])
                if i>=len(chunks) or count>16384 or b+count>len(chunks[i]):return
                msg(7,struct.pack('!II',i,b)+chunks[i][b:b+count])
                observed['blocks']+=1
    except (OSError, EOFError):return

class Seeder(socketserver.BaseRequestHandler):
    def handle(self):seed(self.request)

def smoke_seed(host,port):
    with socket.create_connection((host,port),2) as client:
        client.settimeout(3)
        client.sendall(b'\x13BitTorrent protocol'+bytes(8)+hash_bytes+b'-WL0002-'+bytes(12))
        assert recv(client,68)[28:48]==hash_bytes
        n=struct.unpack('!I',recv(client,4))[0]
        assert recv(client,n)[0]==5
        client.sendall(struct.pack('!IB',1,2))
        assert recv(client,5)==struct.pack('!IB',1,1)
        client.sendall(struct.pack('!IBIII',13,6,0,0,4096))
        n=struct.unpack('!I',recv(client,4))[0]
        piece=recv(client,n)
        assert piece[:9]==struct.pack('!BII',7,0,0) and piece[9:]==media[:4096]
    print('PASS independent BitTorrent peer received exact 4096 synthetic bytes',flush=True)

def dial_torr(port,stop):
    # MatriX can close the peer when the last HTTP reader leaves. The same
    # fixture must seed the next reader as well, including seeks and Back.
    while not stop.is_set():
        try:
            with socket.create_connection(('127.0.0.1',port),3,source_address=('127.0.0.2',0)) as conn:
                observed['dial_connected']=True
                seed(conn,True)
        except OSError as err:
            observed['dial_error']=type(err).__name__
        stop.wait(0.5)

class PeerServer(socketserver.ThreadingTCPServer):
    daemon_threads=True
class Tracker(BaseHTTPRequestHandler):
    def log_message(self,*_):pass
    def do_HEAD(self):
        self.respond(False)
    def do_GET(self):
        self.respond(True)
    def respond(self,write):
        request=self.path.split('?')[0]
        if request=='/seed.torrent':
            body=enc({b'announce':f'http://127.0.0.1:{self.server.server_port}/announce'.encode(),b'url-list':[f'http://127.0.0.1:{self.server.server_port}/synthetic.mp4'.encode()],b'info':info})
            self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body);return
        if request=='/synthetic.mp4':
            observed['webseed']=observed.get('webseed',0)+1
            header=self.headers.get('Range','')
            import re
            match=re.fullmatch(r'bytes=(\d+)-(\d*)',header)
            start=int(match[1]) if match else 0
            end=min(len(media)-1,int(match[2])) if match and match[2] else len(media)-1
            self.send_response(206 if match else 200)
            self.send_header('Content-Type','video/mp4')
            if match:self.send_header('Content-Range',f'bytes {start}-{end}/{len(media)}')
            self.send_header('Content-Length',str(end-start+1))
            self.send_header('Accept-Ranges','bytes')
            self.end_headers()
            if write:
                try:self.wfile.write(media[start:end+1])
                except (BrokenPipeError,ConnectionResetError):pass
            return
        if request=='/trackers.txt':
            body=f'http://127.0.0.1:{self.server.server_port}/announce'.encode()
            self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body);return
        if request!='/announce':self.send_error(404);return
        observed['announces']+=1
        body=enc({b'interval':10,b'complete':1,b'incomplete':0,b'peers':socket.inet_aton('127.0.0.2')+struct.pack('!H',peer.server_address[1])})
        self.send_response(200);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
peer=PeerServer(('127.0.0.2',0),Seeder)
tracker=ThreadingHTTPServer(('127.0.0.1',0),Tracker)
for server in (peer,tracker):threading.Thread(target=server.serve_forever,daemon=True).start()
smoke_seed('127.0.0.2',peer.server_address[1])
observed.update(handshakes=0,blocks=0)
with tempfile.TemporaryDirectory(prefix='watchlist35-torrserver-') as tmp:
    root=Path(tmp)
    (root/'seed.torrent').write_bytes(enc({b'announce':f'http://127.0.0.1:{tracker.server_port}/announce'.encode(),b'info':info}))
    db=root/'db';db.mkdir()
    (db/'settings.json').write_text(json.dumps({'BitTorr':{'CacheSize':64*1024*1024,'ReaderReadAHead':50,'PreloadCache':1,'ConnectionsLimit':10,'StoreSettingsInJson':True,'EnableBonjour':False,'EnableLPD':False,'DisableDHT':True,'DisablePEX':True,'DisableUPNP':True,'DisableUTP':True,'DisableUpload':True,'RetrackersMode':0,'TrackersListURL':f'http://127.0.0.1:{tracker.server_port}/trackers.txt','DefaultTrackers':'# local test'}}))
    proxy={**os.environ,'HTTP_PROXY':'http://127.0.0.1:9','HTTPS_PROXY':'http://127.0.0.1:9','NO_PROXY':'127.0.0.1,localhost'}
    with socket.socket() as test:
        test.bind(('127.0.0.1',0));port=test.getsockname()[1]
    with socket.socket() as test:
        test.bind(('127.0.0.1',0));peer_port=test.getsockname()[1]
    base=f'http://127.0.0.1:{port}'
    def call(path,body=None,timeout=4,headers={}):
        req=urllib.request.Request(base+path,data=json.dumps(body).encode() if body else None,headers={'Content-Type':'application/json',**headers})
        return urllib.request.urlopen(req,timeout=timeout)
    with (root/'server.log').open('wb') as log:
        proc=subprocess.Popen([str(binary),'--ip','127.0.0.1','--port',str(port),'--torrentaddr',f'127.0.0.1:{peer_port}','--path',str(db)],env=proxy,stdout=log,stderr=log,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        stop=threading.Event()
        try:
            for i in range(30):
                try:
                    with call('/echo',timeout=1) as r: print('PASS server',r.read().decode().strip(),flush=True)
                    break
                except (OSError,urllib.error.URLError):time.sleep(.4)
            with call('/torrents',{'action':'add','link':f'http://127.0.0.1:{tracker.server_port}/seed.torrent','save_to_db':True},timeout=12) as r:
                added=json.load(r)
                assert added.get('hash')==digest
                print('PASS explicit loopback .torrent registration',flush=True)
            for i in range(45):
                with call('/torrents',{'action':'list'}) as r: rows=json.load(r)
                item=next((x for x in rows or [] if x.get('hash')==digest and x.get('file_stats')),None)
                if item:break
                time.sleep(.5)
            if not item:raise RuntimeError('No real file metadata '+str(observed))
            indices={Path(row['path']).name:row['id'] for row in item['file_stats']}
            assert set(indices)==set(names),tuple(indices)
            fid=indices[names[0]]
            first=files[0]
            print('PASS controlled torrent file',fid,'peers',observed,flush=True)
            url=f'/stream/{names[0]}?link={digest}&index={fid}&play'
            threading.Thread(target=dial_torr,args=(peer_port,stop),daemon=True).start()
            with call(url,timeout=18,headers={'Range':'bytes=8192-12287'}) as r:
                body=r.read()
                assert r.status==206 and body==first[8192:12288],(r.status,len(body))
                print('PASS genuine TorrServer HTTP 206 matched 4096 bytes',observed,flush=True)
            for begin,end in ((0,127),(len(first)-1,len(first)-1)):
                with call(url,timeout=18,headers={'Range':f'bytes={begin}-{end}'}) as r:
                    assert r.status==206 and r.read()==first[begin:end+1]
            print('PASS new readers received the first and last byte ranges',flush=True)
            for start in (len(first),len(first)+1):
                try:
                    with call(url,headers={'Range':f'bytes={start}-'}) as response:
                        raise AssertionError(f'Unexpected HTTP {response.status} at offset {start}')
                except urllib.error.HTTPError as error:
                    with error:
                        assert error.code==416 and error.headers.get('Content-Range')==f'bytes */{len(first)}'
            print('PASS TorrServer 416 at EOF and beyond, with the advertised resource size',flush=True)
            if args.second_clip:
                second_url=f'/stream/{names[1]}?link={digest}&index={indices[names[1]]}&play'
                with call(second_url,timeout=18,headers={'Range':'bytes=8192-12287'}) as r:
                    assert r.status==206 and r.read()==files[1][8192:12288]
                print('PASS exact second episode index returns its distinct bytes',flush=True)
            if args.ready_file:
                with args.ready_file.open("x", encoding="utf-8") as ready:
                    json.dump({"port":port,"hash":digest,"fileId":fid,"sizeBytes":len(first),"files":indices},ready)
            if args.hold_seconds:
                time.sleep(args.hold_seconds)
        finally:
            stop.set()
            proc.terminate();proc.wait(timeout=10)
            print('Observed',observed,flush=True)
            lines=(root/'server.log').read_text(encoding='utf-8',errors='replace').splitlines()
            print('LAN discovery disabled:',any('EnableBonjour\":false' in s for s in lines) and not any('Bonjour: advertising' in s for s in lines),flush=True)
peer.shutdown();tracker.shutdown()
