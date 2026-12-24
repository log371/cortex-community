"""Dedicated HTTPS share. No access to the private desktop handler, logs or secrets."""
import base64
import collections
from datetime import date
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import ipaddress
import json
from pathlib import Path
import re
import secrets
import socketserver
import ssl
import subprocess
import threading
import time
import unicodedata

import mobile_tls
import qrcodegen
import rag

ROOT=Path(__file__).resolve().parent/'mobile'
ASSETS={'/':'index.html','/mobile.js':'mobile.js','/mobile.css':'mobile.css','/sw.js':'sw.js',
        '/app.webmanifest':'app.webmanifest'}
MIME={'html':'text/html; charset=utf-8','js':'text/javascript; charset=utf-8','css':'text/css; charset=utf-8',
      'webmanifest':'application/manifest+json','png':'image/png'}
COOKIE='__Host-cortex-mobile'
REJECT='Accès expiré. Reviens dans Mobile sur le Mac.'
PORT=8743

class Refused(ValueError):
    def __init__(self,status,reason):
        super().__init__(reason)
        self.status=status

def validate_text(text,limit):
    if not isinstance(text,str) or not text.strip() or len(text)>limit or '\x00' in text:
        raise ValueError('Texte absent ou trop long.')
    text.encode('utf8')
    return text.strip()

def drawer(c):
    c.execute('CREATE TABLE IF NOT EXISTS mobile_inbox (id TEXT PRIMARY KEY,title TEXT,body TEXT,stamp TEXT DEFAULT CURRENT_TIMESTAMP)')

def inbox(app):
    with app.connect() as c:
        if not c.execute("SELECT 1 FROM sqlite_master WHERE name='mobile_inbox'").fetchone():return []
        return [dict(id=i,title=t,body=b,stamp=s) for i,t,b,s in c.execute('SELECT id,title,body,stamp FROM mobile_inbox ORDER BY rowid DESC')]

def capture(app,p):
    title=validate_text(p.get('title'),140)
    body=validate_text(p.get('body'),6000)
    uid=p.get('uid')
    if not isinstance(uid,str) or not re.fullmatch('[a-f0-9]{32}',uid):raise ValueError('Capture invalide.')
    key='phone-'+uid
    with app.connect() as c:
        c.execute('BEGIN IMMEDIATE')
        drawer(c)
        existing=c.execute('SELECT title,body FROM mobile_inbox WHERE id=?',(key,)).fetchone()
        if existing:
            if existing!=(title,body):raise ValueError('Cette capture existe déjà.')
        else:
            if c.execute('SELECT COUNT(*) FROM mobile_inbox').fetchone()[0]>=50:
                raise ValueError('Boîte pleine. Classe les captures sur le Mac.')
            c.execute('INSERT INTO mobile_inbox(id,title,body) VALUES(?,?,?)',(key,title,body))
    return dict(saved=True)

def decide(app,p):
    key=p.get('id')
    if not isinstance(key,str) or not re.fullmatch('phone-[0-9a-f]{32}',key):raise ValueError('Capture invalide.')
    with app.connect() as c:
        c.execute('BEGIN IMMEDIATE')
        drawer(c)
        pair=c.execute('SELECT title,body FROM mobile_inbox WHERE id=?',(key,)).fetchone()
        if not pair:raise ValueError('Capture déjà traitée.')
        result={'removed':True}
        if p['action']=='keep':
            row=c.execute('SELECT revision,payload FROM memory WHERE id=1').fetchone()
            rev=row[0] if row else 0
            if type(p.get('revision')) is not int or p['revision']!=rev:raise ValueError('Mémoire modifiée ailleurs. Recharge avant de classer.')
            data=json.loads(row[1]) if row else dict(version=1,entries=[],focus=[])
            if any(e['id']==key for e in data['entries']):raise ValueError('Cette capture est déjà dans la mémoire.')
            today=date.today().isoformat()
            data['entries'].append(dict(id=key,body=pair[1],title=pair[0],source='Capture mobile · '+today,
                domain='Transversal',state='À examiner',type='Observation',next='',links=[],
                private=p.get('private') is not False,created=today,updated=today))
            data=app.validate(data)
            if len(json.dumps(data,ensure_ascii=False).encode())>app.DOCUMENT_MEMORY_LIMIT:raise ValueError('Le coffre dépasserait 16 Mio.')
            app.write_locked(c,row,rev,data)
            result=dict(data=data,revision=rev+1)
        elif p['action']!='discard':raise ValueError('Action inconnue.')
        c.execute('DELETE FROM mobile_inbox WHERE id=?',(key,))
    return result

def compact(e):
    return {k:e[k] for k in ('id','title','type','domain','state','updated')}

def normalize(q):
    return ''.join(k for k in unicodedata.normalize('NFKD',q.casefold()) if not unicodedata.combining(k))

def memory(app,op,p):
    snap=app.read()
    vault=snap['data'] or {}
    notes={e['id']:e for e in vault.get('entries',[]) if not e.get('private') and e['state']!='Archivé'}
    recent=sorted(notes.values(),key=lambda e:(e['updated'],e['created']),reverse=True)
    if op=='home':
        focus=[compact(notes[k]) for k in vault.get('focus',[]) if k in notes]
        return dict(total=len(notes),revision=snap['revision'],focus=focus,
                    projects=sum(e['type']=='Projet' for e in recent),recent=list(map(compact,recent[:6])))
    if op=='search':
        q=p.get('q','')
        offset=p.get('offset',0)
        if not isinstance(q,str) or len(q)>150 or type(offset) is not int or not 0<=offset<=10000:
            raise ValueError('Recherche invalide.')
        words=normalize(q).split()[:10]
        kind=p.get('kind','all')
        rows=[]
        for e in recent:
            if kind=='projects' and e['type']!='Projet':continue
            if kind=='pack' and not e['id'].startswith('atlas-v1-'):continue
            if kind=='phone' and not e['id'].startswith('phone-'):continue
            score=0
            if words:
                title=normalize(e['title'])
                body=normalize(' '.join([e['domain'],e['body'],e['next']]))
                if not all(w in title or w in body for w in words):continue
                score=sum(w in title for w in words)
            rows.append((score,e))
        rows.sort(key=lambda t:-t[0])
        return dict(total=len(rows),items=[compact(e) for _,e in rows[offset:offset+20]])
    item=p.get('id')
    if not isinstance(item,str) or item not in notes:raise Refused(404,'Note indisponible.')
    e=notes[item]
    links=list(dict.fromkeys([i for i in e['links'] if i in notes]+[k for k,n in notes.items() if item in n['links']]))
    # Only public neighbours can supply edges. Use local indices to keep this bounded.
    order={k:i for i,k in enumerate(links[:28])}
    edges=sorted({tuple(sorted((i,order[v]))) for k,i in order.items() for v in notes[k]['links'] if v in order})
    return dict(**compact(e),body=e['body'],next=e['next'],links=[compact(notes[k]) for k in links],edges=edges)


def cookie(handler):
    try:
        c=SimpleCookie(handler.headers.get('Cookie',''))
        val=c[COOKIE].value
        if re.fullmatch('[a-zA-Z0-9_-]{43}',val):return val
    except Exception:pass
    return ''

def qr(url):
    q=qrcodegen.QrCode.encode_text(url,qrcodegen.QrCode.Ecc.MEDIUM)
    size=q.get_size()
    return [''.join('1' if q.get_module(x,y) else '0' for x in range(size)) for y in range(size)]

class Share:
    def __init__(self,app):
        self.app=app
        self.lock=threading.RLock()
        self.channel=None
        self.active=''
        self.pending={}
        self.ai=None
        self.until=0
        self.address=''
        self.timeout=0
        self.issue=''
        self.rate=collections.deque()
        self.phone=''
        self.last=0

    def left(self):
        return max(0,int(min(self.until-time.time(),self.timeout-time.monotonic())))

    def alive(self,channel):
        return self.channel is channel and channel is not None and self.left()>0

    def require(self,key,channel):
        if not key or not self.alive(channel) or not secrets.compare_digest(key,self.active):
            raise Refused(401,REJECT)

    def available_model(self):
        m=self.app.MODEL.status()
        if self.ai is not None and self.ai==m['id'] and m['stage']=='ready' and self.app.GATE.status()['engine']=='embedded':
            return m['name']
        return ''

    def stop(self,channel=None,reason=''):
        with self.lock:
            if channel is not None and channel is not self.channel:return
            old=self.channel
            self.channel=None
            self.active=self.phone=''
            self.pending.clear()
            self.ai=None
            self.issue=reason
        if old:
            old.shutdown()
            old.server_close()

    def watch(self,channel):
        while self.channel is channel:
            time.sleep(2)
            if not self.alive(channel):self.stop(channel,'Durée écoulée.');return
            if self.address not in mobile_tls.interfaces():
                self.stop(channel,'Le réseau du Mac a changé.');return

    def start(self,address,minutes,use_ai):
        if type(minutes) is not int or minutes not in (15,30,60,120):raise ValueError('Durée invalide.')
        net=mobile_tls.interfaces()
        if not isinstance(address,str) or address not in net:raise ValueError('Choisis une adresse privée du Mac.')
        with self.lock:
            if self.channel:raise ValueError('Le partage est déjà actif.')
            m=self.app.MODEL.status()
            if use_ai:
                self.app.GATE.require('embedded',m['name'])
                self.app.MODEL.require(m['name'])
            try:
                ctx,der,fp=mobile_tls.material(self.app.DATA,address)
                channel=Listener((address,PORT),self,ctx,net[address][1])
            except (subprocess.SubprocessError,OSError) as exc:
                raise ValueError('HTTPS indisponible. Vérifie le réseau, le port 8743 et OpenSSL sur le Mac.') from exc
            self.address=address
            self.url='https://'+channel.host+'/'
            self.qr=qr(self.url)
            self.fingerprint=fp
            self.der=der
            self.ai=m['id'] if use_ai else None
            self.channel=channel
            self.until=time.time()+minutes*60
            self.timeout=time.monotonic()+minutes*60
            self.rate.clear()
            self.issue=''
            threading.Thread(target=channel.serve_forever,args=(.15,),daemon=True).start()
            threading.Thread(target=self.watch,args=(channel,),daemon=True).start()

    def clean_pending(self):
        now=time.time()
        self.pending={k:v for k,v in self.pending.items() if v[1]>now}

    def control(self,p):
        if not self.app.NATIVE:raise ValueError('Utilise la fenêtre Mac de CORTEX.')
        action=p.get('action')
        if action in ('discard','keep'):return decide(self.app,p)
        if action=='open':self.start(p.get('address'),p.get('minutes'),p.get('ai') is True)
        elif action=='stop':self.stop()
        elif action not in ('status','certificate','approve','revoke','deny','check'):raise ValueError('Action inconnue.')
        with self.lock:
            self.clean_pending()
            running=self.alive(self.channel)
            if action=='approve':
                code=p.get('code')
                if not running or self.active or not isinstance(code,str) or not re.fullmatch('[0-9]{6}',code):
                    raise ValueError('Vérifie le code sur ton téléphone.')
                key=next((k for k,v in self.pending.items() if secrets.compare_digest(code,v[0])),None)
                if not key:raise ValueError('Code inconnu ou expiré. Vérifie les six chiffres.')
                self.active=key
                self.phone=self.pending[key][2]
                self.pending.clear()
            elif action in ('revoke','deny'):
                self.pending.clear()
                if action=='revoke':self.active=self.phone=''
            elif action=='certificate':
                if not running:raise ValueError('Le partage est fermé.')
                return dict(der=base64.b64encode(self.der).decode('ascii'))
            result=dict(open=running,error=self.issue,connected=bool(self.active),pending=len(self.pending),
                        phone=self.phone,seconds=self.left() if running else 0,model=self.available_model())
            if action=='check':return result
            if running:
                result.update(url=self.url,qr=self.qr,fp=self.fingerprint,address=self.address)
            elif action!='check':
                result['addresses']=[dict(address=a,name=n[0]) for a,n in mobile_tls.interfaces().items()]
        if action!='check':result['inbox']=inbox(self.app)
        return result

    def pair(self,op,key,channel,source):
        with self.lock:
            if not self.alive(channel):raise Refused(401,REJECT)
            self.clean_pending()
            if op=='logout':
                if self.active==key:self.active=self.phone=''
                self.pending.pop(key,None)
                return dict(stage='idle'),''
            if key and key==self.active:
                return dict(stage='ready',model=self.available_model(),seconds=self.left()),None
            if key in self.pending:
                code,expiry,peer=self.pending[key]
                return dict(stage='pending',code=code,seconds=max(0,int(expiry-time.time()))),None
            if op=='status':return dict(stage='idle'),None
            if self.active:raise Refused(409,'Une session est déjà ouverte. Déconnecte-la depuis le Mac.')
            now=time.time()
            while self.rate and self.rate[0]<now-60:self.rate.popleft()
            if len(self.rate)>=12 or len(self.pending)>=6:raise Refused(429,'Trop de demandes. Patiente une minute.')
            self.rate.append(now)
            key=secrets.token_urlsafe(32)
            code=f'{secrets.randbelow(1000000):06d}'
            while any(code==v[0] for v in self.pending.values()):code=f'{secrets.randbelow(1000000):06d}'
            self.pending[key]=(code,now+120,source)
            return dict(stage='pending',code=code,seconds=120),key


    def respond(self,op,key,channel,p,ip):
        if op in ('pair','status','logout'):return self.pair(op,key,channel,ip)
        with self.lock:
            self.require(key,channel)
            if op=='capture':return capture(self.app,p),None
            if op=='answer':
                if time.monotonic()-self.last<2:raise Refused(429,'Patiente quelques secondes.')
                self.last=time.monotonic()
        if op in ('home','search','note'):
            result=memory(self.app,op,p)
        elif op in ('preview','answer'):
            result=self.ask(op,key,channel,p)
        else:raise Refused(404,'Route inconnue.')
        with self.lock:self.require(key,channel)
        return result,None

    def ask(self,op,key,channel,p):
        app=self.app
        q=validate_text(p.get('question'),1500)
        scope=p.get('scope','all')
        if scope not in ('all','pack','collection'):raise ValueError('Corpus inconnu.')
        with app.connect() as c:
            rev=c.execute('SELECT revision FROM memory WHERE id=1').fetchone()
        rev=rev[0] if rev else 0
        args=dict(question=q,scope=scope,limit=4,revision=rev,format='short',preview=op=='preview')
        if op=='answer':
            with self.lock:
                model=self.available_model()
                if not model:raise Refused(403,'Le moteur intégré doit être autorisé sur le Mac.')
                if rev!=p.get('revision'):raise Refused(409,'Mémoire actualisée. Relance la recherche.')
                if not p.get('selected'):raise ValueError('Choisis au moins un passage.')
                args.update(engine='embedded',model=model,selected=p['selected'],_localContext=app.MODEL.require(model))
        def request(engine,path,body):
            with self.lock:
                self.require(key,channel)
                if self.available_model()!=model:raise ValueError('Moteur non autorisé.')
                app.GATE.require('embedded',model)
            return app.MODEL.complete(body)
        result=rag.run(args,app.RAG_CACHE,app.connect,app.DATA,request,app.LOCK)
        if result is None:raise Refused(409,'Mémoire actualisée. Relance la recherche.')
        return dict(revision=rev,items=[{k:s[k] for k in ('uid','title','excerpt','origin','state','next')}
                 for s in result['sources']],answer=result.get('answer',''),warning=result.get('warning',''))

class PhoneHandler(BaseHTTPRequestHandler):
    server_version='CORTEX'
    sys_version=''
    def log_message(self,*a):pass
    def send_data(self,status,data,mime='application/json',key=None):
        body=json.dumps(data,ensure_ascii=False).encode('utf-8') if mime=='application/json' else data
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Permissions-Policy','camera=(), microphone=(), geolocation=()')
        self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self'; img-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
        if key is not None:
            self.send_header('Set-Cookie',COOKIE+'='+key+'; Path=/; Secure; HttpOnly; SameSite=Strict'+('' if key else '; Max-Age=0'))
        self.end_headers()
        self.wfile.write(body)

    def valid_host(self):
        return self.headers.get_all('Host')==[self.server.host] and self.server.share.alive(self.server)

    def do_GET(self):
        if not self.valid_host():return self.send_data(403,{})
        file=ASSETS.get(self.path)
        if not file:return self.send_data(404,{})
        self.send_data(200,(ROOT/file).read_bytes(),MIME[file.split('.')[-1]])

    def do_POST(self):
        if self.headers.get('Transfer-Encoding') or len(self.headers.get_all('Content-Length',[]))!=1:
            return self.send_data(400,{'error':'Taille requise.'})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 1<=n<=32768:return self.send_data(413,{'error':'Message trop long.'})
            raw=self.rfile.read(n)
            if (not self.valid_host() or self.headers.get_all('Origin')!=['https://'+self.server.host]
                    or self.headers.get('Sec-Fetch-Site') not in (None,'same-origin')
                    or self.headers.get('X-Cortex-Mobile')!='1'
                    or self.headers.get_content_type()!='application/json'):
                return self.send_data(403,{'error':'Requête refusée.'})
            if not re.fullmatch('/m/[a-z]+',self.path):return self.send_data(404,{})
            p=json.loads(raw.decode('utf-8'))
            if not isinstance(p,dict):raise ValueError()
            data,key=self.server.share.respond(self.path[3:],cookie(self),self.server,p,self.client_address[0])
            self.send_data(200,data,key=key)
        except Refused as e:self.send_data(e.status,dict(error=str(e)))
        except (ValueError,TypeError,KeyError,RecursionError):self.send_data(400,dict(error='Demande invalide. Vérifie les champs ou les passages sélectionnés.'))
        except Exception:self.send_data(503,dict(error='Action indisponible sur le Mac.'))

class Listener(ThreadingHTTPServer):
    daemon_threads=True
    allow_reuse_address=True
    def __init__(self,address,share,context,subnet):
        self.share=share
        self.context=context
        self.subnet=subnet
        self.slots=threading.BoundedSemaphore(12)
        super().__init__(address,PhoneHandler)
        self.host='%s:%d'%self.server_address
    def server_bind(self):
        # Numeric address only. Skip HTTPServer.getfqdn, which may issue DNS queries.
        socketserver.TCPServer.server_bind(self)
        self.server_name,self.server_port=self.server_address
    def verify_request(self,request,address):
        return ipaddress.IPv4Address(address[0]) in self.subnet and self.slots.acquire(False)
    def process_request_thread(self,request,client_address):
        try:
            request.settimeout(8)
            with self.context.wrap_socket(request,server_side=True) as secure:
                self.finish_request(secure,client_address)
        except (OSError,ValueError):pass
        finally:
            self.shutdown_request(request)
            self.slots.release()
    def handle_error(self,*a):pass

