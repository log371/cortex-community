"""Managed llama.cpp over a private Unix socket. Only the native pipe can launch it."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time

import preferences
import streaming

# Fixed revisions and content hashes from the Hugging Face LFS metadata.
MODELS={
    'q9': ('Qwen3.5 9B · Q4_K_M','unsloth/Qwen3.5-9B-GGUF','3885219b6810b007914f3a7950a8d1b469d598a5',
           'Qwen3.5-9B-Q4_K_M.gguf',5680522464,'03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8'),
    'q4b':('Qwen3.5 4B · Q4_K_M','unsloth/Qwen3.5-4B-GGUF','e87f176479d0855a907a41277aca2f8ee7a09523',
           'Qwen3.5-4B-Q4_K_M.gguf',2740937888,'00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4'),
    'tiny':('Qwen3 0.6B · Q8_0','Qwen/Qwen3-0.6B-GGUF','23749fefcc72300e3a2ad315e1317431b06b590a',
            'Qwen3-0.6B-Q8_0.gguf',639446688,'9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031')
}

def model_url(spec):
    return f'https://huggingface.co/{spec[1]}/resolve/{spec[2]}/{spec[3]}'


def sources():
    return {k:dict(url=model_url(spec),digest=spec[5],file=spec[3]) for k,spec in MODELS.items()}


class Interrupted(Exception):
    pass

class LocalConnection(http.client.HTTPConnection):
    def __init__(self,address,timeout):
        super().__init__('localhost',timeout=timeout)
        self.address=address

    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.address)


def check_model(path):
    if not path.is_absolute() or path.suffix.lower()!='.gguf' or len(os.fsencode(path))>4096:
        raise ValueError('Choisis un fichier GGUF local.')
    if re.match(r'^(mmproj|mtp-|dflash-)',path.name,re.I):
        raise ValueError('Sélectionne les poids du modèle principal, sans projecteur ni modèle auxiliaire.')
    parts=[path]
    match=re.fullmatch(r'(.+)-(\d{5})-of-(\d{5})\.gguf',path.name,re.I)
    if match:
        n=int(match[3])
        if match[2]!='00001' or not 1<=n<=128:
            raise ValueError('Choisis le premier fichier GGUF de la série, numéroté 00001.')
        parts=[path.with_name(f'{match[1]}-{k:05d}-of-{n:05d}.gguf') for k in range(1,n+1)]
    size=0
    for part in parts:
        if part.is_symlink() or not part.is_file():
            raise ValueError('Un fichier GGUF manque ou pointe vers un lien. Regroupe toutes les parties localement.')
        with part.open('rb') as f:
            if f.read(4)!=b'GGUF':raise ValueError('En-tête GGUF invalide.')
            size+=os.fstat(f.fileno()).st_size
    return size


def verify(file,spec,cancel):
    if file.is_symlink() or not file.is_file() or file.stat().st_size!=spec[4]:
        raise ValueError('Taille inattendue. Déplace la copie incomplète puis réessaie.')
    digest=hashlib.sha256()
    with file.open('rb') as f:
        for chunk in iter(lambda:f.read(4*1024*1024),b''):
            if cancel.is_set():raise Interrupted()
            digest.update(chunk)
    if digest.hexdigest()!=spec[5]:
        raise ValueError('Empreinte SHA-256 incorrecte. Modèle refusé. Déplace la copie altérée puis réessaie.')


def terminate(task):
    if task and task.poll() is None:
        task.terminate()
        try: task.wait(timeout=4)
        except subprocess.TimeoutExpired:
            task.kill()
            task.wait(timeout=4)


class Session:
    def __init__(self,executable=None,folder=None):
        self.executable=executable or Path(__file__).resolve().parent.parent/'llama'/'llama-server'
        self.folder=folder or Path.home()/'Library'/'Application Support'/'CORTEX Community'/'Modeles'
        self.cancel=threading.Event()
        self.thread=None
        self.lock=threading.RLock()
        self.address=None
        self.token=None
        self.state=dict(stage='idle',id=0,name='',size=0,progress=0,context=0,message='')
        self.active=False

    def status(self):
        with self.lock:
            data=dict(self.state)
        data['available']=self.active and self.executable.is_file()
        data['installed']=[k for k,spec in MODELS.items() if self.installed(spec)]
        return data

    def installed(self,spec):
        p=self.folder/spec[3]
        try:return p.is_file() and not p.is_symlink() and p.stat().st_size==spec[4]
        except OSError:return False

    def update(self,stage,**changes):
        with self.lock:
            self.state.update(stage=stage,**changes)

    def launch(self,cmd):
        mode=cmd.get('mode')
        ctx=cmd.get('context')
        if type(ctx) is not int or ctx not in (4096,8192,16384,32768,65536):
            raise ValueError('Contexte invalide.')
        if mode=='file':
            path=Path(cmd['path'])
            name=path.name
            spec=next((v for v in MODELS.values() if v[3]==name),None)
        elif mode in ('install','open') and cmd.get('item') in MODELS:
            spec=MODELS[cmd['item']]
            name=spec[3]
            path=self.folder/name
        else:raise ValueError('Sélection de modèle invalide.')
        if not self.active:raise ValueError('Application Mac requise.')
        with self.lock:
            if self.thread and self.thread.is_alive():raise ValueError('Arrête le modèle en cours.')
            self.cancel.clear()
            self.update('checking',id=self.state['id']+1,name=name,size=0,progress=0,context=ctx,message='')
            self.thread=threading.Thread(target=self._run,args=(mode,path,spec,ctx),daemon=True)
            self.thread.start()

    def stop(self,wait=False):
        with self.lock:
            t=self.thread
            self.cancel.set()
            if t and t.is_alive() and self.state['stage'] not in ('idle','error'):
                self.update('stopping')
        if wait and t:t.join(timeout=10)

    def _download(self,path,spec):
        self.folder.mkdir(parents=True,mode=0o700,exist_ok=True)
        if self.folder.is_symlink() or self.folder.stat().st_uid!=os.getuid():
            raise ValueError('Le dossier des modèles doit appartenir à ta session.')
        if shutil.disk_usage(self.folder).free<spec[4]+1024**3:
            raise ValueError('Espace libre insuffisant. Prévois la taille du modèle et 1 Gio de marge.')
        url=model_url(spec)
        args=['/usr/bin/curl','-q','--proto','=https','--proto-redir','=https','--noproxy','*',
              '--fail','--silent','--location','--max-redirs','6','--connect-timeout','20',
              '--speed-limit','1024','--speed-time','90','--max-time','7200',
              '--max-filesize',str(spec[4]),'--url',url]
        self.update('download',size=spec[4])
        with tempfile.NamedTemporaryFile(dir=self.folder,suffix='.partial') as temp:
            task=subprocess.Popen(args,stdin=subprocess.DEVNULL,stdout=temp,stderr=subprocess.DEVNULL,
                                  cwd='/',env={},close_fds=True)
            try:
                while task.poll() is None:
                    if self.cancel.wait(.25):raise Interrupted()
                    current=os.fstat(temp.fileno()).st_size
                    if current>spec[4]:raise ValueError('Fichier trop volumineux.')
                    self.update('download',progress=current)
                if task.returncode:raise ValueError('Téléchargement interrompu. Vérifie l’espace libre ou utilise le lien de téléchargement manuel ci-dessous.')
            finally:terminate(task)
            self.update('checking',progress=spec[4])
            verify(Path(temp.name),spec,self.cancel)
            # Atomic publication without replacing any pre-existing model.
            os.link(temp.name,path)


    def _run(self,mode,path,spec,ctx):
        problem=''
        try:
            if mode=='install' and not path.exists():
                self._download(path,spec)
            elif spec:
                if not path.exists():raise ValueError('Modèle absent. Sélectionne « Télécharger » ou choisis un fichier local.')
                verify(path,spec,self.cancel)
            size=check_model(path)
            if self.cancel.is_set():raise Interrupted()
            ram=preferences.hardware()['ram']
            caution=bool(ram and size>max(1,ram-6)*1024**3)
            self.update('loading',size=size,progress=0,large=caution)
            if not os.access(self.executable,os.X_OK):
                raise ValueError('Moteur intégré manquant. Extrais le ZIP complet de CORTEX.')
            self._serve(path,ctx)
        except Interrupted:pass
        except ValueError as exc:problem=str(exc)
        except FileNotFoundError:problem='Fichier local absent. Sélectionne de nouveau le modèle.'
        except PermissionError:problem='Accès refusé. Vérifie les droits du fichier et le dossier des modèles.'
        except Exception:problem='Impossible de lancer le moteur local. Essaie un GGUF compatible et un contexte plus court.'
        finally:
            with self.lock:
                self.address=self.token=None
                if problem and not self.cancel.is_set():self.update('error',message=problem)
                else:self.update('idle',name='',size=0,progress=0,message='',context=0,large=False)

    def _serve(self,path,ctx):
        # Keep the socket short enough for sockaddr_un on macOS, with a unique
        # directory (0700). No TCP listener and no records in the user's HF cache.
        with tempfile.TemporaryDirectory(prefix='cx-',dir='/tmp') as tmp:
            self.address=str(Path(tmp)/'model.sock')
            self.token=secrets.token_urlsafe(32)
            keyfile=Path(tmp)/'auth'
            keyfile.write_text(self.token+'\n',encoding='ascii')
            keyfile.chmod(0o600)
            args=[str(self.executable),'-m',str(path),'--host',self.address,'--offline','--alias','cortex',
                  '--no-ui','--no-agent','--no-mmproj','--log-disable','--poll','0',
                  '--api-key-file',str(keyfile),'--ctx-size',str(ctx),'--parallel','1','--reasoning','off']
            if os.uname().sysname=='Darwin':args.extend(['-ngl','auto'])
            else:args.extend(['--threads','2'])
            env=dict(HOME=tmp,TMPDIR=tmp,PATH='/usr/bin:/bin',HF_HUB_OFFLINE='1',LLAMA_ARG_OFFLINE='1')
            task=subprocess.Popen(args,cwd=tmp,env=env,stdin=subprocess.DEVNULL,
                                  stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL,close_fds=True)
            try:
                begin=time.monotonic()
                while not self.cancel.wait(.25):
                    if task.poll() is not None:
                        raise ValueError('Modèle arrêté par le moteur. Vérifie les fichiers GGUF, macOS 13.3+ et la mémoire disponible.')
                    if time.monotonic()-begin>240:raise ValueError('Chargement trop long. Essaie un modèle plus petit.')
                    if not os.path.exists(self.address):continue
                    try:
                        data=self._exchange(self.address,self.token,'/health',None,None,.6)
                        if data.get('status')=='ok':break
                    except (OSError,ValueError,http.client.HTTPException):continue
                if self.cancel.is_set():return
                keyfile.unlink(missing_ok=True)
                self.update('ready',seconds=round(time.monotonic()-begin,1))
                while not self.cancel.wait(.4):
                    if task.poll() is not None:raise ValueError('Le moteur local s’est arrêté. Relance le modèle.')
            finally:terminate(task)

    @staticmethod
    def _exchange(address,token,route,payload,emit,timeout):
        conn=LocalConnection(address,timeout)
        try:
            headers={'Authorization':'Bearer '+token,'Content-Type':'application/json','Connection':'close'}
            conn.request('GET' if payload is None else 'POST',route,
                         None if payload is None else json.dumps(payload).encode('utf-8'),headers)
            with conn.getresponse() as res:
                if res.status!=200:raise ValueError('Le moteur a refusé la demande.')
                if emit is not None:return streaming.consume(res,False,emit)
                return json.loads(res.read(2*1024*1024))
        finally:conn.close()

    def require(self,model):
        with self.lock:
            if self.state['stage']!='ready' or self.cancel.is_set() or model!=self.state['name']:
                raise ValueError('Choisis et démarre un GGUF avant de générer.')
            return self.state['context']

    def complete(self,payload,emit=None):
        with self.lock:
            self.require(payload.get('model'))
            address,token=self.address,self.token
        return self._exchange(address,token,'/v1/chat/completions',dict(payload,model='cortex'),emit,600)

